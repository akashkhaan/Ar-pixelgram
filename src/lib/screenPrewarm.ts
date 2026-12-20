// App khulte hi Reels, Videos aur in screens ka code + data peeche se le aate hain,
// taaki screen kholne par "Loading..." na dikhe — bilkul Posts jaisa turant khule.
import { readScreenCache, writeScreenCache } from '@/lib/screenCache';
import { getReelsFeed } from '@/services/api';
import { getVideosFeed } from '@/services/videos';
import { onLaunchDone } from '@/lib/launchGate';

let started = false;

export function prewarmScreens() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const run = async () => {
    // Screens ka code pehle se load karke rakho
    // Ek-ek karke, beech me thoda ruk ke (sab ek saath load hone se app atakta tha)
    const pages = [
      () => import('@/pages/reels/ReelsPage'),
      () => import('@/pages/videos/VideosPage'),
      () => import('@/pages/chat/ChatListPage'),
      () => import('@/pages/people/PeoplePage'),
      () => import('@/pages/profile/ProfilePage'),
    ];
    for (const load of pages) {
      try { await load(); } catch { /* ignore */ }
      await new Promise((r) => window.setTimeout(r, 120));
    }
    try {
      if (!readScreenCache('videos')) {
        const rows = await getVideosFeed(40, 0);
        if (!readScreenCache('videos')) writeScreenCache('videos', rows);
      }
    } catch { /* screen khud dobara laayegi */ }
    try {
      if (!localStorage.getItem('pixelgram_cached_reels')) {
        const rows = await getReelsFeed(20, 0);
        if (rows.length && !localStorage.getItem('pixelgram_cached_reels')) {
          localStorage.setItem('pixelgram_cached_reels', JSON.stringify(rows.slice(0, 15)));
          sessionStorage.setItem('pixelgram_cached_reels', JSON.stringify(rows.slice(0, 15)));
        }
      }
    } catch { /* ignore */ }
  };
  // App khulne ke turant baad heavy kaam na ho (heng na ho): launch screen hatne ke baad,
  // phone free hone par (idle) hi peeche se load karo.
  const w = window as any;
  const idle = (cb: () => void) =>
    typeof w.requestIdleCallback === 'function' ? w.requestIdleCallback(cb, { timeout: 4000 }) : window.setTimeout(cb, 1500);
  onLaunchDone(() => { window.setTimeout(() => idle(() => { void run(); }), 1500); });
}
