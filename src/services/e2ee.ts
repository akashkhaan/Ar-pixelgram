// End-to-end encryption service: device key, public keys, lock/unlock of chat text.
import { supabase } from '@/db/supabase';
import {
  decryptBytes, decryptWithRawKey, encryptBytes, encryptForDevices, generateDeviceKeyPair, isEncrypted, openMessageKey,
  parseMediaFragment, payloadDeviceIds, wrapRawKeyForDevices, type E2EEDevice, type E2EEKeyShare,
} from '@/lib/e2ee/core';

export { isEncrypted };
export const UNREADABLE_TEXT = '🔒 Waiting for this message. This may take a while.';
export const E2EE_SEND_ERROR = '🔒 Secure message abhi nahi ban paya. Internet check karke dobara bhejein.';
export const ENCRYPTED_PREVIEW = '🔒 New message';

interface StoredDevice { userId: string; deviceId: string; privateKey: CryptoKey; publicKey: string }

const DB_NAME = 'pixelgram-e2ee';
const STORE = 'keys';

function idb<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
    };
  });
}

let devicePromise: Promise<StoredDevice | null> | null = null;
let deviceUser: string | null = null;

async function loadOrCreate(userId: string): Promise<StoredDevice | null> {
  if (typeof indexedDB === 'undefined' || !globalThis.crypto?.subtle) return null;
  let dev = await idb<StoredDevice | undefined>('readonly', s => s.get(`device:${userId}`)).catch(() => undefined);
  if (!dev) {
    const pair = await generateDeviceKeyPair();
    dev = { userId, deviceId: crypto.randomUUID(), ...pair };
    await idb('readwrite', s => s.put(dev, `device:${userId}`));
  }
  const { error } = await supabase.from('e2ee_device_keys').upsert(
    { device_id: dev.deviceId, user_id: userId, public_key: dev.publicKey, last_seen_at: new Date().toISOString() },
    { onConflict: 'device_id' },
  );
  if (error) { console.warn('e2ee key publish failed', error); return null; }
  return dev;
}

/** Is device ki key (banati hai agar nahi hai) aur public key server par daalti hai. */
export function ensureDevice(userId: string | null | undefined): Promise<StoredDevice | null> {
  if (!userId) return Promise.resolve(null);
  if (!devicePromise || deviceUser !== userId) {
    deviceUser = userId;
    const job = loadOrCreate(userId).catch(err => { console.warn('e2ee unavailable', err); return null; });
    devicePromise = job;
    // Network/server ki wajah se key publish na ho to agli baar dobara try ho.
    void job.then(dev => { if (!dev && devicePromise === job) devicePromise = null; });
  }
  return devicePromise;
}

async function currentDevice(): Promise<StoredDevice | null> {
  const { data } = await supabase.auth.getUser();
  return ensureDevice(data?.user?.id);
}

// Itne din se band device ke liye naye message lock nahi hote; wapas aane par key-share se mil jaata hai.
const ACTIVE_DEVICE_DAYS = 45;

async function devicesFor(userIds: string[]): Promise<Map<string, E2EEDevice[]>> {
  const map = new Map<string, E2EEDevice[]>();
  if (!userIds.length) return map;
  const since = new Date(Date.now() - ACTIVE_DEVICE_DAYS * 86400000).toISOString();
  const { data, error } = await supabase.from('e2ee_device_keys').select('device_id, user_id, public_key')
    .in('user_id', userIds).gte('last_seen_at', since);
  if (error) throw error;
  for (const row of (data || []) as Array<E2EEDevice & { user_id: string }>) {
    const list = map.get(row.user_id) || [];
    list.push(row);
    map.set(row.user_id, list);
  }
  return map;
}

/**
 * Text ko sirf in users ke devices ke liye lock karta hai. Bina lock kabhi nahi bhejta:
 * jiska device abhi key nahi rakhta, use "Waiting for this message" dikhega aur jaise hi
 * uska device key banata hai, baat-cheet ka koi bhi device use key share kar deta hai.
 */
export async function encryptForUsers(text: string, userIds: string[]): Promise<string> {
  if (!text || isEncrypted(text)) return text;
  const me = await currentDevice();
  if (!me) throw new Error(E2EE_SEND_ERROR);
  const ids = [...new Set([...userIds, me.userId])].filter(Boolean);
  let devices: E2EEDevice[] = [];
  try {
    devices = [...(await devicesFor(ids)).values()].flat();
  } catch (err) {
    console.warn('e2ee device lookup failed', err);
    throw new Error(E2EE_SEND_ERROR);
  }
  if (!devices.some(d => d.device_id === me.deviceId)) devices.push({ device_id: me.deviceId, public_key: me.publicKey });
  return encryptForDevices(text, me, devices);
}

async function groupMemberIds(groupId: string): Promise<string[]> {
  const { data, error } = await supabase.from('group_members').select('user_id').eq('group_id', groupId);
  if (error) throw new Error(E2EE_SEND_ERROR);
  return (data || []).map((m: { user_id: string }) => m.user_id).filter(Boolean);
}

