import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FolderOpen, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  galleryItemToFile,
  getCachedGallery,
  getCachedThumb,
  loadGallery,
  loadThumb,
  type GalleryItem,
} from '@/services/deviceGallery';
import './gallery-sheet.css';

interface Props {
  open: boolean;
  onClose: () => void;
  /** 'video' = sirf videos (Reels / Video mode) */
  only?: 'video' | 'image';
  onPick: (file: File, type: 'image' | 'video') => void;
  /** Phone ka apna picker (files / Google Photos) */
  onBrowseFiles: () => void;
  /** Story ke liye: poori screen par, sab cheezon ke upar (feed ke peeche na chhupe) */
  fullscreen?: boolean;
}

type Filter = 'all' | 'video' | 'image';

function formatDuration(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function Thumb({ item, onPick, busy }: { item: GalleryItem; onPick: (item: GalleryItem) => void; busy: boolean }) {
  const [src, setSrc] = useState<string | undefined>(() => getCachedThumb(item));
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (src) return;
    const el = ref.current;
    if (!el) return;
    let alive = true;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          loadThumb(item).then((data) => alive && setSrc(data)).catch(() => {});
        }
      },
      { rootMargin: '400px' },
    );
    io.observe(el);
    return () => {
      alive = false;
      io.disconnect();
    };
  }, [item, src]);

  return (
    <button ref={ref} type="button" className="gs-tile" onClick={() => onPick(item)} aria-label={item.fileName}>
      {src ? <img src={src} alt="" className="gs-img" draggable={false} /> : <span className="gs-skeleton" />}
      {item.type === 'video' && <span className="gs-dur">{formatDuration(item.durationMs)}</span>}
      {busy && (
        <span className="gs-busy">
          <Loader2 className="w-6 h-6 animate-spin" />
        </span>
      )}
    </button>
  );
}

export default function GallerySheet({ open, onClose, only, onPick, onBrowseFiles, fullscreen = false }: Props) {
  const [items, setItems] = useState<GalleryItem[] | null>(() => getCachedGallery());
  const [filter, setFilter] = useState<Filter>(only ?? 'all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);

  // Mount, then animate in on the next frame; animate out before unmounting
  useEffect(() => {
    if (open) {
      setMounted(true);
      const raf = requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
      return () => cancelAnimationFrame(raf);
    }
    setVisible(false);
    const t = setTimeout(() => setMounted(false), 260);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    setFilter(only ?? 'all');
  }, [only]);

  useEffect(() => {
    if (!open) return;
    setDenied(false);
    let alive = true;
    loadGallery(Boolean(getCachedGallery()))
      .then((list) => alive && setItems(list))
      .catch((err: { code?: string }) => {
        if (!alive) return;
        if (err?.code === 'PERMISSION_DENIED') setDenied(true);
        else toast.error('Gallery load nahi hui');
        if (!getCachedGallery()) setItems([]);
      });
    return () => {
      alive = false;
    };
  }, [open]);

  if (!mounted) return null;

  const list = (items ?? []).filter((it) => (filter === 'all' ? true : it.type === filter));

  const pick = async (item: GalleryItem) => {
    if (busyId) return;
    if (item.type === 'video' && item.size > 150 * 1024 * 1024) {
      toast.error('Video 150MB se chhota hona chahiye');
      return;
    }
    setBusyId(item.id);
    try {
      const file = await galleryItemToFile(item);
      onPick(file, item.type);
    } catch {
      toast.error('Ye file khul nahi payi, dusri chunein');
    } finally {
      setBusyId(null);
    }
  };

  const filters: Filter[] = only ? [only] : ['all', 'video', 'image'];

  const sheet = (
    <div className={`gs-root ${fullscreen ? 'gs-full' : ''} ${visible ? 'gs-open' : ''}`}>
      <button type="button" className="gs-backdrop" aria-label="Close gallery" onClick={onClose} />
      <section className="gs-sheet" role="dialog" aria-modal="true" aria-label="Gallery">
        <div className="gs-handle" />
        <header className="gs-header">
          <button type="button" className="gs-icon-btn" onClick={onClose} aria-label="Close">
            <X className="w-5 h-5" />
          </button>
          <h2 className="gs-title">Recents</h2>
          <button type="button" className="gs-icon-btn" onClick={onBrowseFiles} aria-label="Browse files">
            <FolderOpen className="w-5 h-5" />
          </button>
        </header>

        <div className="gs-filters">
          {filters.map((f) => (
            <button
              key={f}
              type="button"
              className={`gs-chip ${filter === f ? 'gs-chip-on' : ''}`}
              onClick={() => setFilter(f)}
            >
              {f === 'all' ? 'All' : f === 'video' ? 'Videos' : 'Photos'}
            </button>
          ))}
        </div>

        <div className="gs-grid-wrap">
          {denied ? (
            <div className="gs-empty">
              <p>Gallery dikhane ke liye Photos aur Videos ki permission chahiye.</p>
              <button type="button" className="gs-cta" onClick={onBrowseFiles}>
                Phone se file chunein
              </button>
            </div>
          ) : items === null ? (
            <div className="gs-grid">
              {Array.from({ length: 18 }).map((_, i) => (
                <span key={i} className="gs-tile">
                  <span className="gs-skeleton" />
                </span>
              ))}
            </div>
          ) : list.length === 0 ? (
            <div className="gs-empty">
              <p>Koi {filter === 'image' ? 'photo' : filter === 'video' ? 'video' : 'media'} nahi mili.</p>
              <button type="button" className="gs-cta" onClick={onBrowseFiles}>
                Files me dekhein
              </button>
            </div>
          ) : (
            <div className="gs-grid">
              {list.map((item) => (
                <Thumb key={item.id} item={item} onPick={pick} busy={busyId === item.id} />
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );

  if (fullscreen && typeof document !== 'undefined') return createPortal(sheet, document.body);
  return sheet;
}
