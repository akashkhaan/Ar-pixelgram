/**
 * Video ka pehla frame (thumbnail) nikaalta hai taaki chat me kaala dabba na dikhe.
 * Memory + localStorage cache — bheja hua video turant apne frame ke saath dikhe.
 */
const memory = new Map<string, string>();
const inflight = new Map<string, Promise<string | null>>();
const LS_PREFIX = 'vposter_';

function cacheKey(url: string) {
  return LS_PREFIX + url.split('?')[0].slice(-120);
}

export function getCachedPoster(url: string): string | null {
  if (!url) return null;
  const m = memory.get(url);
  if (m) return m;
  try {
    const v = localStorage.getItem(cacheKey(url));
    if (v) { memory.set(url, v); return v; }
  } catch {}
  return null;
}

export function setCachedPoster(url: string, dataUrl: string) {
  if (!url || !dataUrl) return;
  memory.set(url, dataUrl);
  try { localStorage.setItem(cacheKey(url), dataUrl); } catch {
    // Storage full — memory cache kaafi hai
  }
}

function capture(src: string, crossOrigin: boolean): Promise<string | null> {
  return new Promise(resolve => {
    const v = document.createElement('video');
    if (crossOrigin) v.crossOrigin = 'anonymous';
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    let done = false;
    const finish = (val: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      v.removeAttribute('src');
      try { v.load(); } catch {}
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), 15000);
    v.addEventListener('loadeddata', () => {
      try {
        const t = Math.min(0.5, (v.duration || 1) / 3);
        v.currentTime = Number.isFinite(t) && t > 0 ? t : 0.1;
      } catch { finish(null); }
    }, { once: true });
    v.addEventListener('seeked', () => {
      try {
        const w = v.videoWidth, h = v.videoHeight;
        if (!w || !h) return finish(null);
        const scale = Math.min(1, 480 / Math.max(w, h));
        const c = document.createElement('canvas');
        c.width = Math.round(w * scale);
        c.height = Math.round(h * scale);
        c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
        finish(c.toDataURL('image/jpeg', 0.72));
      } catch { finish(null); }
    }, { once: true });
    v.addEventListener('error', () => finish(null), { once: true });
    v.src = src;
  });
}

/** Local file (gallery) se thumbnail */
export function posterFromFile(file: Blob, objectUrl?: string): Promise<string | null> {
  const src = objectUrl || URL.createObjectURL(file);
  return capture(src, false);
}

/** Uploaded video URL se thumbnail (cache ke saath) */
export function posterFromUrl(url: string): Promise<string | null> {
  const cached = getCachedPoster(url);
  if (cached) return Promise.resolve(cached);
  const existing = inflight.get(url);
  if (existing) return existing;
  const p = capture(url, true).then(res => {
    inflight.delete(url);
    if (res) setCachedPoster(url, res);
    return res;
  });
  inflight.set(url, p);
  return p;
}
