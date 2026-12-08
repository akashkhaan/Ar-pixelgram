export type EffectCategory = 'trending' | 'appearance' | 'aesthetic';

/** Visual layers drawn on top of the colour-graded camera frame. */
export type Fx =
  | 'vignette' | 'darkVignette' | 'flare' | 'lightLeak' | 'burnWarm' | 'burnBlue'
  | 'grain' | 'dust' | 'scratches' | 'glitch' | 'signal' | 'flicker' | 'flash'
  | 'prism' | 'snow' | 'hearts' | 'glitter' | 'cloud' | 'edgeBlur' | 'smooth'
  | 'bloom' | 'loading' | 'super8' | 'sunset' | 'twilight' | 'tealOrange'
  | 'scanlines' | 'letterbox' | 'rec' | 'dateStamp' | 'zoomPulse' | 'blackFade'
  | 'lab' | 'pinkGlow';

export interface CameraEffect {
  id: string;
  name: string;
  category: EffectCategory;
  filter: string;
  fx: Fx[];
  zoom: number;
  keywords: string;
}

function effect(id: string, name: string, category: EffectCategory, filter = 'none', fx: Fx[] = [], keywords = '', zoom = 1): CameraEffect {
  return { id, name, category, filter, fx, keywords, zoom };
}

// Looks inspired by the popular Instagram effects list; every one is drawn
// here in code, and the same renderer is used for thumbnails, live preview
// and the recorded video, so what you see in the list is what gets recorded.
export const EFFECTS: CameraEffect[] = [
  effect('none', 'No effect', 'trending'),
  // ---- Trending
  effect('photograph', 'photograph', 'trending', 'sepia(.28) contrast(1.06) saturate(.9) brightness(1.05)', ['grain', 'vignette', 'dateStamp'], 'photo film date vintage'),
  effect('4k-ultra', '4K Ultra', 'trending', 'contrast(1.2) saturate(1.25) brightness(1.05)', ['bloom'], '4k hd ultra clear'),
  effect('colourful-love', 'Colourful❤️', 'trending', 'saturate(1.9) contrast(1.1) brightness(1.04)', ['hearts'], 'colour color love hearts'),
  effect('iphone-14', 'iPhone 14', 'trending', 'contrast(1.1) saturate(1.18) brightness(1.06) sepia(.05)', [], 'iphone apple hd'),
  effect('love', 'LOVE❤️', 'trending', 'saturate(1.15) brightness(1.08)', ['pinkGlow', 'hearts'], 'love hearts pink'),
  effect('prism', 'Prism', 'trending', 'saturate(1.2) contrast(1.05)', ['prism'], 'prism rainbow'),
  effect('iphone-14-max', 'iPhone 14 max', 'trending', 'contrast(1.15) saturate(1.28) brightness(1.08)', ['bloom'], 'iphone apple max hd'),
  effect('loading', 'Loading...', 'trending', 'brightness(.8) saturate(.9)', ['loading'], 'loading spinner'),
  effect('black-gradient', 'تدرج اسود', 'trending', 'contrast(1.15) saturate(1.05)', ['blackFade'], 'black gradient dark'),
  effect('black', 'Black', 'trending', 'grayscale(1) contrast(1.35) brightness(.88)', ['darkVignette'], 'black white bw dark'),
  effect('glossy', 'Glossy', 'trending', 'brightness(1.12) saturate(1.2) contrast(1.05)', ['bloom'], 'glossy shine glow'),
  effect('a1-dark', 'A1 Dark', 'trending', 'brightness(.78) contrast(1.35) saturate(.8)', ['darkVignette', 'grain'], 'dark moody'),
  effect('glamy', 'glamy <3', 'trending', 'brightness(1.12) saturate(1.1) sepia(.08)', ['smooth', 'glitter'], 'glam sparkle beauty'),
  effect('snow', 'Snow ⋆˚❅', 'trending', 'brightness(1.06) saturate(.85) hue-rotate(-8deg)', ['snow'], 'snow winter'),
  effect('zohan', 'Zohan🇮🇳', 'trending', 'saturate(1.5) contrast(1.16)', ['vignette'], 'zohan vivid'),
  effect('light-leak', 'LIGHT LEAK', 'trending', 'sepia(.1) contrast(1.05)', ['lightLeak', 'grain'], 'light leak film'),
  effect('now', 'N.O.W', 'trending', 'contrast(1.25) saturate(.7) brightness(.95)', ['scanlines', 'grain'], 'now retro'),
  effect('ayushhh', 'Ayushhh🇮🇳', 'trending', 'saturate(.82) brightness(1.08) contrast(1.12)', ['vignette', 'flare'], 'ayush warm'),
  effect('aesblue', 'AESBLUE SWEET', 'trending', 'sepia(.12) hue-rotate(165deg) saturate(1.3)', [], 'blue aesthetic'),
  effect('blue-2', '💙blue 2.0', 'trending', 'sepia(.2) hue-rotate(175deg) saturate(1.55)', [], 'blue'),
  // ---- Appearance
  effect('natural-skin', 'natural skin', 'appearance', 'brightness(1.06) contrast(.97) saturate(1.04)', ['smooth'], 'natural skin beauty soft'),
  effect('smooth-skin', 'Smooth skin', 'appearance', 'brightness(1.1) contrast(.94) saturate(1.02)', ['smooth', 'bloom'], 'smooth skin beauty soft'),
  effect('colorful', 'Colorful', 'appearance', 'saturate(1.6) contrast(1.08) brightness(1.04)', [], 'colorful vivid'),
  effect('bright', 'Bright', 'appearance', 'brightness(1.3) contrast(1.04)', [], 'bright light'),
  effect('view-hd', 'View HD', 'appearance', 'contrast(1.24) saturate(1.12)', [], 'hd clear sharp'),
  effect('stitch', 'Stitch', 'appearance', 'sepia(.3) hue-rotate(165deg) saturate(1.6)', [], 'blue stitch'),
  effect('honey', 'Honey', 'appearance', 'sepia(.3) saturate(1.2) brightness(1.08)', ['flare'], 'honey warm golden'),
  // ---- Aesthetic
  effect('luts', 'luts', 'aesthetic', 'contrast(1.1) saturate(1.15)', ['tealOrange'], 'luts cinematic teal orange'),
  effect('film-burn-blue', 'Film burn blue', 'aesthetic', 'contrast(1.1) saturate(.9)', ['burnBlue', 'grain'], 'film burn blue'),
  effect('zoom', 'zoom', 'aesthetic', 'contrast(1.08)', ['zoomPulse'], 'zoom pulse', 1.15),
  effect('toxic-glitch', 'Toxic Glitch', 'aesthetic', 'contrast(1.25) saturate(1.5) hue-rotate(40deg)', ['glitch', 'signal'], 'toxic glitch green'),
  effect('super-8mm', 'Super 8mm', 'aesthetic', 'sepia(.35) contrast(1.15) saturate(.85)', ['super8', 'grain', 'flicker', 'scratches'], 'super 8mm film retro'),
  effect('cloud', 'CLOUD☁', 'aesthetic', 'brightness(1.1) saturate(.85)', ['cloud'], 'cloud sky dream'),
  effect('the-dark', 'The Dark', 'aesthetic', 'brightness(.6) contrast(1.4) saturate(.7)', ['darkVignette'], 'dark night'),
  effect('flicker-flashing', 'flicker flashing', 'aesthetic', 'contrast(1.12)', ['flicker', 'flash'], 'flicker flash strobe'),
  effect('feel-with-reel', 'Feel with Reel', 'aesthetic', 'sepia(.18) saturate(1.1) contrast(1.05)', ['letterbox', 'flare'], 'cinematic movie reel'),
  effect('film-burn-2', 'Film burn II', 'aesthetic', 'sepia(.15) contrast(1.1)', ['burnWarm', 'grain', 'flicker'], 'film burn orange'),
  effect('old-dust', 'OLD+DUST', 'aesthetic', 'sepia(.55) contrast(1.1) brightness(.95)', ['dust', 'scratches', 'grain', 'vignette'], 'old dust vintage'),
  effect('bad-signal', 'Bad Signal-B', 'aesthetic', 'contrast(1.15) saturate(1.2)', ['signal', 'scanlines'], 'bad signal tv glitch'),
  effect('science-lab', 'Science Lab', 'aesthetic', 'hue-rotate(80deg) saturate(1.3) contrast(1.2)', ['lab'], 'science lab green scan'),
  effect('sunset', 'Sunset', 'aesthetic', 'saturate(1.2) contrast(1.05)', ['sunset'], 'sunset orange pink'),
  effect('twilight', 'Twilight', 'aesthetic', 'brightness(.92) saturate(1.1)', ['twilight'], 'twilight purple blue'),
  effect('super-8mm-2', 'super 8mm 📽', 'aesthetic', 'sepia(.5) saturate(.7) contrast(1.1)', ['super8', 'grain', 'flicker', 'rec'], 'super 8mm camcorder'),
  effect('f1', 'F1', 'aesthetic', 'contrast(1.3) saturate(1.3)', ['letterbox', 'vignette'], 'f1 cinematic'),
  effect('aesthetic-blur', 'Aesthetic blur', 'aesthetic', 'saturate(.9) brightness(1.05)', ['edgeBlur'], 'aesthetic blur dreamy'),
  effect('aesthetic-brown', 'AESTHETIC BROWN', 'aesthetic', 'sepia(.45) saturate(1.1) contrast(1.05)', ['grain', 'vignette'], 'aesthetic brown warm'),
  effect('moments', 'moments', 'aesthetic', 'sepia(.22) brightness(1.07) contrast(.92)', ['rec', 'scanlines', 'flare'], 'moments camcorder vhs'),
  effect('antifish-indie', 'Antifish Indie', 'aesthetic', 'contrast(1.15) saturate(.8) sepia(.15)', ['edgeBlur', 'grain'], 'indie fisheye', 1.12),
];

