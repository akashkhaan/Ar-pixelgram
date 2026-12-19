import { useSyncExternalStore } from 'react';
import type { AppVideo } from '@/services/videos';

/**
 * YouTube jaisa mini player: watch page chhodne par WAHI chalta hua <video> element
 * neeche chhote box me shift ho jata hai — na rukta hai, na shuru se chalta hai.
 */
export type MiniPlayerState = { video: AppVideo; el: HTMLVideoElement; key: number } | null;

let state: MiniPlayerState = null;
let skipAnim = false;

/** Player khinch kar mini bana ho to box pehle se sahi jagah hai — dobara animation nahi. */
export function skipNextMiniAnim() {
  skipAnim = true;
}
let host: HTMLDivElement | null = null;
let overlay: HTMLDivElement | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function ensureHost() {
  if (host) return host;
  host = document.createElement('div');
  host.className = 'pgv-mini';
  host.style.display = 'none';
  overlay = document.createElement('div');
  overlay.className = 'pgv-mini-ui';
  host.appendChild(overlay);
  document.body.appendChild(host);
  return host;
}

/** React UI (buttons) isme portal hota hai. */
export function getMiniOverlay(): HTMLDivElement {
  ensureHost();
  return overlay as HTMLDivElement;
}

export function getMiniPlayer(): MiniPlayerState {
  return state;
}

/** Watch page band hote hi chalta video element yahan shift — usi pal, bina ruke. */
export function openMiniPlayer(video: AppVideo, el: HTMLVideoElement) {
  const h = ensureHost();
  if (state && state.el !== el) disposeEl(state.el);
  // Purane page ke React handlers is element se alag karo (warna band page ke handlers chalte).
  for (const k of Object.keys(el)) if (k.startsWith('__react')) delete (el as unknown as Record<string, unknown>)[k];
  el.removeAttribute('class');
  el.removeAttribute('style');
  el.controls = false;
  el.playsInline = true;
  h.insertBefore(el, h.firstChild); // isi task me dobara lagaya, isliye browser video pause nahi karta
  h.style.animation = skipAnim ? 'none' : '';
  skipAnim = false;
  h.style.display = '';
  h.style.visibility = '';
  if (el.paused && !el.ended) void el.play().catch(() => {});
  state = { video, el, key: (state?.key || 0) + 1 };
  emit();
}

function disposeEl(el: HTMLVideoElement) {
  try {
    el.pause();
    el.removeAttribute('src');
    el.load();
  } catch {
    /* ignore */
  }
  el.remove();
}

/** Haath se khiska hua box wapas apni default jagah (neeche right). */
function resetMiniPosition() {
  if (!host) return;
  host.style.left = '';
  host.style.top = '';
  host.style.right = '';
  host.style.bottom = '';
}

/** Mini box ko haath se kahin bhi khiskao — upar, neeche, left, right. */
export function moveMiniPlayer(left: number, top: number) {
  if (!host) return;
  host.style.right = 'auto';
  host.style.bottom = 'auto';
  host.style.left = `${left}px`;
  host.style.top = `${top}px`;
}

export function getMiniHost(): HTMLDivElement | null {
  return host;
}

export function closeMiniPlayer() {
  if (!state) return;
  disposeEl(state.el);
  state = null;
  if (host) host.style.display = 'none';
  resetMiniPosition();
  emit();
}

/**
 * Bada player khulte hi WAHI chalta element mini box se nikaal kar de do (bina ruke).
 * Caller ko isi task me use DOM me lagana hai, warna browser video pause kar deta hai.
 */
export function takeMiniElement(videoId: string | undefined): HTMLVideoElement | null {
  if (!state || !videoId || state.video.id !== videoId) return null;
  const el = state.el;
  state = null;
  if (host) host.style.display = 'none';
  resetMiniPosition();
  emit();
  return el;
}

/** Bada player se nikla element band karna ho (doosra video khula) */
export function disposeVideoElement(el: HTMLVideoElement) {
  disposeEl(el);
}

/** Watch page par wahi video khul raha ho to box chhupa do, awaz tab tak chalti rahe. */
export function setMiniHidden(hidden: boolean) {
  if (host && state) host.style.visibility = hidden ? 'hidden' : '';
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useMiniPlayer(): MiniPlayerState {
  return useSyncExternalStore(subscribe, getMiniPlayer, getMiniPlayer);
}

/** Reels / posts / stories / create screens par mini player band. */
export function isMiniPlayerBlockedPath(pathname: string): boolean {
  if (['/', '/home', '/reels', '/stories', '/create', '/create-reel', '/upload-video', '/login', '/register'].includes(pathname))
    return true;
  return pathname.startsWith('/post/') || pathname.startsWith('/videos/') || pathname.startsWith('/s/');
}
