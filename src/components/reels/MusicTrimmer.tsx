import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Music2, Volume2, VolumeX, Loader2, RefreshCw } from 'lucide-react';
import { formatMusicDuration, type MusicTrack } from '@/services/music';
import { playableDurationSeconds } from '@/services/musicAvailability';

interface Props {
  track: MusicTrack;
  videoUrl: string;
  mediaType?: 'image' | 'video';
  /** Previously chosen start point (ms) */
  initialStartMs?: number;
  /** Previously chosen clip length (ms) */
  initialClipMs?: number;
  initialMuteOriginal?: boolean;
  onBack: () => void;
  /** Tap on the song photo: choose a different song */
  onChangeSong?: () => void;
  onDone: (opts: { startMs: number; clipMs: number; muteOriginal: boolean }) => void;
}

const BAR_COUNT = 90;
function generateWaveformBars(seed: string): number[] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 100000;
  return Array.from({ length: BAR_COUNT }, (_, i) => {
    h = (h * 1103515245 + 12345 + i * 13) % 2147483648;
    return 22 + ((h >>> 8) % 78);
  });
}

const LENGTH_OPTIONS = [5, 10, 15, 30, 60];

const finite = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

const MusicTrimmer: React.FC<Props> = ({
  track,
  videoUrl,
  mediaType = 'video',
  initialStartMs = 0,
  initialClipMs,
  initialMuteOriginal = true,
  onBack,
  onChangeSong,
  onDone,
}) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; start: number; moved: boolean } | null>(null);

  const [audioDuration, setAudioDuration] = useState(() => playableDurationSeconds(track));
  const [videoDuration, setVideoDuration] = useState(0);
  const [start, setStart] = useState(initialStartMs / 1000);
  const [clipLen, setClipLen] = useState<number>(initialClipMs ? initialClipMs / 1000 : 0);
  const [muteOriginal, setMuteOriginal] = useState(initialMuteOriginal);
  const [ready, setReady] = useState(Boolean(track.durationMs));
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState(0);

  const bars = useMemo(() => generateWaveformBars(track.id), [track.id]);

  // Default clip length = video length (or 15s for photos), user can change it.
  useEffect(() => {
    if (clipLen) return;
    if (mediaType === 'image') { setClipLen(15); return; }
    if (videoDuration) setClipLen(Math.max(5, Math.round(videoDuration)));
  }, [clipLen, mediaType, videoDuration]);

  const len = Math.min(audioDuration || 15, clipLen || 15);
  const maxStart = Math.max(0, audioDuration - len);

  useEffect(() => {
    if (start > maxStart) setStart(maxStart);
  }, [maxStart, start]);

  const restart = useCallback((from: number) => {
    const a = audioRef.current;
    const v = videoRef.current;
    if (a) {
      try { a.currentTime = from; } catch { /* ignore */ }
      a.play().catch(() => {});
    }
    if (v) {
      try { v.currentTime = 0; } catch { /* ignore */ }
      v.play().catch(() => {});
    }
  }, []);

  // Restart the snippet whenever the window changes (not while dragging)
  useEffect(() => {
    if (!ready || dragging) return;
    restart(start);
  }, [start, len, ready, dragging, restart]);

  // Loop inside the selected window + progress line
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const a = audioRef.current;
      if (a && !dragging) {
        const t = a.currentTime - start;
        if (t >= len || t < -0.5) restart(start);
        setProgress(Math.min(1, Math.max(0, t / len)));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [start, len, dragging, restart]);

  useEffect(() => () => { audioRef.current?.pause(); }, []);

  // Drag the highlighted box left/right (relative drag like Instagram)
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, start, moved: false };
    setDragging(true);
    audioRef.current?.pause();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    const w = stripRef.current?.clientWidth || 1;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 3) d.moved = true;
    const next = Math.min(maxStart, Math.max(0, d.start + (dx / w) * audioDuration));
    setStart(Math.round(next * 10) / 10);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d && !d.moved && stripRef.current) {
      // Tap: jump the box to the tapped spot
      const rect = stripRef.current.getBoundingClientRect();
      const t = ((e.clientX - rect.left) / rect.width) * audioDuration - len / 2;
      setStart(Math.round(Math.min(maxStart, Math.max(0, t)) * 10) / 10);
    }
    setDragging(false);
  };

  const handleConfirm = () => {
    audioRef.current?.pause();
    onDone({ startMs: Math.round(start * 1000), clipMs: Math.round(len * 1000), muteOriginal });
  };

  const selStartPct = audioDuration ? (start / audioDuration) * 100 : 0;
  const selWidthPct = audioDuration ? (len / audioDuration) * 100 : 50;
  const lengthOptions = LENGTH_OPTIONS.filter((s) => s <= Math.ceil(audioDuration));
  const videoLen = mediaType === 'video' && videoDuration ? Math.max(5, Math.round(videoDuration)) : 0;

  return (
    <div className="music-trimmer fixed inset-0 z-[80] bg-black text-white flex flex-col font-sans select-none">
      {/* Top bar */}
      <div
        className="flex items-center justify-between px-3 pb-2 z-20"
        style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 12px)' }}
      >
        <button
          type="button"
          onClick={onBack}
          className="w-10 h-10 rounded-full bg-white/10 active:scale-90 flex items-center justify-center transition-transform"
          aria-label="Back"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <p className="text-sm font-bold">Music adjust karein</p>
        <button
          type="button"
          onClick={handleConfirm}
          className="h-10 px-4 rounded-full bg-primary text-white active:scale-95 flex items-center gap-1 font-bold text-sm shadow-lg transition-transform"
        >
          <Check className="w-4 h-4 stroke-[3]" /> Done
        </button>
      </div>

      {/* Media preview */}
      <div className="flex-1 relative overflow-hidden flex items-center justify-center px-6 py-2">
        <div className="relative h-full max-h-full aspect-[9/16] rounded-2xl overflow-hidden bg-zinc-900">
          {mediaType === 'image' ? (
            <img src={videoUrl} alt="Preview" className="absolute inset-0 w-full h-full object-cover" />
          ) : (
            <video
              ref={videoRef}
              src={videoUrl}
              className="absolute inset-0 w-full h-full object-cover"
              playsInline
              loop
              muted={muteOriginal}
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                const d = finite(el.duration);
                if (d) { setVideoDuration(d); return; }
                // Recorded webm reports Infinity: seek far to get the real length
                const fix = () => {
                  const real = finite(el.duration);
                  if (real) {
                    el.removeEventListener('durationchange', fix);
                    setVideoDuration(real);
                    el.currentTime = 0;
                  }
                };
                el.addEventListener('durationchange', fix);
                el.currentTime = 1e7;
              }}
            />
          )}
          {!ready && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-sm">
              <Loader2 className="w-8 h-8 animate-spin text-white" />
            </div>
          )}
        </div>
        <audio
          ref={audioRef}
          src={track.previewUrl}
          preload="auto"
          playsInline
          onLoadedMetadata={(e) => {
            const d = finite(e.currentTarget.duration);
            if (d) setAudioDuration(d);
            setReady(true);
          }}
          onCanPlay={() => setReady(true)}
        />
      </div>

      {/* Bottom sheet */}
      <div className="music-trimmer-sheet px-4 pt-4 pb-6 space-y-4 bg-zinc-950 rounded-t-3xl border-t border-white/10 z-20">
        {/* Song row: tap the photo to choose a different song */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onChangeSong}
            className="relative w-14 h-14 rounded-xl overflow-hidden shrink-0 border border-white/15 active:scale-90 transition-transform"
            aria-label="Dusra gaana chunein"
          >
            {track.artwork ? (
              <img src={track.artwork} alt={track.title} className="w-full h-full object-cover" />
            ) : (
              <span className="w-full h-full flex items-center justify-center bg-white/10">
                <Music2 className="w-6 h-6" />
              </span>
            )}
            <span className="absolute inset-x-0 bottom-0 flex items-center justify-center bg-black/55 py-0.5">
              <RefreshCw className="w-3 h-3" />
            </span>
          </button>
          <button type="button" onClick={onChangeSong} className="min-w-0 flex-1 text-left">
            <p className="text-sm font-bold truncate">{track.title}</p>
            <p className="text-xs text-white/60 truncate">{track.artist}</p>
          </button>
          {mediaType === 'video' && (
            <button
              type="button"
              onClick={() => setMuteOriginal((p) => !p)}
              className={`w-10 h-10 rounded-full flex items-center justify-center active:scale-90 transition-transform ${muteOriginal ? 'bg-white/10 text-white/70' : 'bg-primary/25 text-primary'}`}
              aria-label={muteOriginal ? 'Original awaaz chalu karein' : 'Original awaaz band karein'}
            >
              {muteOriginal ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
          )}
        </div>

        {/* Time labels */}
        <div className="flex items-center justify-between text-xs font-semibold px-0.5">
          <span className="text-white">{formatMusicDuration(start * 1000)} - {formatMusicDuration((start + len) * 1000)}</span>
          <span className="text-white/50">{formatMusicDuration(audioDuration * 1000)}</span>
        </div>

        {/* Waveform with draggable window */}
        <div
          ref={stripRef}
          className="relative h-16 rounded-2xl bg-white/[0.06] touch-none cursor-grab active:cursor-grabbing"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div className="absolute inset-0 flex items-center gap-[2px] px-1">
            {bars.map((h, i) => {
              const pos = (i + 0.5) / BAR_COUNT;
              const inside = pos * 100 >= selStartPct && pos * 100 <= selStartPct + selWidthPct;
              return (
                <span
                  key={i}
                  className={`flex-1 rounded-full transition-colors duration-100 ${inside ? 'bg-white' : 'bg-white/25'}`}
                  style={{ height: `${h}%` }}
                />
              );
            })}
          </div>
          <div
            className={`absolute top-0 bottom-0 rounded-xl border-[3px] border-white bg-white/10 pointer-events-none ${dragging ? '' : 'transition-[left,width] duration-200 ease-out'}`}
            style={{ left: `${selStartPct}%`, width: `${selWidthPct}%`, minWidth: 18 }}
          >
            {!dragging && (
              <span
                className="absolute top-1 bottom-1 w-[2px] rounded-full bg-primary"
                style={{ left: `${progress * 100}%` }}
              />
            )}
          </div>
        </div>
        <p className="text-[11px] text-white/50 text-center -mt-1">Box ko left-right khiskao, gaana wahin se bajega</p>

        {/* Clip length */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          <span className="text-xs text-white/60 shrink-0 mr-1">Kitne second:</span>
          {videoLen > 0 && !lengthOptions.includes(videoLen) && videoLen <= Math.ceil(audioDuration) && (
            <button
              type="button"
              onClick={() => setClipLen(videoLen)}
              className={`shrink-0 h-8 px-3 rounded-full text-xs font-bold transition-all active:scale-90 ${Math.round(len) === videoLen ? 'bg-white text-black' : 'bg-white/10 text-white'}`}
            >
              {videoLen}s
            </button>
          )}
          {lengthOptions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setClipLen(s)}
              className={`shrink-0 h-8 px-3 rounded-full text-xs font-bold transition-all active:scale-90 ${Math.round(len) === s ? 'bg-white text-black' : 'bg-white/10 text-white'}`}
            >
              {s}s
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default MusicTrimmer;
