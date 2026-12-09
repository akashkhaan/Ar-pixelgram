// App khulte hi Reels, Videos aur in screens ka code + data peeche se le aate hain,
// taaki screen kholne par "Loading..." na dikhe — bilkul Posts jaisa turant khule.
import { readScreenCache, writeScreenCache } from '@/lib/screenCache';
import { getReelsFeed } from '@/services/api';
import { getVideosFeed } from '@/services/videos';

let started = false;

export function prewarmScreens() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const run = async () => {
    // Screens ka code pehle se load karke rakho
    void import('@/pages/reels/ReelsPage').catch(() => {});
    void import('@/pages/videos/VideosPage').catch(() => {});
    void import('@/pages/chat/ChatListPage').catch(() => {});
    void import('@/pages/people/PeoplePage').catch(() => {});
    void import('@/pages/profile/ProfilePage').catch(() => {});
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
  window.setTimeout(() => { void run(); }, 1200);
}