export const NO_EFFECT = EFFECTS[0];

export function searchEffects(query: string, category?: EffectCategory, savedIds?: string[]): CameraEffect[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return EFFECTS.filter((e) => (!category || e.category === category) && (!savedIds || savedIds.includes(e.id)) &&
    terms.every((term) => `${e.name} ${e.keywords}`.toLocaleLowerCase().includes(term)));
}

// ---------- helpers ----------
const scratch = new Map<string, HTMLCanvasElement>();
function getScratch(key: string, w: number, h: number) {
  let c = scratch.get(key);
  if (!c) { c = document.createElement('canvas'); scratch.set(key, c); }
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return c;
}

let noiseTile: HTMLCanvasElement | null = null;
function getNoise() {
  if (noiseTile) return noiseTile;
  noiseTile = document.createElement('canvas');
  noiseTile.width = noiseTile.height = 128;
  const n = noiseTile.getContext('2d')!;
  const img = n.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  n.putImageData(img, 0, 0);
  return noiseTile;
}

const rand = (seed: number) => { const x = Math.sin(seed * 12.9898) * 43758.5453; return x - Math.floor(x); };

function heart(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + s);
  ctx.bezierCurveTo(x - s * 2, y, x - s, y - s * 1.6, x, y - s * .5);
  ctx.bezierCurveTo(x + s, y - s * 1.6, x + s * 2, y, x, y + s);
}

