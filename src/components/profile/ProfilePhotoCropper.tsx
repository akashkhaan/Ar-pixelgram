import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2 } from 'lucide-react';

interface Props {
  file: File;
  onCancel: () => void;
  onDone: (file: File, previewUrl: string) => void;
}

const OUT = 720; // exported square size

/**
 * Instagram jaisa "Move and Scale": photo chunne ke baad gol frame me
 * ek ungli se idhar-udhar, do ungli se zoom karke set karo, phir Done.
 */
const ProfilePhotoCropper: React.FC<Props> = ({ file, onCancel, onDone }) => {
  const [box, setBox] = useState(() => Math.min(320, (typeof window !== 'undefined' ? window.innerWidth : 360) - 40));
  const [src, setSrc] = useState('');
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const [touching, setTouching] = useState(false);
  const g = useRef<{ x: number; y: number; ox: number; oy: number; d0: number; z0: number; mode: 0 | 1 | 2 }>({
    x: 0, y: 0, ox: 0, oy: 0, d0: 0, z0: 1, mode: 0,
  });

  useEffect(() => {
    const fit = () => setBox(Math.min(320, window.innerWidth - 40));
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    const image = new Image();
    image.onload = () => setImg(image);
    image.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const baseScale = img ? Math.max(box / img.width, box / img.height) : 1;
  const scale = baseScale * zoom;

  const clampFor = useCallback(
    (next: { x: number; y: number }, z: number) => {
      if (!img) return next;
      const s = baseScale * z;
      const maxX = Math.max(0, (img.width * s - box) / 2);
      const maxY = Math.max(0, (img.height * s - box) / 2);
      return { x: Math.min(maxX, Math.max(-maxX, next.x)), y: Math.min(maxY, Math.max(-maxY, next.y)) };
    },
    [img, baseScale, box],
  );

  useEffect(() => {
    setOffset((o) => clampFor(o, zoom));
  }, [clampFor, zoom]);

  const dist = (t: React.TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

  const onTouchStart = (e: React.TouchEvent) => {
    setTouching(true);
    const s = g.current;
    if (e.touches.length >= 2) {
      s.mode = 2;
      s.d0 = dist(e.touches);
      s.z0 = zoom;
      s.ox = offset.x;
      s.oy = offset.y;
    } else {
      s.mode = 1;
      s.x = e.touches[0].clientX;
      s.y = e.touches[0].clientY;
      s.ox = offset.x;
      s.oy = offset.y;
    }
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const s = g.current;
    if (s.mode === 2 && e.touches.length >= 2) {
      const z = Math.min(5, Math.max(1, (s.z0 * dist(e.touches)) / (s.d0 || 1)));
      const k = z / s.z0;
      setZoom(z);
      setOffset(clampFor({ x: s.ox * k, y: s.oy * k }, z));
    } else if (s.mode === 1 && e.touches.length === 1) {
      setOffset(clampFor({ x: s.ox + e.touches[0].clientX - s.x, y: s.oy + e.touches[0].clientY - s.y }, zoom));
    }
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      // do se ek ungli bachi -> wahi se drag jaari
      const s = g.current;
      s.mode = 1;
      s.x = e.touches[0].clientX;
      s.y = e.touches[0].clientY;
      s.ox = offset.x;
      s.oy = offset.y;
      return;
    }
    g.current.mode = 0;
    setTouching(false);
  };

  // Desktop: mouse drag + wheel zoom
  const onMouseDown = (e: React.MouseEvent) => {
    const s = g.current;
    s.mode = 1;
    s.x = e.clientX;
    s.y = e.clientY;
    s.ox = offset.x;
    s.oy = offset.y;
    setTouching(true);
  };
  const onMouseMove = (e: React.MouseEvent) => {
    const s = g.current;
    if (s.mode !== 1) return;
    setOffset(clampFor({ x: s.ox + e.clientX - s.x, y: s.oy + e.clientY - s.y }, zoom));
  };
  const onMouseUp = () => {
    g.current.mode = 0;
    setTouching(false);
  };
  const onWheel = (e: React.WheelEvent) => {
    const z = Math.min(5, Math.max(1, zoom * (e.deltaY < 0 ? 1.08 : 0.93)));
    setOffset(clampFor({ x: offset.x * (z / zoom), y: offset.y * (z / zoom) }, z));
    setZoom(z);
  };

  const handleDone = async () => {
    if (!img || saving) return;
    setSaving(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = OUT;
      canvas.height = OUT;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas_unavailable');
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, OUT, OUT);
      const ratio = OUT / box;
      const dw = img.width * scale * ratio;
      const dh = img.height * scale * ratio;
      ctx.drawImage(img, OUT / 2 - dw / 2 + offset.x * ratio, OUT / 2 - dh / 2 + offset.y * ratio, dw, dh);
      const blob: Blob = await new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('crop_failed'))), 'image/jpeg', 0.9),
      );
      onDone(new File([blob], `avatar-${Date.now()}.jpg`, { type: 'image/jpeg' }), canvas.toDataURL('image/jpeg', 0.85));
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="ppc" role="dialog" aria-modal="true" aria-label="Profile photo set karo">
      <style>{PPC_CSS}</style>
      <header className="ppc-top">
        <button type="button" onClick={onCancel} className="ppc-txt">Cancel</button>
        <b>Move and Scale</b>
        <button type="button" onClick={handleDone} className="ppc-txt ppc-done" disabled={!img || saving}>
          {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Done'}
        </button>
      </header>
      <div
        className="ppc-stage"
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
        onWheel={onWheel}
      >
        {src && img ? (
          <img
            src={src}
            alt=""
            draggable={false}
            className="ppc-img"
            style={{
              width: img.width * scale,
              height: img.height * scale,
              transform: `translate(-50%, -50%) translate3d(${offset.x}px, ${offset.y}px, 0)`,
            }}
          />
        ) : (
          <Loader2 className="ppc-load w-7 h-7 animate-spin" />
        )}
        <div className="ppc-hole" style={{ width: box, height: box }}>
          <div className={`ppc-grid ${touching ? 'on' : ''}`}>
            <i style={{ left: '33.33%' }} /><i style={{ left: '66.66%' }} />
            <i className="h" style={{ top: '33.33%' }} /><i className="h" style={{ top: '66.66%' }} />
          </div>
        </div>
      </div>
      <p className="ppc-hint">Ungli se idhar-udhar karo · do ungli se zoom karo</p>
    </div>,
    document.body,
  );
};