export async function encryptForGroup(text: string, groupId: string): Promise<string> {
  return encryptForUsers(text, await groupMemberIds(groupId));
}

type ShareRow = E2EEKeyShare & { message_id: string };

async function sharesForMe(messageIds: string[], deviceId: string): Promise<Map<string, ShareRow>> {
  const map = new Map<string, ShareRow>();
  const ids = messageIds.filter(id => /^[0-9a-f-]{36}$/i.test(id));
  if (!ids.length) return map;
  const { data } = await supabase.from('e2ee_key_shares').select('message_id, device_id, wrapped, sharer_device, sharer_pub, salt')
    .eq('device_id', deviceId).in('message_id', ids);
  for (const row of (data || []) as ShareRow[]) map.set(row.message_id, row);
  return map;
}

export async function decryptText(content: string | null | undefined, messageId?: string): Promise<string> {
  const raw = content || '';
  if (!isEncrypted(raw)) return raw;
  const me = await currentDevice();
  if (!me) return UNREADABLE_TEXT;
  let rawKey = await openMessageKey(raw, me);
  if (!rawKey && messageId) {
    const share = (await sharesForMe([messageId], me.deviceId)).get(messageId);
    if (share) rawKey = await openMessageKey(raw, me, share);
  }
  return (rawKey && (await decryptWithRawKey(raw, rawKey))) ?? UNREADABLE_TEXT;
}

export async function decryptRow<T extends { id?: string; content?: string | null }>(row: T): Promise<T> {
  if (!row || !isEncrypted(row.content)) return row;
  return { ...row, content: await decryptText(row.content, row.id) };
}

export async function decryptRows<T extends { id?: string; content?: string | null }>(rows: T[]): Promise<T[]> {
  const list = rows || [];
  const locked = list.filter(r => isEncrypted(r?.content));
  if (!locked.length) return list;
  const me = await currentDevice();
  if (!me) return list.map(r => (isEncrypted(r?.content) ? { ...r, content: UNREADABLE_TEXT } : r));
  const missing = locked.filter(r => r.id && !payloadDeviceIds(r.content as string).includes(me.deviceId)).map(r => r.id as string);
  const shares = missing.length ? await sharesForMe(missing, me.deviceId).catch(() => new Map<string, ShareRow>()) : new Map<string, ShareRow>();
  return Promise.all(list.map(async r => {
    if (!isEncrypted(r?.content)) return r;
    const rawKey = await openMessageKey(r.content as string, me, r.id ? shares.get(r.id) : null);
    const text = rawKey ? await decryptWithRawKey(r.content as string, rawKey) : null;
    return { ...r, content: text ?? UNREADABLE_TEXT };
  }));
}

// ---------- Key share: jinke device baad me aaye unhe purane message ki key do ----------
interface LockedRow { id: string; content: string; sender_id: string; receiver_id?: string; group_id?: string; created_at?: string }

async function shareMissingKeys(kind: 'dm' | 'group', rows: LockedRow[], participantsOf: (row: LockedRow) => string[]): Promise<void> {
  const me = await currentDevice();
  if (!me) return;
  const locked = rows.filter(r => r?.id && isEncrypted(r.content)).slice(-150);
  if (!locked.length) return;
  const users = [...new Set(locked.flatMap(participantsOf))];
  const devices = [...(await devicesFor(users)).entries()];
  const deviceUser = new Map<string, string>();
  const deviceMap = new Map<string, E2EEDevice>();
  for (const [uid, list] of devices) for (const d of list) { deviceUser.set(d.device_id, uid); deviceMap.set(d.device_id, d); }
  if (!deviceMap.size) return;
  const { data: existing } = await supabase.from('e2ee_key_shares').select('message_id, device_id').in('message_id', locked.map(r => r.id));
  const shared = new Set((existing || []).map((e: { message_id: string; device_id: string }) => `${e.message_id}:${e.device_id}`));
  const myShares = await sharesForMe(locked.map(r => r.id), me.deviceId).catch(() => new Map<string, ShareRow>());
  const out: Array<ShareRow & { msg_kind: string }> = [];
  for (const r of locked) {
    if (out.length >= 300) break;
    const inside = new Set(payloadDeviceIds(r.content));
    const allowed = new Set(participantsOf(r));
    const targets = [...deviceMap.values()].filter(d => !inside.has(d.device_id) && !shared.has(`${r.id}:${d.device_id}`) && allowed.has(deviceUser.get(d.device_id) || ''));
    if (!targets.length) continue;
    const rawKey = await openMessageKey(r.content, me, myShares.get(r.id));
    if (!rawKey) continue;
    for (const s of await wrapRawKeyForDevices(rawKey, me, targets)) out.push({ ...s, message_id: r.id, msg_kind: kind });
  }
  if (!out.length) return;
  const { error } = await supabase.from('e2ee_key_shares').upsert(out, { onConflict: 'message_id,device_id', ignoreDuplicates: true });
  if (error) console.warn('e2ee key share failed', error);
}

