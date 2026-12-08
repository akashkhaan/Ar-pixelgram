import { useEffect, useRef, useState, type RefObject } from 'react';
import { ArrowLeft, Ban, Bookmark, Check, Search, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EFFECTS, renderEffect, searchEffects, type CameraEffect, type EffectCategory } from '@/pages/reels/cameraEffects';
import './camera-effects.css';
import { loadPersonSegmenter } from '@/pages/reels/personSegmenter';
import sample1 from '@/assets/effect-samples/s1.webp';
import sample2 from '@/assets/effect-samples/s2.webp';
import sample3 from '@/assets/effect-samples/s3.webp';
import sample4 from '@/assets/effect-samples/s4.webp';
import mask1 from '@/assets/effect-samples/s1-mask.png';
import mask2 from '@/assets/effect-samples/s2-mask.png';
import mask3 from '@/assets/effect-samples/s3-mask.png';
import mask4 from '@/assets/effect-samples/s4-mask.png';
import GlassSearch from '@/components/common/GlassSearch';

// ---- Thumbnails: every circle shows the effect applied to a sample photo ----

const THUMB = 112;
const SAMPLE_URLS: [string, string][] = [[sample1, mask1], [sample2, mask2], [sample3, mask3], [sample4, mask4]];
// Pick the photo that shows each effect best (groups for "everyone" effects, etc.)
const SAMPLE_FOR: Record<string, number> = { 'portrait-blur': 1, 'blur-glow': 0, 'fair-glow': 2, 'fair-blur': 0, 'dslr-blur': 3, 'sunset': 3, 'snow': 0, 'love': 3, 'colourful-love': 0 };
const ANIMATED = new Set(['snow', 'hearts', 'glitter', 'glitch', 'signal', 'flicker', 'flash', 'loading', 'super8', 'zoomPulse', 'rec', 'prism', 'lightLeak', 'burnWarm', 'burnBlue', 'cloud', 'dust', 'scratches', 'grain', 'lab']);

type Sample = { img: HTMLImageElement; mask: HTMLImageElement; ready: Promise<void> };
let samples: Sample[] | null = null;
function getSamples() {
  if (samples || typeof Image === 'undefined') return samples;
  samples = SAMPLE_URLS.map(([src, maskSrc]) => {
    const img = new Image(); const mask = new Image();
    img.decoding = 'async'; mask.decoding = 'async';
    const load = (el: HTMLImageElement, url: string) => new Promise<void>((res) => { el.onload = () => res(); el.onerror = () => res(); el.src = url; });
    return { img, mask, ready: Promise.all([load(img, src), load(mask, maskSrc)]).then(() => undefined) };
  });
  return samples;
}
function sampleIndex(id: string) {
  if (id in SAMPLE_FOR) return SAMPLE_FOR[id];
  let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return Math.abs(h) % SAMPLE_URLS.length;
}

const thumbSubs = new Set<(time: number) => void>();
let thumbTimer: number | null = null;
let thumbUsers = 0;
function startThumbLoop() {
  thumbUsers++;
  if (thumbTimer !== null) return;
  thumbTimer = window.setInterval(() => { const t = performance.now(); thumbSubs.forEach((fn) => fn(t)); }, 180);
}
function stopThumbLoop() {
  thumbUsers = Math.max(0, thumbUsers - 1);
  if (thumbUsers === 0 && thumbTimer !== null) { window.clearInterval(thumbTimer); thumbTimer = null; }
}

export function EffectThumbnail({ effect }: { effect: CameraEffect; video?: RefObject<HTMLVideoElement | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const all = getSamples();
    if (!c || !all) return;
    c.width = THUMB; c.height = THUMB;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const sample = all[sampleIndex(effect.id)];
    let alive = true;
    let visible = true;
    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { rootMargin: '120px' })
      : null;
    io?.observe(c);
    const draw = (time: number) => {
      if (!alive || !visible || !sample.img.naturalWidth) return;
      renderEffect(ctx, sample.img, sample.img.naturalWidth, sample.img.naturalHeight, effect, time, false, sample.mask.naturalWidth ? sample.mask : null);
    };
    const animated = effect.fx.some((f) => ANIMATED.has(f));
    void sample.ready.then(() => {
      if (!alive) return;
      draw(1200);
      if (animated) { thumbSubs.add(draw); startThumbLoop(); }
    });
    return () => {
      alive = false; io?.disconnect();
      if (thumbSubs.delete(draw)) stopThumbLoop();
    };
  }, [effect]);
  return <canvas ref={ref} className="effect-thumb-canvas" aria-hidden="true" />;
}

interface Props {
  open: boolean;
  searchInitially: boolean;
  onClose: () => void;
  onSelect: (effect: CameraEffect) => void;
  selected: CameraEffect;
  video: RefObject<HTMLVideoElement | null>;
  saved: string[];
  onSave: (id: string) => void;
  mirror?: boolean;
}

