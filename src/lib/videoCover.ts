/**
 * Reel ka cover (thumbnail) video ke asli frame se.
 * Pehle video ko seek karke frame decode hone ka intezaar hota hai — bina seek
 * ke canvas me kaala (black) frame aata tha. Kaala frame mile to aage ke frame
 * try hote hain.
 */

const MAX_SIDE = 720;

/** Canvas/frame lagbhag poora kaala hai? (chhote 24x24 sample se) */
export function isDarkSource(src: CanvasImageSource, w: number, h: number): boolean {
  try {
    const c = document.createElement('canvas');
    c.width = 24;
    c.height = 24;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx || !w || !h) return false;
    ctx.drawImage(src, 0, 0, 24, 24);
    const d = ctx.getImageData(0, 0, 24, 24).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    return sum / (d.length / 4) < 10;
  } catch {
    return false; // cross-origin ya koi aur dikkat: kaala maan kar kuch na todo
  }
}

function waitFrame(v: HTMLVideoElement): Promise<void> {
  return new Promise((resolve) => {
    const anyV = v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    if (typeof anyV.requestVideoFrameCallback === 'function') anyV.requestVideoFrameCallback(() => finish());
    setTimeout(finish, 250);
  });
}

function seek(v: HTMLVideoElement, t: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { v.removeEventListener('seeked', ok); resolve(false); }, 6000);
    const ok = () => { clearTimeout(timer); resolve(true); };
    v.addEventListener('seeked', ok, { once: true });
    try { v.currentTime = t; } catch { clearTimeout(timer); resolve(false); }
  });
}

/** Video (local file ya URL) se pehla saaf (non-black) frame JPEG Blob me. */
export function captureVideoCover(src: string, crossOrigin = false): Promise<Blob | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    if (crossOrigin) v.crossOrigin = 'anonymous';
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    let finished = false;
    const finish = (b: Blob | null) => {
      if (finished) return;
      finished = true;
      clearTimeout(overall);
      v.removeAttribute('src');
      try { v.load(); } catch { /* ignore */ }
      resolve(b);
    };
    const overall = setTimeout(() => finish(null), 25000);

    v.addEventListener('error', () => finish(null), { once: true });
    v.addEventListener('loadeddata', async () => {
      const d = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 2;
      const times = [Math.min(0.5, d * 0.1), Math.min(1, d * 0.3), d * 0.25, d * 0.5, d * 0.75]
        .map((t) => Math.max(0.05, Math.min(t, d - 0.05)))
        .filter((t, i, a) => a.indexOf(t) === i);
      const w = v.videoWidth, h = v.videoHeight;
      if (!w || !h) return finish(null);
      const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.round(w * scale);
      c.height = Math.round(h * scale);
      const ctx = c.getContext('2d');
      if (!ctx) return finish(null);
      for (const t of times) {
        if (finished) return;
        if (!(await seek(v, t))) continue;
        await waitFrame(v);
        ctx.drawImage(v, 0, 0, c.width, c.height);
        if (isDarkSource(c, c.width, c.height)) continue;
        c.toBlob((b) => finish(b), 'image/jpeg', 0.85);
        return;
      }
      finish(null);
    }, { once: true });
    v.src = src;
  });
}
