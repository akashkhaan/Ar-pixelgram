// Share link hamesha apne domain ka hota hai (Instagram jaisa): pixelgram.cv/s/...
// Website us /s/ link ko peeche se preview server ko de deti hai, jo WhatsApp /
// Facebook / Telegram ko photo deta hai aur insaan ko app ke page par bhej deta hai.
export const SITE_ORIGIN = 'https://pixelgram.cv';
const PREVIEW_SERVER = 'https://ar-pixelgram-music-api.onrender.com';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export function getShareBase(): string {
  const fromEnv = (import.meta.env.VITE_SHARE_BASE_URL || '').replace(/\/+$/, '');
  return fromEnv || SITE_ORIGIN;
}

export type ShareKind = 'video' | 'post' | 'reel' | 'profile';

export function previewShareUrl(kind: ShareKind, id: string): string {
  return `${getShareBase()}/s/${kind}/${id}`;
}

/**
 * App ka link (/videos/:id, /post/:id, /reels?r=:id, /profile/:id) ko
 * photo-preview wale share link me badalta hai. Pehchan na ho to wahi link.
 */
export function toPreviewShareUrl(appUrl: string): string {
  try {
    const u = new URL(appUrl, 'https://app.local');
    const path = u.pathname;
    let m = path.match(new RegExp(`^/videos?/(${UUID})`, 'i'));
    if (m) return previewShareUrl('video', m[1]);
    m = path.match(new RegExp(`^/posts?/(${UUID})`, 'i'));
    if (m) return previewShareUrl('post', m[1]);
    if (/^\/reels?/i.test(path)) {
      const r = u.searchParams.get('r') || path.split('/')[2] || '';
      if (new RegExp(`^${UUID}$`, 'i').test(r)) return previewShareUrl('reel', r);
    }
    m = path.match(new RegExp(`^/profile/(${UUID})`, 'i'));
    if (m) return previewShareUrl('profile', m[1]);
    // Pehchan na ho to bhi link apne domain ka hi jaye (app ke andar origin localhost hota hai).
    if (u.origin !== getShareBase()) return `${getShareBase()}${u.pathname === '/' ? '' : u.pathname}${u.search}${u.hash}`;
  } catch {
    /* ignore */
  }
  return appUrl;
}

/** Group invite link: WhatsApp/Instagram par group naam + photo ke saath "Join" page khulta hai. */
export function groupInviteShareUrl(inviteToken: string): string {
  return `${getShareBase()}/s/group/${encodeURIComponent(inviteToken)}`;
}

let lastWarm = 0;
/** Free server so jata hai; share sheet khulte hi jaga dete hain taaki preview jaldi aaye. */
export function warmShareServer(): void {
  const now = Date.now();
  if (now - lastWarm < 60_000) return;
  lastWarm = now;
  try {
    const server = (import.meta.env.VITE_MUSIC_API_URL || '').replace(/\/+$/, '') || PREVIEW_SERVER;
    void fetch(`${server}/healthz`, { mode: 'no-cors', cache: 'no-store' }).catch(() => {});
  } catch {
    /* ignore */
  }
}

/** Share link (/s/<kind>/<id>) ka app ke andar wala page. Server ke appPathForShare jaisa hi. */
export function appPathForShareLink(kind: string, id: string): string {
  const k = kind.toLowerCase();
  if (k === 'group') return /^[A-Za-z0-9_-]{8,80}$/.test(id) ? `/group/join/${id}` : '/home';
  if (!new RegExp(`^${UUID}$`, 'i').test(id)) return '/home';
  if (k === 'video') return `/videos/${id}`;
  if (k === 'post') return `/post/${id}`;
  if (k === 'reel') return `/reels?r=${id}`;
  if (k === 'profile') return `/profile/${id}`;
  return '/home';
}