/** DM: dono logon ke naye devices ko key do (background me, chat ruke nahi). */
export function shareDirectKeys(rows: LockedRow[]): void {
  void shareMissingKeys('dm', rows, r => [r.sender_id, r.receiver_id || ''].filter(Boolean)).catch(err => console.warn('e2ee dm share', err));
}

/** Group: sirf un members ke devices ko jo message ke waqt group me the. */
export function shareGroupKeys(groupId: string, rows: LockedRow[]): void {
  void (async () => {
    const { data } = await supabase.from('group_members').select('user_id, joined_at').eq('group_id', groupId);
    const members = (data || []) as Array<{ user_id: string; joined_at?: string | null }>;
    await shareMissingKeys('group', rows, r => members
      .filter(m => !m.joined_at || !r.created_at || new Date(m.joined_at).getTime() <= new Date(r.created_at).getTime() + 60000)
      .map(m => m.user_id));
  })().catch(err => console.warn('e2ee group share', err));
}

let recentShareDone: string | null = null;
/** App khulte hi: haal ke messages jinke naye devices ke paas key nahi, unhe key share karo. */
export function shareRecentKeys(userId: string | null | undefined): void {
  if (!userId || recentShareDone === userId) return;
  recentShareDone = userId;
  void (async () => {
    await ensureDevice(userId);
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const { data: dms } = await supabase.from('messages').select('id, content, sender_id, receiver_id, created_at')
      .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`).gte('created_at', since).order('created_at', { ascending: false }).limit(150);
    if (dms?.length) await shareMissingKeys('dm', dms as LockedRow[], r => [r.sender_id, r.receiver_id || ''].filter(Boolean));
    const { data: groups } = await supabase.from('group_members').select('group_id').eq('user_id', userId);
    for (const g of (groups || []).slice(0, 20) as Array<{ group_id: string }>) {
      const { data: rows } = await supabase.from('group_messages').select('id, content, sender_id, group_id, created_at')
        .eq('group_id', g.group_id).gte('created_at', since).order('created_at', { ascending: false }).limit(80);
      if (rows?.length) shareGroupKeys(g.group_id, rows as LockedRow[]);
    }
  })().catch(err => { recentShareDone = null; console.warn('e2ee recent share', err); });
}

// ---------- Media lock ----------
/** Photo/video/voice/file ko upload se pehle lock karta hai. Server/CDN par sirf locked bytes jaate hain. */
export async function lockMediaFile(file: File | Blob, name?: string): Promise<{ file: File; fragment: string }> {
  if (!globalThis.crypto?.subtle) throw new Error(E2EE_SEND_ERROR);
  const { ciphertext, fragment } = await encryptBytes(await file.arrayBuffer());
  const fileName = name || (file as File).name || 'file.bin';
  // Locked bytes: asli type nahi batate, aur upload ke video-optimizer ise video nahi samjhega.
  return { file: new File([ciphertext as BlobPart], fileName, { type: 'application/octet-stream' }), fragment };
}

export function withMediaKey(url: string, fragment: string): string {
  return `${url.split('#')[0]}#${fragment}`;
}

export function isLockedMediaUrl(url: string | null | undefined): boolean {
  return !!url && /#e2ee=/.test(url);
}

const mediaCache = new Map<string, Promise<string>>();
/** Locked media ko download karke device par kholta hai aur blob: URL deta hai. */
export function openLockedMedia(url: string, mime?: string): Promise<string> {
  const hit = mediaCache.get(url);
  if (hit) return hit;
  const job = (async () => {
    const parsed = parseMediaFragment(url);
    if (!parsed) return url;
    // Locked message me link chhupa hota hai, isliye Cloudflare (media.pixelgram.cv) wala badlav yahin.
    const marker = '/functions/v1/b2-media/';
    const at = parsed.base.indexOf(marker);
    const fetchUrl = at >= 0 ? `https://media.pixelgram.cv/${parsed.base.slice(at + marker.length)}` : parsed.base;
    const res = await fetch(fetchUrl);
    if (!res.ok) throw new Error(`media ${res.status}`);
    const plain = await decryptBytes(await res.arrayBuffer(), parsed.key, parsed.iv);
    return URL.createObjectURL(new Blob([plain as BlobPart], { type: mime || guessMime(parsed.base) }));
  })();
  mediaCache.set(url, job);
  job.catch(() => mediaCache.delete(url));
  return job;
}

function guessMime(url: string): string {
  const ext = (url.split('?')[0].split('.').pop() || '').toLowerCase();
  const map: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic',
    mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/mp4', webm: 'audio/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4',
    ogg: 'audio/ogg', wav: 'audio/wav', aac: 'audio/aac', pdf: 'application/pdf',
  };
  return map[ext] || 'application/octet-stream';
}
