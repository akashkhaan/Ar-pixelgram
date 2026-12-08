import { useEffect, useRef, useState, type RefObject } from 'react';
import { ArrowLeft, Ban, Bookmark, Check, Search, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EFFECTS, renderEffect, searchEffects, type CameraEffect, type EffectCategory } from '@/pages/reels/cameraEffects';
import './camera-effects.css';
import GlassSearch from '@/components/common/GlassSearch';

// ---- Live thumbnails: every circle shows the real effect on your camera ----
const THUMB = 112;
const thumbSource = typeof document !== 'undefined' ? document.createElement('canvas') : null;
let thumbSourceReady = false;
let thumbMirror = false;
const thumbSubs = new Set<(time: number) => void>();
let thumbTimer: number | null = null;

function drawSample(c: HTMLCanvasElement) {
  // Fallback picture when the camera frame is not available yet
  const x = c.getContext('2d');
  if (!x) return;
  const w = c.width, h = c.height;
  const sky = x.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#7db7ff'); sky.addColorStop(.6, '#ffd6a5'); sky.addColorStop(1, '#6b8f4e');
  x.fillStyle = sky; x.fillRect(0, 0, w, h);
  x.fillStyle = '#ffe08a'; x.beginPath(); x.arc(w * .78, h * .2, w * .12, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#2d2a32'; x.beginPath(); x.ellipse(w / 2, h * .98, w * .38, h * .3, 0, Math.PI, 0); x.fill();
  x.fillStyle = '#e0a47a'; x.beginPath(); x.arc(w / 2, h * .5, w * .2, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#1d1416'; x.beginPath(); x.arc(w / 2, h * .44, w * .21, Math.PI, 0); x.fill();
}

function captureThumbSource(video: HTMLVideoElement | null, mirror: boolean) {
  if (!thumbSource) return;
  thumbSource.width = 160; thumbSource.height = 200;
  const x = thumbSource.getContext('2d');
  if (!x) return;
  if (video && video.readyState >= 2 && video.videoWidth) {
    const vw = video.videoWidth, vh = video.videoHeight;
    const r = Math.max(160 / vw, 200 / vh);
    const sw = 160 / r, sh = 200 / r;
    x.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, 160, 200);
    thumbSourceReady = true;
    thumbMirror = mirror;
  } else if (!thumbSourceReady) {
    drawSample(thumbSource);
    thumbMirror = false;
  }
}

function startThumbLoop(video: RefObject<HTMLVideoElement | null>, mirror: boolean) {
  stopThumbLoop();
  thumbSourceReady = false;
  captureThumbSource(video.current, mirror);
  let n = 0;
  const tick = () => {
    if (n++ % 4 === 0) captureThumbSource(video.current, mirror);
    const time = performance.now();
    thumbSubs.forEach((fn) => fn(time));
  };
  tick();
  thumbTimer = window.setInterval(tick, 160);
}
function stopThumbLoop() {
  if (thumbTimer !== null) { window.clearInterval(thumbTimer); thumbTimer = null; }
}

export function EffectThumbnail({ effect }: { effect: CameraEffect; video?: RefObject<HTMLVideoElement | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !thumbSource) return;
    c.width = THUMB; c.height = THUMB;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    let visible = true;
    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { rootMargin: '120px' })
      : null;
    io?.observe(c);
    const draw = (time: number) => {
      if (!visible || !thumbSource.width) return;
      renderEffect(ctx, thumbSource, thumbSource.width, thumbSource.height, effect, time, thumbMirror);
    };
    draw(performance.now());
    thumbSubs.add(draw);
    return () => { thumbSubs.delete(draw); io?.disconnect(); };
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

export function EffectsBrowser({ open, searchInitially, onClose, onSelect, selected, video, saved, onSave, mirror = false }: Props) {
  const [search, setSearch] = useState(searchInitially);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<EffectCategory>('trending');
  const [onlySaved, setOnlySaved] = useState(false);
  useEffect(() => { if (open) { setSearch(searchInitially); setQuery(''); } }, [open, searchInitially]);
  useEffect(() => {
    if (!open) return;
    startThumbLoop(video, mirror);
    return stopThumbLoop;
  }, [open, video, mirror]);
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