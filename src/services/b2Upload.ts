import { optimizeMp4ForStreaming } from './mp4Interleave';
import { supabase } from '@/db/supabase';

/**
 * Backblaze B2 media storage (private bucket). Login/account data stays in Supabase;
 * reels, posts, stories, videos and chat media are uploaded to B2 through the Supabase
 * `b2-media` function, which signs upload links and turns the saved URL into a
 * short-lived playback link. Saved URLs look like
 *   <SUPABASE_URL>/functions/v1/b2-media/<kind>/<userId>/<file>
 */
export type B2Kind = 'reels' | 'posts' | 'stories' | 'videos' | 'chat';

const SINGLE_MAX = 16 * 1024 * 1024;
const PART_SIZE = 8 * 1024 * 1024;
const PARALLEL_PARTS = 3;

const base = () => (import.meta.env.VITE_SUPABASE_URL as string).replace(/\/+$/, '');
const functionUrl = () => `${base()}/functions/v1/b2-media`;

export function b2MediaUrl(key: string): string {
  return `${functionUrl()}/${key}`;
}

export function isB2MediaUrl(url: string | null | undefined): boolean {
  return !!url && (url.includes('/functions/v1/b2-media/') || url.startsWith('https://media.pixelgram.cv/'));
}

function extensionFor(file: Blob & { name?: string }): string {
  const fromName = String(file.name || '').toLowerCase().match(/\.([a-z0-9]{2,5})$/);
  if (fromName) return fromName[1];
  const sub = (file.type.split('/')[1] || 'bin').replace('quicktime', 'mov').replace('jpeg', 'jpg');
  return sub.replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin';
}

/** Stable object key; `pathHint` (an old Supabase path) keeps resumable uploads on the same key. */
export function makeB2Key(kind: B2Kind, userId: string, file: Blob & { name?: string }, pathHint?: string): string {
  const hinted = pathHint ? pathHint.split('/').pop() || '' : '';
  const random = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${extensionFor(file)}`;
  const name = (hinted || random).replace(/[^A-Za-z0-9._-]/g, '_').slice(-180);
  return `${kind}/${userId}/${name}`;
}

async function accessToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) throw new Error('Login session expire ho gaya — dobara login karke try karein');
  return data.session.access_token;
}

async function call<T>(payload: Record<string, unknown>): Promise<T> {
  const token = await accessToken();
  const response = await fetch(functionUrl(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body?.error || `Media storage error (${response.status})`) as Error & { code?: string; status?: number };
    error.code = body?.code;
    error.status = response.status;
    throw error;
  }
  return body as T;
}

function put(url: string, blob: Blob, contentType: string | null, onBytes: (sent: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    if (contentType) xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (event) => onBytes(event.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onBytes(blob.size);
        resolve((xhr.getResponseHeader('ETag') || '').replace(/"/g, ''));
      } else reject(new Error(`Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Network problem — upload ruk gaya'));
    xhr.ontimeout = () => reject(new Error('Upload timeout'));
    xhr.send(blob);
  });
}

async function withRetry<T>(work: () => Promise<T>, tries = 5): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < tries; attempt++) {
    try { return await work(); } catch (error) {
      last = error;
      const status = (error as { status?: number }).status;
      if (status === 400 || status === 401 || status === 403) break;
      await new Promise((r) => setTimeout(r, Math.min(10_000, 1000 * 2 ** attempt)));
    }
  }
  throw last;
}

interface SavedMultipart { uploadId: string; size: number; etags: Record<string, string> }

/** Upload a photo/video/audio to B2 with 0-100% progress. Returns the URL to save in the database. */
export async function uploadToB2(
  kind: B2Kind,
  file: Blob & { name?: string },
  userId: string,
  onProgress?: (percent: number) => void,
  pathHint?: string,
): Promise<string> {
  // Videos: awaaz/video saath-saath + index aage, bina re-encode (Instagram jaisa smooth play).
  file = await optimizeMp4ForStreaming(file);
  const key = makeB2Key(kind, userId, file, pathHint);
  const contentType = file.type || 'application/octet-stream';
  const report = (sent: number) => onProgress?.(Math.min(99, Math.round((sent / Math.max(1, file.size)) * 100)));

  if (file.size <= SINGLE_MAX) {
    await withRetry(async () => {
      const { url } = await call<{ url: string }>({ action: 'single', key, contentType });
      await put(url, file, contentType, report);
    });
    onProgress?.(100);
    return b2MediaUrl(key);
  }

  // Big file: multipart, finished parts are remembered so a reopen continues where it stopped.
  const storeKey = `b2mp_${key}`;
  const total = Math.ceil(file.size / PART_SIZE);
  let saved: SavedMultipart | null = null;
  try { saved = JSON.parse(localStorage.getItem(storeKey) || 'null'); } catch { saved = null; }
  if (!saved || saved.size !== file.size) {
    const { uploadId } = await withRetry(() => call<{ uploadId: string }>({ action: 'create', key, contentType }));
    saved = { uploadId, size: file.size, etags: {} };
  }
  const state = saved;
  const persist = () => { try { localStorage.setItem(storeKey, JSON.stringify(state)); } catch { /* storage full */ } };
  persist();

  const inFlight = new Map<number, number>();
  const doneBytes = () => Object.keys(state.etags).reduce((sum, n) => sum + Math.min(PART_SIZE, file.size - (Number(n) - 1) * PART_SIZE), 0);
  const update = () => report(doneBytes() + [...inFlight.values()].reduce((a, b) => a + b, 0));
  update();

  const pending = Array.from({ length: total }, (_, i) => i + 1).filter((n) => !state.etags[n]);
  let urls: Record<string, string> = {};
  const signBatch = async (numbers: number[]) => {
    const result = await withRetry(() => call<{ urls: Record<string, string> }>({ action: 'sign', key, uploadId: state.uploadId, parts: numbers }));
    urls = { ...urls, ...result.urls };
  };

  const uploadPart = async (n: number) => {
    await withRetry(async () => {
      if (!urls[n]) await signBatch([n, ...pending.filter((p) => p !== n && !state.etags[p] && !urls[p]).slice(0, 49)]);
      const chunk = file.slice((n - 1) * PART_SIZE, Math.min(file.size, n * PART_SIZE));
      try {
        const etag = await put(urls[n], chunk, null, (sent) => { inFlight.set(n, sent); update(); });
        if (!etag) throw new Error('Upload confirmation missing');
        state.etags[n] = etag;
      } catch (error) {
        delete urls[n]; // signed link may have expired: sign again on retry
        throw error;
      } finally { inFlight.delete(n); }
      persist();
      update();
    });
  };

  const queue = [...pending];
  await Promise.all(Array.from({ length: Math.min(PARALLEL_PARTS, queue.length) }, async () => {
    while (queue.length) await uploadPart(queue.shift()!);
  }));

  try {
    await withRetry(() => call({
      action: 'complete', key, uploadId: state.uploadId,
      parts: Array.from({ length: total }, (_, i) => ({ n: i + 1, etag: state.etags[i + 1] })),
    }), 3);
  } catch (error) {
    if (/NoSuchUpload|InvalidPart/.test(String((error as { code?: string }).code || ''))) localStorage.removeItem(storeKey);
    throw error;
  }
  localStorage.removeItem(storeKey);
  onProgress?.(100);
  return b2MediaUrl(key);
}
