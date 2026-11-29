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

/** Returns plaintext, or null when this device has no key for the message. Plain text passes through. */
export async function decryptContent(content, me) {
  if (!isEncrypted(content)) return content;
  try {
    const payload = JSON.parse(decodeURIComponent(escape(atob(content.slice(E2EE_PREFIX.length)))));
    const entry = payload.k?.[me.deviceId];
    if (!entry) return null;
    const [wivB64, wrappedB64] = entry.split('.');
    const wk = await wrapKeyFor(me.privateKey, payload.p, fromB64(payload.salt));
    const rawKey = await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(wivB64) }, wk, fromB64(wrappedB64));
    const msgKey = await subtle().importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
    const pt = await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(payload.iv) }, msgKey, fromB64(payload.ct));
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}