/** Blurred copy of the current frame (cheap: downscale + upscale). */
function blurredCopy(ctx: CanvasRenderingContext2D, factor = 10) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const sw = Math.max(2, Math.round(w / factor)), sh = Math.max(2, Math.round(h / factor));
  const small = getScratch('blur' + factor + '_' + w, sw, sh);
  const sc = small.getContext('2d')!;
  sc.imageSmoothingEnabled = true;
  sc.drawImage(ctx.canvas, 0, 0, sw, sh);
  return small;
}

/** One render path: thumbnails, preview, and capture use the same effect. */
export function renderEffect(ctx: CanvasRenderingContext2D, source: CanvasImageSource, sourceWidth: number, sourceHeight: number, effect: CameraEffect, time: number, mirror = false) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  if (!sourceWidth || !sourceHeight || !w || !h) return;
  const t = time / 1000;
  const has = (f: Fx) => effect.fx.includes(f);
  let zoom = effect.zoom;
  if (has('zoomPulse')) zoom *= 1 + .12 * (.5 + .5 * Math.sin(t * 2.2));
  const ratio = Math.max(w / sourceWidth, h / sourceHeight) * zoom;
  const sw = w / ratio, sh = h / ratio;
  let jx = 0, jy = 0;
  if (has('super8')) { jx = (rand(Math.floor(t * 12)) - .5) * w * .006; jy = (rand(Math.floor(t * 12) + 7) - .5) * h * .006; }

  // 1. colour graded frame
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.filter = effect.filter || 'none';
  if (mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(source, (sourceWidth - sw) / 2, (sourceHeight - sh) / 2, sw, sh, jx, jy, w, h);
  ctx.restore();

  ctx.save();
  ctx.filter = 'none';
  const unit = Math.min(w, h);

  // 2. frame-based layers (use the frame itself)
  if (has('smooth')) {
    const b = blurredCopy(ctx, 14);
    ctx.globalAlpha = .45; ctx.drawImage(b, 0, 0, w, h); ctx.globalAlpha = 1;
  }
  if (has('bloom')) {
    const b = blurredCopy(ctx, 12);
    ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = .35;
    ctx.drawImage(b, 0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }
  if (has('edgeBlur')) {
    const b = blurredCopy(ctx, 16);
    const layer = getScratch('edge_' + w, w, h);
    const lc = layer.getContext('2d')!;
    lc.globalCompositeOperation = 'source-over';
    lc.clearRect(0, 0, w, h);
    lc.drawImage(b, 0, 0, w, h);
    lc.globalCompositeOperation = 'destination-in';
    const g = lc.createRadialGradient(w / 2, h / 2, unit * .22, w / 2, h / 2, Math.max(w, h) * .62);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
    lc.fillStyle = g; lc.fillRect(0, 0, w, h);
    ctx.drawImage(layer, 0, 0);
  }
  if (has('prism')) {
    const copy = blurredCopy(ctx, 2);
    ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = .38;
    const off = w * .035;
    ctx.filter = 'hue-rotate(120deg) saturate(2)'; ctx.drawImage(copy, -off, 0, w, h);
    ctx.filter = 'hue-rotate(240deg) saturate(2)'; ctx.drawImage(copy, off, 0, w, h);
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = .55;
    const shift = (t * .15) % 1;
    const g = ctx.createLinearGradient(-w + shift * 2 * w, 0, shift * 2 * w + w, h);
    ['#ff004c', '#ff9900', '#ffee00', '#33ff66', '#00c3ff', '#7a33ff', '#ff004c'].forEach((c, i, a) => g.addColorStop(i / (a.length - 1), c));
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }
  if (has('signal') || has('glitch')) {
    const strong = has('glitch');
    const seed = Math.floor(t * (strong ? 10 : 6));
    const copy = blurredCopy(ctx, 1);
    const shift = w * (strong ? .02 : .012) * (1 + rand(seed));
    ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = .45;
    ctx.filter = 'sepia(1) saturate(6) hue-rotate(-50deg)'; ctx.drawImage(copy, shift, 0, w, h);
    ctx.filter = 'sepia(1) saturate(6) hue-rotate(140deg)'; ctx.drawImage(copy, -shift, 0, w, h);
    ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    const slices = strong ? 6 : 3;
    for (let i = 0; i < slices; i++) {
      if (rand(seed * 3 + i) < .45) continue;
      const y = rand(seed + i * 11) * h, sh2 = h * (.015 + rand(seed + i) * .06);
      const dx = (rand(seed * 7 + i) - .5) * w * (strong ? .16 : .08);
      ctx.drawImage(copy, 0, y, w, sh2, dx, y, w, sh2);
      if (strong) { ctx.fillStyle = `rgba(${i % 2 ? '0,255,170' : '255,0,120'},.18)`; ctx.fillRect(0, y, w, sh2); }
    }
  }

  // 3. light & colour overlays
  if (has('pinkGlow')) {
    const g = ctx.createRadialGradient(w / 2, h / 2, unit * .2, w / 2, h / 2, Math.max(w, h) * .7);
    g.addColorStop(0, 'rgba(255,120,180,0)'); g.addColorStop(1, 'rgba(255,60,140,.45)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }
  if (has('tealOrange')) {
    ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = .7;
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#0f8b8d'); g.addColorStop(1, '#ff8a3d');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }
  if (has('sunset')) {
    ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = .85;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#ff7a18'); g.addColorStop(.5, '#ff3d77'); g.addColorStop(1, '#6a2cff');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    const r = ctx.createRadialGradient(w * .8, h * .12, 0, w * .8, h * .12, w * .8);
    r.addColorStop(0, 'rgba(255,190,90,.5)'); r.addColorStop(1, 'rgba(255,190,90,0)');
    ctx.fillStyle = r; ctx.fillRect(0, 0, w, h);
  }
  if (has('twilight')) {
    ctx.globalCompositeOperation = 'soft-light'; ctx.globalAlpha = .9;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#3a1c71'); g.addColorStop(.6, '#5b5bd6'); g.addColorStop(1, '#d76d77');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = .18; ctx.fillStyle = '#1b1464'; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1;
  }
  if (has('flare')) {
    const x = w * (.18 + .1 * Math.sin(t * .8));
    const g = ctx.createRadialGradient(x, h * .2, 0, x, h * .2, w * .9);
    g.addColorStop(0, 'rgba(255,225,160,.45)'); g.addColorStop(1, 'rgba(255,225,160,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }
  if (has('lightLeak')) {
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 2; i++) {
      const x = i ? w * (1 - .1 * Math.sin(t * .7)) : w * .1 * Math.sin(t * .9 + 1);
      const y = h * (.25 + .5 * (.5 + .5 * Math.sin(t * .5 + i * 2)));
      const g = ctx.createRadialGradient(x, y, 0, x, y, w * .75);
      g.addColorStop(0, i ? 'rgba(255,60,30,.7)' : 'rgba(255,170,40,.65)');
      g.addColorStop(1, 'rgba(255,100,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  if (has('burnWarm') || has('burnBlue')) {
    const blue = has('burnBlue');
    ctx.globalCompositeOperation = 'screen';
    const pulse = .55 + .45 * Math.sin(t * 1.7) * Math.sin(t * .9 + 1);
    const side = Math.floor(t / 3) % 2;
    const x = side ? w * 1.05 : -w * .05;
    const g = ctx.createRadialGradient(x, h * (.3 + .4 * rand(Math.floor(t / 3))), 0, x, h * .5, w * (.6 + .4 * pulse));
    g.addColorStop(0, blue ? 'rgba(120,200,255,.95)' : 'rgba(255,240,180,.95)');
    g.addColorStop(.35, blue ? 'rgba(30,90,255,.7)' : 'rgba(255,90,20,.75)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = Math.max(.25, pulse);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  if (has('cloud')) {
    for (let i = 0; i < 5; i++) {
      const x = ((t * 18 + i * w / 2.5) % (w * 1.8)) - w * .4;
      const y = h * (.12 + i * .18);
      const g = ctx.createRadialGradient(x, y, 0, x, y, w * .55);
      g.addColorStop(0, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
  }
  if (has('blackFade')) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(.3, 'rgba(0,0,0,0)');
    g.addColorStop(.55, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.95)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }
  if (has('vignette') || has('darkVignette')) {
    const dark = has('darkVignette');
    const g = ctx.createRadialGradient(w / 2, h / 2, unit * (dark ? .15 : .3), w / 2, h / 2, Math.max(w, h) * .68);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${dark ? .9 : .6})`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  }
  if (has('flicker')) {
    const f = rand(Math.floor(t * 14));
    ctx.fillStyle = f > .5 ? `rgba(255,240,220,${(f - .5) * .18})` : `rgba(0,0,0,${(.5 - f) * .22})`;
    ctx.fillRect(0, 0, w, h);
  }
  if (has('flash')) {
    const beat = (t * 2.2) % 1;
    if (beat < .12) { ctx.fillStyle = `rgba(255,255,255,${.75 * (1 - beat / .12)})`; ctx.fillRect(0, 0, w, h); }
  }

  // 4. texture
  if (has('grain') || has('dust')) {
    const noise = getNoise();
    const pattern = ctx.createPattern(noise, 'repeat');
    if (pattern) {
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = has('dust') ? .3 : .22;
      ctx.translate(-rand(Math.floor(t * 24)) * 128, -rand(Math.floor(t * 24) + 3) * 128);
      ctx.fillStyle = pattern; ctx.fillRect(0, 0, w + 128, h + 128);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    }
  }
  if (has('dust')) {
    const seed = Math.floor(t * 12);
    ctx.fillStyle = 'rgba(20,15,10,.75)';
    for (let i = 0; i < 18; i++) {
      const x = rand(seed * 31 + i) * w, y = rand(seed * 17 + i * 3) * h;
      ctx.beginPath(); ctx.arc(x, y, unit * (.002 + rand(seed + i) * .006), 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,250,235,.6)';
    for (let i = 0; i < 8; i++) {
      const x = rand(seed * 13 + i * 5) * w, y = rand(seed * 29 + i) * h;
      ctx.fillRect(x, y, unit * .004, unit * .004);
    }
  }
  if (has('scratches')) {
    const seed = Math.floor(t * 8);
    ctx.strokeStyle = 'rgba(255,255,240,.35)'; ctx.lineWidth = Math.max(1, w / 400);
    for (let i = 0; i < 3; i++) {
      if (rand(seed + i * 9) < .4) continue;
      const x = rand(seed * 5 + i) * w;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + (rand(seed + i) - .5) * w * .03, h); ctx.stroke();
    }
  }
  if (has('scanlines')) {
    ctx.fillStyle = 'rgba(0,0,0,.14)';
    const step = Math.max(3, Math.round(h / 260));
    for (let y = 0; y < h; y += step) ctx.fillRect(0, y, w, Math.max(1, step / 3));
  }

  // 5. particles
  if (has('snow')) {
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    for (let i = 0; i < 70; i++) {
      const speed = .05 + rand(i) * .08;
      const x = (rand(i * 7) * w + Math.sin(t + i) * w * .03 + w) % w;
      const y = ((rand(i * 3) + t * speed) % 1) * h;
      ctx.globalAlpha = .5 + rand(i * 5) * .5;
      ctx.beginPath(); ctx.arc(x, y, unit * (.004 + rand(i * 11) * .008), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (has('hearts')) {
    for (let i = 0; i < 18; i++) {
      const x = rand(i * 7) * w + Math.sin(t * 1.3 + i) * w * .03;
      const y = (1 - ((rand(i * 3) + t * (.05 + rand(i) * .05)) % 1)) * h;
      ctx.fillStyle = i % 3 ? 'rgba(255,70,120,.75)' : 'rgba(255,170,200,.8)';
      heart(ctx, x, y, unit * (.018 + rand(i * 9) * .02)); ctx.fill();
    }
  }
  if (has('glitter')) {
    for (let i = 0; i < 30; i++) {
      const x = rand(i * 13) * w, y = rand(i * 17) * h;
      const s = unit * (.008 + rand(i) * .012) * (.3 + .7 * Math.abs(Math.sin(t * 2.5 + i)));
      ctx.fillStyle = 'rgba(255,248,220,.95)';
      ctx.beginPath(); ctx.moveTo(x - s, y); ctx.lineTo(x, y - s * 2); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s * 2); ctx.closePath(); ctx.fill();
    }
  }

  // 6. frames & HUD
  if (has('lab')) {
    ctx.strokeStyle = 'rgba(80,255,160,.22)'; ctx.lineWidth = Math.max(1, w / 500);
    const gs = unit / 8;
    for (let x = 0; x < w; x += gs) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y < h; y += gs) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    const sy = ((t * .35) % 1) * h;
    const g = ctx.createLinearGradient(0, sy - h * .08, 0, sy);
    g.addColorStop(0, 'rgba(80,255,160,0)'); g.addColorStop(1, 'rgba(80,255,160,.5)');
    ctx.fillStyle = g; ctx.fillRect(0, sy - h * .08, w, h * .08);
  }
  if (has('letterbox')) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h * .11); ctx.fillRect(0, h * .89, w, h * .11);
  }
  if (has('super8')) {
    ctx.fillStyle = '#000';
    const m = unit * .05, r = unit * .08;
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.moveTo(m + r, m);
    ctx.arcTo(w - m, m, w - m, h - m, r); ctx.arcTo(w - m, h - m, m, h - m, r);
    ctx.arcTo(m, h - m, m, m, r); ctx.arcTo(m, m, w - m, m, r); ctx.closePath();
    ctx.fill('evenodd');
  }
  if (has('rec')) {
    const fs = unit * .045;
    ctx.font = `bold ${fs}px monospace`; ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.fillText('REC', w * .1, h * .08);
    if (Math.floor(t * 2) % 2 === 0) { ctx.fillStyle = '#ff2d2d'; ctx.beginPath(); ctx.arc(w * .1 + fs * 2.6, h * .08 + fs * .5, fs * .35, 0, Math.PI * 2); ctx.fill(); }
    const secs = Math.floor(t) % 3600;
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    ctx.fillText(`00:${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`, w * .1, h * .9);
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = Math.max(1.5, unit / 250);
    const c = unit * .07, px = w * .06, py = h * .05;
    [[px, py, 1, 1], [w - px, py, -1, 1], [px, h - py, 1, -1], [w - px, h - py, -1, -1]].forEach(([x, y, sx, sy]) => {
      ctx.beginPath(); ctx.moveTo(x, y + sy * c); ctx.lineTo(x, y); ctx.lineTo(x + sx * c, y); ctx.stroke();
    });
  }
  if (has('dateStamp')) {
    const d = new Date();
    const txt = `'${String(d.getFullYear()).slice(2)} ${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getDate()).padStart(2, '0')}`;
    const fs = unit * .055;
    ctx.font = `bold ${fs}px monospace`; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
    ctx.shadowColor = 'rgba(255,120,0,.9)'; ctx.shadowBlur = fs * .5;
    ctx.fillStyle = '#ffab3d';
    ctx.fillText(txt, w * .92, h * .94);
    ctx.shadowBlur = 0; ctx.textAlign = 'left';
  }
  if (has('loading')) {
    const r = unit * .09;
    ctx.lineWidth = r * .22; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,.25)';
    ctx.beginPath(); ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#fff';
    const a = t * 5;
    ctx.beginPath(); ctx.arc(w / 2, h / 2, r, a, a + Math.PI * .7); ctx.stroke();
    const fs = unit * .045;
    ctx.font = `600 ${fs}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    ctx.fillStyle = '#fff';
    ctx.fillText('Loading' + '.'.repeat(1 + (Math.floor(t * 2) % 3)), w / 2, h / 2 + r * 1.6);
    ctx.textAlign = 'left';
    ctx.lineCap = 'butt';
  }
  ctx.restore();
}

export function recordingFileExtension(mimeType: string): 'webm' | 'mp4' {
  return mimeType.toLowerCase().startsWith('video/mp4') ? 'mp4' : 'webm';
}

export function createEffectRecordingStream(canvas: HTMLCanvasElement, camera: MediaStream): MediaStream {
  if (typeof canvas.captureStream !== 'function') throw new Error('Effects recording is not supported by this browser.');
  const capture = canvas.captureStream(30);
  camera.getAudioTracks().forEach((track) => capture.addTrack(track));
  return capture;
}
