import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { Pause, Play, X } from 'lucide-react';
import { closeMiniPlayer, getMiniOverlay, isMiniPlayerBlockedPath, setMiniHidden, useMiniPlayer } from '@/lib/miniPlayer';

/** Neeche floating chhota player — app me kahin bhi jao video bina ruke chalta rahe. */
const MiniVideoPlayer: React.FC = () => {
  const mini = useMiniPlayer();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [playing, setPlaying] = useState(true);
  const [progress, setProgress] = useState(0);
  const blocked = isMiniPlayerBlockedPath(pathname);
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

  return createPortal(
    <div className="pgv-mini-tap" onClick={expand} role="button" aria-label="Video kholo">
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
