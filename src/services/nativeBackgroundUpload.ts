import { Capacitor, registerPlugin } from '@capacitor/core';
import { supabase } from '@/db/supabase';
import type { PersistentUploadJob } from './persistentUploadQueue';
import { nativeUploadPayload } from './nativeUploadPayload';
import { doneUrlFor, startUpload, updateUpload, finishUpload, setUploadNativeOwned } from './uploadManager';
import { notifyFollowersOfNewContent } from './api';
import { b2MediaUrl, makeB2Key } from './b2Upload';
import { optimizeMp4ForStreaming } from './mp4Interleave';

interface NativeState {
  id: string; persistentJobId: string; userId: string; kind: PersistentUploadJob['kind']; label: string;
  status: 'staging' | 'queued' | 'uploading' | 'complete' | 'error'; progress: number;
  recordId?: string; error?: string; caption?: string; visibility?: string; notified?: boolean;
}
interface UploadPlugin {
  prepare(data: Record<string, unknown>): Promise<void>;
  appendChunk(data: { id: string; part: 'media' | 'cover'; data: string }): Promise<void>;
  enqueue(data: { id: string }): Promise<void>;
  resume(): Promise<void>;
  list(): Promise<{ jobs: NativeState[] }>;
  acknowledge(data: { id: string }): Promise<void>;
  markNotified(data: { id: string }): Promise<void>;
  announce(data: { label: string }): Promise<void>;
  stagingProgress(data: { label: string; progress: number }): Promise<void>;
  unannounce(): Promise<void>;
}
const NativeUpload = registerPlugin<UploadPlugin>('BackgroundUpload');
const uiIds = new Map<string, string>();
const callbacks = new Map<string, { resolve: (id: string) => void; reject: (error: Error) => void }>();
let timer: ReturnType<typeof setInterval> | undefined;
let reconciliation: Promise<Set<string>> | undefined;
let installed = false;

export function supportsNativeBackgroundUpload(): boolean {
  return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('BackgroundUpload');
}

/** Base64 browser khud (background me) banata hai — JS main thread free rehta hai, app hang nahi hota. */
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => { const s = String(reader.result || ''); resolve(s.slice(s.indexOf(',') + 1)); };
    reader.onerror = () => reject(reader.error || new Error('File read failed'));
    reader.readAsDataURL(blob);
  });
}
const nextTick = () => new Promise<void>((r) => setTimeout(r, 0));

async function copyBlob(id: string, part: 'media' | 'cover', blob: Blob, onBytes?: (done: number) => void) {
  // Bounded bridge messages, never one enormous base64 allocation for a video.
  const chunkBytes = 512 * 1024;
  let next: Promise<string> | null = blob.size > 0 ? blobToBase64(blob.slice(0, chunkBytes)) : null;
  for (let offset = 0; next; offset += chunkBytes) {
    const data = await next;
    const after = offset + chunkBytes;
    // Agla tukda padhna saath-saath shuru, taki copy jaldi ho.
    next = after < blob.size ? blobToBase64(blob.slice(after, after + chunkBytes)) : null;
    await NativeUpload.appendChunk({ id, part, data });
    onBytes?.(Math.min(blob.size, after));
    // Har tukde ke baad UI ko saans lene do (scroll/tap smooth rahe).
    await nextTick();
  }
}

/** Upload dabate hi phone par turant "Uploading" notification (purane APK par chupchap skip). */
export function announceNativeUpload(label: string) {
  if (!supportsNativeBackgroundUpload()) return;
  void NativeUpload.announce({ label }).catch(() => {});
}
function unannounceNativeUpload() {
  void NativeUpload.unannounce().catch(() => {});
}

export async function startNativeBackgroundUpload(job: PersistentUploadJob, existingUiId?: string): Promise<{ recordId: string } | null> {
  if (!supportsNativeBackgroundUpload()) return null;
  announceNativeUpload(job.label);
  try {
    return await startNativeBackgroundUploadInner(job, existingUiId);
  } catch (error) {
    unannounceNativeUpload();
    throw error;
  }
}

/**
 * Upload dabate hi 1% se count shuru: file phone ke upload folder me copy hone wala hissa
 * pehle 1–20% hai, phir asli network upload 20–100% (Android service wahi se aage gine).
 */
export const STAGING_SHARE = 20;
function makeStageReporter(label: string, uiId?: string) {
  let last = 0;
  let lastNativeAt = 0;
  return (percent: number) => {
    const p = Math.max(1, Math.min(STAGING_SHARE, Math.round(percent)));
    if (p <= last) return;
    last = p;
    if (uiId) updateUpload(uiId, p);
    const now = Date.now();
    if (now - lastNativeAt < 250 && p < STAGING_SHARE) return;
    lastNativeAt = now;
    void NativeUpload.stagingProgress({ label, progress: p }).catch(() => {});
  };
}

