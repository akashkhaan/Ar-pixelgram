import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { Pause, Play, X } from 'lucide-react';
import {
  closeMiniPlayer,
  getMiniHost,
  getMiniOverlay,
  isMiniPlayerBlockedPath,
  moveMiniPlayer,
  setMiniHidden,
  useMiniPlayer,
} from '@/lib/miniPlayer';

/** Neeche floating chhota player — app me kahin bhi jao video bina ruke chalta rahe. */
const MiniVideoPlayer: React.FC = () => {
  const mini = useMiniPlayer();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [playing, setPlaying] = useState(true);
  const [progress, setProgress] = useState(0);
  const blocked = isMiniPlayerBlockedPath(pathname);
  // Haath se khinch kar box kahin bhi le jao; halka sa hile to tap hi maana jaye.
  const drag = useRef<{ id: number; x: number; y: number; l: number; t: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);
  const expanding = !!mini && pathname === `/videos/${mini.video.id}`;

  // Reels / posts / doosra video khulte hi band; wahi video bada khul raha ho to sirf chhupao.
  useEffect(() => {
    if (!mini) return;
    if (expanding) setMiniHidden(true);
    else if (blocked) closeMiniPlayer();
    else setMiniHidden(false);
  }, [mini, blocked, expanding]);

  // Fallback: bada player 8 sec me na chale to bhi chhupa hua mini band.
  useEffect(() => {
    if (!expanding) return;
    const t = window.setTimeout(() => closeMiniPlayer(), 8000);
    return () => window.clearTimeout(t);
  }, [expanding]);

  useEffect(() => {
    const el = mini?.el;
    if (!el) return;
    const sync = () => {
      setPlaying(!el.paused && !el.ended);
      if (el.duration > 0 && Number.isFinite(el.duration)) setProgress((el.currentTime / el.duration) * 100);
    };
    sync();
    const evs = ['play', 'pause', 'ended', 'timeupdate'];
    evs.forEach((ev) => el.addEventListener(ev, sync));
    return () => evs.forEach((ev) => el.removeEventListener(ev, sync));
  }, [mini]);

  if (!mini || blocked) return null;
  const { video, el } = mini;

  const expand = () => {
    navigate(`/videos/${video.id}`);
  };

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  };

  const close = (e: React.MouseEvent) => {
    e.stopPropagation();
    closeMiniPlayer();
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const h = getMiniHost();
    if (!h) return;
    const r = h.getBoundingClientRect();
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, l: r.left, t: r.top, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const h = getMiniHost();
    if (!d || !h || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      d.moved = true;
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      h.style.animation = 'none';
    }
    const w = h.offsetWidth;
    const hh = h.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.min(Math.max(d.l + dx, 6), Math.max(6, vw - w - 6));
    const top = Math.min(Math.max(d.t + dy, 6), Math.max(6, vh - hh - 6));
    moveMiniPlayer(left, top);
  };

  const onPointerEnd = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (d.moved) {
      justDragged.current = true;
      window.setTimeout(() => {
        justDragged.current = false;
      }, 50);
    }
  };

  // Khinchne ke baad wala click na video khole na pause/close kare.
  const onClickCapture = (e: React.MouseEvent) => {
    if (justDragged.current) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  return createPortal(
    <div
      className="pgv-mini-tap"
      onClick={expand}
      onClickCapture={onClickCapture}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      style={{ touchAction: 'none' }}
      role="button"
      aria-label="Video kholo"
    >
      <div className="pgv-mini-shade" />
      <button className="pgv-mini-btn l" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}>
        {playing ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white" />}
      </button>
      <button className="pgv-mini-btn r" onClick={close} aria-label="Band karo">
        <X className="w-4 h-4" />
      </button>
      <div className="pgv-mini-trk">
        <b style={{ width: `${progress}%` }} />
      </div>
    </div>,
    getMiniOverlay(),
  );
};

export default MiniVideoPlayer;