const PPC_CSS = `
.ppc{position:fixed;inset:0;z-index:200;background:#000;color:#fff;display:flex;flex-direction:column;animation:ppcIn .22s ease-out both;color-scheme:dark}
@keyframes ppcIn{from{opacity:0;transform:scale(1.03)}to{opacity:1;transform:none}}
.ppc-top{display:flex;align-items:center;justify-content:space-between;padding:calc(env(safe-area-inset-top,0px) + 10px) 14px 10px;font-size:16px}
.ppc-top b{font-weight:700}
.ppc-txt{min-width:64px;height:40px;display:flex;align-items:center;font-size:16px;color:#fff;background:none}
.ppc-done{justify-content:flex-end;color:#4c9dff;font-weight:700}
.ppc-done:disabled{opacity:.5}
.ppc-stage{position:relative;flex:1;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;cursor:grab}
.ppc-img{position:absolute;left:50%;top:50%;max-width:none;pointer-events:none;will-change:transform}
.ppc-load{position:absolute;left:50%;top:50%;margin:-14px;color:#fff}
.ppc-hole{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);border-radius:50%;box-shadow:0 0 0 9999px rgba(0,0,0,.62);outline:1.5px solid rgba(255,255,255,.85);pointer-events:none;overflow:hidden}
.ppc-grid{position:absolute;inset:0;opacity:0;transition:opacity .2s}
.ppc-grid.on{opacity:1}
.ppc-grid i{position:absolute;top:0;bottom:0;width:1px;background:rgba(255,255,255,.45)}
.ppc-grid i.h{left:0;right:0;width:auto;height:1px;bottom:auto}
.ppc-hint{text-align:center;font-size:12.5px;color:rgba(255,255,255,.65);padding:12px 16px calc(env(safe-area-inset-bottom,0px) + 22px)}
`;

export default ProfilePhotoCropper;