export function EffectsBrowser({ open, searchInitially, onClose, onSelect, selected, video, saved, onSave }: Props) {
  const [search, setSearch] = useState(searchInitially);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<EffectCategory>('trending');
  const [onlySaved, setOnlySaved] = useState(false);
  useEffect(() => { if (open) { setSearch(searchInitially); setQuery(''); } }, [open, searchInitially]);
  useEffect(() => {
    if (!open) return;
    // Warm up people detection so blur / glow effects work right away
    const t = window.setTimeout(() => { void loadPersonSegmenter(); }, 400);
    return () => window.clearTimeout(t);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [open, onClose]);
  if (!open) return null;
  const results = searchEffects(query, search || onlySaved ? undefined : category, onlySaved ? saved : undefined);
  return <div className="effects-browser-backdrop">
    <Button className="effects-dismiss" variant="ghost" aria-label="Close effects" onClick={onClose} />
    <section className={`effects-browser ${search ? 'effects-browser-search' : ''}`} role="dialog" aria-modal="true" aria-label={search ? 'Search effects' : 'Browse effects'}>
      <div className="effects-handle" />
      {search ? <div className="effects-search-header">
        <Button variant="ghost" size="icon" aria-label="Back to effects" onClick={() => { setSearch(false); setQuery(''); }}><ArrowLeft /></Button>
        <GlassSearch autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search effects" aria-label="Search effects" />
        <Button variant="ghost" size="icon" aria-label="Close effects" onClick={onClose}><X /></Button>
      </div> : <div className="effects-tabs">
        <Button variant="ghost" size="icon" aria-label="Search effects" onClick={() => { setSearch(true); setOnlySaved(false); }}><Search /></Button>
        <Button variant="ghost" size="icon" aria-label="Saved effects" aria-pressed={onlySaved} onClick={() => setOnlySaved((v) => !v)}><Bookmark fill={onlySaved ? 'currentColor' : 'none'} /></Button>
        <Sparkles className="effects-small-icon" />
        {(['trending', 'appearance', 'aesthetic'] as const).map((tab) => <Button key={tab} variant="ghost" className="effects-tab" aria-pressed={!onlySaved && category === tab} onClick={() => { setOnlySaved(false); setCategory(tab); }}>{tab}</Button>)}
        <Button variant="ghost" size="icon" aria-label="Close effects" onClick={onClose}><X /></Button>
      </div>}
      <div className="effects-results">
        {results.length === 0 ? <p className="effects-empty">{onlySaved ? 'No saved effects' : 'No effects found'}</p> : <div className="effects-grid">
          {results.map((effect) => <div key={effect.id} className="effect-tile">
            <Button variant="ghost" className="effect-pick" aria-label={`Apply ${effect.name}`} aria-pressed={selected.id === effect.id} onClick={() => onSelect(effect)}>
              <span className="effect-circle">
                {effect.id === 'none'
                  ? <span className="effect-none"><Ban /></span>
                  : <EffectThumbnail effect={effect} video={video} />}
                {selected.id === effect.id && effect.id !== 'none' && <span className="effect-selected"><Check /></span>}
              </span>
              <span className="effect-name">{effect.name}</span>
            </Button>
            <Button variant="ghost" size="icon" className="effect-save" aria-label={`${saved.includes(effect.id) ? 'Unsave' : 'Save'} ${effect.name}`} onClick={() => onSave(effect.id)}><Bookmark fill={saved.includes(effect.id) ? 'currentColor' : 'none'} /></Button>
          </div>)}
        </div>}
      </div>
    </section>
  </div>;
}

export function EffectsCarousel({ selected, onSelect, onBrowse, onSave, saved, video }: Omit<Props, 'open' | 'searchInitially' | 'onClose'> & { onBrowse: () => void }) {
  return <div className="camera-effects-controls">
    <div className="effects-carousel" aria-label="Camera effects">
      {EFFECTS.map((effect) => <Button key={effect.id} variant="ghost" aria-label={`Apply ${effect.name}`} aria-pressed={selected.id === effect.id} className="effect-lens" onClick={(e) => { onSelect(effect); e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }); }}>{effect.id === 'none' ? <span className="effect-none"><Ban /></span> : <EffectThumbnail effect={effect} video={video} />}</Button>)}
      <Button variant="ghost" aria-label="Browse effects" className="effect-lens effect-browse" onClick={onBrowse}><Sparkles /></Button>
    </div>
    <div className="selected-effect-name">
      <Button variant="ghost" size="icon" aria-label={`${saved.includes(selected.id) ? 'Unsave' : 'Save'} selected effect`} onClick={() => onSave(selected.id)}><Bookmark fill={saved.includes(selected.id) ? 'currentColor' : 'none'} /></Button>
      <span>{selected.name}</span>
      <Button variant="ghost" size="icon" aria-label="Remove effect" onClick={() => { const normal = EFFECTS.find((e) => e.id === 'none'); if (normal) onSelect(normal); }}><X /></Button>
    </div>
  </div>;
}