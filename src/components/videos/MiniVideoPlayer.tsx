import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Pause, Play, X } from 'lucide-react';
import { closeMiniPlayer, isMiniPlayerBlockedPath, useMiniPlayer } from '@/lib/miniPlayer';

/** Neeche floating chhota player — app me kahin bhi jao video chalta rahe. */
const MiniVideoPlayer: React.FC = () => {
  const mini = useMiniPlayer();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const ref = useRef<HTMLVideoElement | null>(null);
  const timeRef = useRef(0);
  const startedRef = useRef(0);
  const [playing, setPlaying] = useState(true);
  const [progress, setProgress] = useState(0);
  const blocked = isMiniPlayerBlockedPath(pathname);

  // Reels / posts / watch page par jaate hi mini player band.
  useEffect(() => {
    if (mini && blocked) closeMiniPlayer();
  }, [mini, blocked]);

  useEffect(() => {
    if (mini) {
      timeRef.current = mini.time;
      setPlaying(true);
    }
  }, [mini?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!mini || blocked) return null;
  const { video } = mini;

  const expand = () => {
    const t = ref.current?.currentTime ?? timeRef.current;
    navigate(`/videos/${video.id}`, { state: { startAt: t } });
    closeMiniPlayer();
  };

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = ref.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  };

  const close = (e: React.MouseEvent) => {
    e.stopPropagation();
    ref.current?.pause();
    closeMiniPlayer();
  };

  return (
    <div className="pgv-mini" onClick={expand} role="button" aria-label="Video kholo">
      <video
        key={mini.key}
        ref={ref}
        src={video.video_url}
        poster={video.thumbnail_url || undefined}
        autoPlay
        playsInline
        preload="auto"
        onLoadedMetadata={(e) => {
          if (startedRef.current === mini.key) return;
          startedRef.current = mini.key;
          const el = e.currentTarget;
          if (mini.time > 0 && Number.isFinite(el.duration) && mini.time < el.duration) el.currentTime = mini.time;
          void el.play().catch(() => {});
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          timeRef.current = el.currentTime;
          if (el.duration > 0) setProgress((el.currentTime / el.duration) * 100);
        }}
      />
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
    </div>
  );
};

export default MiniVideoPlayer;