async function startNativeBackgroundUploadInner(job: PersistentUploadJob, existingUiId?: string): Promise<{ recordId: string }> {
  const stage = makeStageReporter(job.label, existingUiId);
  stage(1);
  // Awaaz/video ko saath-saath rakh do taki reel bina atke chale (quality same, re-encode nahi).
  const original = new File([job.fileBlob], job.fileName || 'media', { type: job.fileType || job.fileBlob.type });
  const media = await optimizeMp4ForStreaming(original);
  if (media !== original) job = { ...job, fileBlob: media };
  stage(2);
  const { data, error } = await supabase.auth.getSession();
  const session = data.session;
  if (error || !session?.access_token || session.user.id !== job.userId) throw new Error('Dobara login karke upload karein');
  const id = crypto.randomUUID();
  const base = import.meta.env.VITE_SUPABASE_URL;
  const path = job.storagePath || `${job.userId}/${job.kind}_${id}`;
  const bucket = job.kind === 'story' ? 'stories' : job.kind === 'reel' ? 'reels' : job.kind === 'post' ? 'posts' : 'videos';
  const coverBucket = job.kind === 'video' ? 'videos' : 'posts';
  const coverPath = `${job.userId}/cover_${id}.jpg`;
  // Media goes to Backblaze B2 (Android signs each part through the b2-media function).
  const b2Key = makeB2Key(bucket, job.userId, job.fileBlob, path);
  const b2CoverKey = makeB2Key(coverBucket, job.userId, job.coverBlob || job.fileBlob, coverPath);
  const publicUrl = b2MediaUrl(b2Key);
  // Reel: cover na ho to bhi Android video se frame nikaal kar yahi cover upload karta hai.
  const coverUrl = job.coverBlob || job.kind === 'reel' ? b2MediaUrl(b2CoverKey) : null;
  const recordId = crypto.randomUUID();
  const publishing = nativeUploadPayload(job, publicUrl, coverUrl, recordId);
  if (existingUiId) setUploadNativeOwned(existingUiId, true);
  await NativeUpload.prepare({ id, persistentJobId: job.id, userId: job.userId, kind: job.kind,
    label: job.label, base, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
    accessToken: session.access_token, refreshToken: session.refresh_token,
    bucket, path, b2Key, b2CoverKey, contentType: job.fileType || 'application/octet-stream', size: job.fileBlob.size,
    coverBucket, coverPath, coverSize: job.coverBlob?.size || 0, recordId, ...publishing,
    caption: job.caption || '', visibility: job.videoVisibility || 'public' });
  try {
    const total = job.fileBlob.size + (job.coverBlob?.size || 0) || 1;
    await copyBlob(id, 'media', job.fileBlob, (done) => stage(2 + (done / total) * (STAGING_SHARE - 2)));
    const mediaSize = job.fileBlob.size;
    if (job.coverBlob) await copyBlob(id, 'cover', job.coverBlob, (done) => stage(2 + ((mediaSize + done) / total) * (STAGING_SHARE - 2)));
    stage(STAGING_SHARE);
    // Only after all bytes/metadata are owned by Android can the WebView disappear safely.
    await NativeUpload.enqueue({ id });
  } catch (error) {
    await NativeUpload.acknowledge({ id }).catch(() => {});
    if (existingUiId) setUploadNativeOwned(existingUiId, false);
    throw error;
  }
  uiIds.set(id, existingUiId || startUpload(job.kind, job.label, undefined, undefined, 0, true));
  installNativeUploadObserver();
  const result = new Promise<string>((resolve, reject) => callbacks.set(id, { resolve, reject }));
  void reconcileNativeUploads().catch(() => {});
  return { recordId: await result };
}

export function reconcileNativeUploads(): Promise<Set<string>> {
  if (!supportsNativeBackgroundUpload()) return Promise.resolve(new Set());
  if (reconciliation) return reconciliation;
  reconciliation = readNativeUploads().finally(() => { reconciliation = undefined; });
  return reconciliation;
}

async function readNativeUploads(): Promise<Set<string>> {
  const claimed = new Set<string>();
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) return claimed;
    const { jobs } = await NativeUpload.list();
    for (const job of jobs) {
      if (job.userId !== userId) continue;
      claimed.add(job.persistentJobId);
      if (job.status === 'staging') continue;
      // Taiyari (copy) poori ho chuki hai, isliye count kabhi 20% se neeche wapas na jaye.
      const shown = Math.max(STAGING_SHARE, job.progress || 0);
      const uiId = uiIds.get(job.id) || startUpload(job.kind, job.label, undefined, undefined, shown, true);
      uiIds.set(job.id, uiId);
      if (job.status === 'queued' || job.status === 'uploading') {
        updateUpload(uiId, shown);
        continue;
      }
      const queue = await import('./persistentUploadQueue');
      await queue.deletePersistentJob(job.persistentJobId);
      const pending = callbacks.get(job.id);
      callbacks.delete(job.id);
      if (job.status === 'complete' && job.recordId) {
        finishUpload(uiId, undefined, doneUrlFor(job.kind, job.recordId));
        pending?.resolve(job.recordId);
        if (!job.notified && (job.kind !== 'video' || job.visibility === 'public')) {
          // Existing follower notifications remain best-effort and are delivered when the app returns.
          await NativeUpload.markNotified({ id: job.id });
          void notifyFollowersOfNewContent(userId, `new_${job.kind}`, job.recordId, job.caption || null);
        }
      } else {
        const error = job.error || 'Upload fail hua — dobara try karein';
        finishUpload(uiId, error);
        pending?.reject(new Error(error));
      }
      await NativeUpload.acknowledge({ id: job.id });
      uiIds.delete(job.id);
    }
  return claimed;
}

/** Only called while the app is visible; restarts durable work after an OS process restart. */
export async function resumeNativeUploads() {
  if (!supportsNativeBackgroundUpload()) return;
  await NativeUpload.resume();
}

export function installNativeUploadObserver() {
  if (!supportsNativeBackgroundUpload() || installed) return;
  installed = true;
  const resume = () => { if (document.visibilityState !== 'hidden') void reconcileNativeUploads().catch(() => {}); };
  window.addEventListener('focus', resume);
  document.addEventListener('visibilitychange', resume);
  timer = setInterval(resume, 1000);
  void timer;
}
