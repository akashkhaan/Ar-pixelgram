// End-to-end encryption core (browser + Node webcrypto). Server ko sirf locked text milta hai.
// Har device ka apna ECDH P-256 key pair hota hai; private key kabhi device se bahar nahi jaati.
// Har message ek naye AES-256-GCM key se lock hota hai, aur wo key har allowed device ke liye
// ECDH + HKDF se alag-alag lock hoti hai.

export const E2EE_PREFIX = '🔒e2ee:v1:';
const INFO = new TextEncoder().encode('pixelgram-e2ee-v1');
const subtle = () => globalThis.crypto.subtle;

const toB64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
  return btoa(s);
};
const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

export function isEncrypted(content) {
  return typeof content === 'string' && content.startsWith(E2EE_PREFIX);
}

export async function generateDeviceKeyPair() {
  const pair = await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const spki = await subtle().exportKey('spki', pair.publicKey);
  return { privateKey: pair.privateKey, publicKey: toB64(spki) };
}

async function importPublic(b64) {
  return subtle().importKey('spki', fromB64(b64), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
}

async function wrapKeyFor(privateKey, peerPublicB64, salt) {
  const bits = await subtle().deriveBits({ name: 'ECDH', public: await importPublic(peerPublicB64) }, privateKey, 256);
  const hkdf = await subtle().importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: INFO }, hkdf, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/**
 * @param {string} plaintext
 * @param {{deviceId: string, privateKey: CryptoKey, publicKey: string}} sender
 * @param {Array<{device_id: string, public_key: string}>} devices  sabhi devices jo padh sakein (apne bhi)
 */
export async function encryptForDevices(plaintext, sender, devices) {
  const unique = new Map();
  for (const d of devices) if (d?.device_id && d?.public_key) unique.set(d.device_id, d.public_key);
  if (!unique.size) throw new Error('e2ee_no_devices');
  const rawKey = randomBytes(32);
  const msgKey = await subtle().importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
  const iv = randomBytes(12);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, msgKey, new TextEncoder().encode(plaintext));
  const salt = randomBytes(16);
  const k = {};
  for (const [deviceId, pub] of unique) {
    const wk = await wrapKeyFor(sender.privateKey, pub, salt);
    const wiv = randomBytes(12);
    const wrapped = await subtle().encrypt({ name: 'AES-GCM', iv: wiv }, wk, rawKey);
    k[deviceId] = `${toB64(wiv)}.${toB64(wrapped)}`;
  }
  const payload = { s: sender.deviceId, p: sender.publicKey, salt: toB64(salt), iv: toB64(iv), ct: toB64(ct), k };
  return E2EE_PREFIX + btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
}

function parsePayload(content) {
  try {
    return JSON.parse(decodeURIComponent(escape(atob(content.slice(E2EE_PREFIX.length)))));
  } catch {
    return null;
  }
}

/** Device IDs jinke liye message ki key andar hi locked hai. */
export function payloadDeviceIds(content) {
  if (!isEncrypted(content)) return [];
  const payload = parsePayload(content);
  return payload?.k ? Object.keys(payload.k) : [];
}

async function unwrapRaw(entry, privateKey, peerPublicB64, saltB64) {
  const [wivB64, wrappedB64] = String(entry).split('.');
  const wk = await wrapKeyFor(privateKey, peerPublicB64, fromB64(saltB64));
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(wivB64) }, wk, fromB64(wrappedB64)));
}

/**
 * Message ki AES key kholta hai: pehle message ke andar is device ki entry, warna baad me
 * share ki gayi key (share = {wrapped, sharer_pub, salt}). Key na mile to null.
 */
export async function openMessageKey(content, me, share) {
  if (!isEncrypted(content)) return null;
  const payload = parsePayload(content);
  if (!payload) return null;
  try {
    const entry = payload.k?.[me.deviceId];
    if (entry) return await unwrapRaw(entry, me.privateKey, payload.p, payload.salt);
    if (share?.wrapped && share?.sharer_pub && share?.salt) {
      return await unwrapRaw(share.wrapped, me.privateKey, share.sharer_pub, share.salt);
    }
  } catch {
    return null;
  }
  return null;
}

export async function decryptWithRawKey(content, rawKey) {
  const payload = parsePayload(content);
  if (!payload || !rawKey) return null;
  try {
    const msgKey = await subtle().importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
    const pt = await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(payload.iv) }, msgKey, fromB64(payload.ct));
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}

/** Already khuli message key ko naye devices ke liye lock karta hai (WhatsApp "waiting for this message" fix). */
export async function wrapRawKeyForDevices(rawKey, sharer, devices) {
  const salt = randomBytes(16);
  const saltB64 = toB64(salt);
  const out = [];
  for (const d of devices) {
    if (!d?.device_id || !d?.public_key) continue;
    const wk = await wrapKeyFor(sharer.privateKey, d.public_key, salt);
    const wiv = randomBytes(12);
    const wrapped = await subtle().encrypt({ name: 'AES-GCM', iv: wiv }, wk, rawKey);
    out.push({ device_id: d.device_id, wrapped: `${toB64(wiv)}.${toB64(wrapped)}`, sharer_device: sharer.deviceId, sharer_pub: sharer.publicKey, salt: saltB64 });
  }
  return out;
}

/** Returns plaintext, or null when this device has no key for the message. Plain text passes through. */
export async function decryptContent(content, me, share) {
  if (!isEncrypted(content)) return content;
  const rawKey = await openMessageKey(content, me, share);
  if (!rawKey) return null;
  return decryptWithRawKey(content, rawKey);
}

// ---------- Media (photo / video / voice / file) ----------
const b64url = (buf) => toB64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => fromB64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));

/** File bytes ko ek naye AES-256-GCM key se lock karta hai. Key sirf (locked) message me jaati hai. */
export async function encryptBytes(bytes) {
  const rawKey = randomBytes(32);
  const iv = randomBytes(12);
  const key = await subtle().importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, key, bytes);
  return { ciphertext: new Uint8Array(ct), fragment: `e2ee=${b64url(rawKey)}.${b64url(iv)}` };
}

export function parseMediaFragment(url) {
  const m = /#e2ee=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)/.exec(url || '');
  if (!m) return null;
  return { base: url.slice(0, url.indexOf('#')), key: fromB64url(m[1]), iv: fromB64url(m[2]) };
}

export async function decryptBytes(ciphertext, keyBytes, ivBytes) {
  const key = await subtle().importKey('raw', keyBytes, 'AES-GCM', false, ['decrypt']);
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: ivBytes }, key, ciphertext));
}
