// End-to-end encryption service: device key, public keys, lock/unlock of chat text.
import { supabase } from '@/db/supabase';
import { decryptContent, encryptForDevices, generateDeviceKeyPair, isEncrypted, type E2EEDevice } from '@/lib/e2ee/core';

export { isEncrypted };
export const UNREADABLE_TEXT = '🔒 This message can\'t be opened on this device';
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
    devicePromise = loadOrCreate(userId).catch(err => { console.warn('e2ee unavailable', err); devicePromise = null; return null; });
  }
  return devicePromise;
}

async function currentDevice(): Promise<StoredDevice | null> {
  const { data } = await supabase.auth.getUser();
  return ensureDevice(data?.user?.id);
}

async function devicesFor(userIds: string[]): Promise<Map<string, E2EEDevice[]>> {
  const map = new Map<string, E2EEDevice[]>();
  if (!userIds.length) return map;
  const { data, error } = await supabase.from('e2ee_device_keys').select('device_id, user_id, public_key').in('user_id', userIds);
  if (error) throw error;
  for (const row of (data || []) as Array<E2EEDevice & { user_id: string }>) {
    const list = map.get(row.user_id) || [];
    list.push(row);
    map.set(row.user_id, list);
  }
  return map;
}

/**
 * Text ko sirf in users ke devices ke liye lock karta hai. Agar kisi user ka koi device key
 * abhi registered nahi (purana app), to text bina badle lauta deta hai taaki message na ruke.
 */
export async function encryptForUsers(text: string, userIds: string[]): Promise<string> {
  if (!text || isEncrypted(text)) return text;
  try {
    const me = await currentDevice();
    if (!me) return text;
    const ids = [...new Set([...userIds, me.userId])].filter(Boolean);
    const map = await devicesFor(ids);
    if (ids.some(id => !(map.get(id)?.length))) return text;
    const devices = [...map.values()].flat();
    if (!devices.some(d => d.device_id === me.deviceId)) devices.push({ device_id: me.deviceId, public_key: me.publicKey });
    return await encryptForDevices(text, me, devices);
  } catch (err) {
    console.warn('e2ee encrypt failed, sending normally', err);
    return text;
  }
}

export async function encryptForGroup(text: string, groupId: string): Promise<string> {
  const { data } = await supabase.from('group_members').select('user_id').eq('group_id', groupId);
  const ids = (data || []).map((m: { user_id: string }) => m.user_id).filter(Boolean);
  if (!ids.length) return text;
  return encryptForUsers(text, ids);
}

export async function decryptText(content: string | null | undefined): Promise<string> {
  const raw = content || '';
  if (!isEncrypted(raw)) return raw;
  const me = await currentDevice();
  if (!me) return UNREADABLE_TEXT;
  return (await decryptContent(raw, me)) ?? UNREADABLE_TEXT;
}

export async function decryptRow<T extends { content?: string | null }>(row: T): Promise<T> {
  if (!row || !isEncrypted(row.content)) return row;
  return { ...row, content: await decryptText(row.content) };
}

export function decryptRows<T extends { content?: string | null }>(rows: T[]): Promise<T[]> {
  return Promise.all((rows || []).map(decryptRow));
}
