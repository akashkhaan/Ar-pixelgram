import { useSyncExternalStore } from 'react';
import type { AppVideo } from '@/services/videos';

/**
 * YouTube jaisa mini player: watch page se bahar jaane par chalta video
 * neeche chhote box me chalta rehta hai. Tap karo to wahi se poora khulta hai.
 */
export type MiniPlayerState = { video: AppVideo; time: number; key: number } | null;

let state: MiniPlayerState = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function getMiniPlayer(): MiniPlayerState {
  return state;
}

export function openMiniPlayer(video: AppVideo, time: number) {
  state = { video, time, key: (state?.key || 0) + 1 };
  emit();
}

export function closeMiniPlayer() {
  if (!state) return;
  state = null;
  emit();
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

/** Reels / posts / watch page / create screens par mini player nahi dikhta. */
export function isMiniPlayerBlockedPath(pathname: string): boolean {
  if (['/', '/home', '/reels', '/stories', '/create', '/create-reel', '/upload-video', '/login', '/register'].includes(pathname))
    return true;
  return pathname.startsWith('/post/') || pathname.startsWith('/videos/') || pathname.startsWith('/s/');
}
