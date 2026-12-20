import useGoBack from '@/hooks/use-go-back';
import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import InstagramShareSheet from '@/components/common/InstagramShareSheet';
import { getReelsByMusic, getReelById, type Reel } from '@/services/api';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ArrowLeft, Loader2, Music2, Play, Pause, Bookmark, Eye, BadgeCheck, Send, TrendingUp, MoreHorizontal, Link as LinkIcon } from 'lucide-react';
import { getSavedSongs, saveSong, unsaveSong } from '@/services/savedSongs';
import type { MusicTrack } from '@/services/music';
import { useAudioPlayer } from '@/hooks/useAudioPlayer';
import { toast } from 'sonner';
import { firstFrameSrc } from '@/lib/mediaUrl';

/** Instagram jaisa "song page" — gaane ka cover, kitne reels bane, original owner. */
const SongPage: React.FC = () => {
  const { trackId } = useParams<{ trackId: string }>();
  const navigate = useNavigate();
  const goBack = useGoBack("/home");
  const [reels, setReels] = useState<Reel[]>([]);
  const [loading, setLoading] = useState(true);
  const { currentTrack: activeTrack, isPlaying, playTrack, pause, resume } = useAudioPlayer();
  const [saved, setSaved] = useState(false);
  const audioRef = React.useRef<HTMLAudioElement>(null);

  const [sourceReel, setSourceReel] = useState<Reel | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [mediaDurationMs, setMediaDurationMs] = useState<number | null>(null);

  // "original__<reelId>" => reel ka apna original audio (Instagram jaisa)
  const isOriginal = !!trackId?.startsWith('original__');
  const sourceReelId = isOriginal ? trackId!.slice('original__'.length) : null;

  useEffect(() => {
    if (!trackId) return;
    setLoading(true);
    Promise.all([
      getReelsByMusic(trackId).catch(() => [] as Reel[]),
      sourceReelId ? getReelById(sourceReelId).catch(() => null) : Promise.resolve(null),
    ])
      .then(([list, src]) => {
        setSourceReel(src);
        // source reel ko sabse pehle rakho, duplicate hata do
        const merged = src ? [src, ...list.filter(r => r.id !== src.id)] : list;
        setReels(merged);
      })
      .finally(() => setLoading(false));
  }, [trackId, sourceReelId]);

  const first = reels[0];
  const ownerReel = sourceReel || first;
  const title = isOriginal ? 'Original audio' : (first?.music_title || 'Original audio');
  const artist = isOriginal
    ? `@${ownerReel?.profile?.username || 'user'}`
    : (first?.music_artist || 'Pixelgram');
  const owner = ownerReel?.profile;
  // Original audio ka cover uploader ka live profile photo rahega.
  const artwork = isOriginal
    ? (owner?.avatar_url || ownerReel?.thumbnail_url || undefined)
    : (first?.music_artwork_url || undefined);
  const preview = isOriginal ? (ownerReel?.video_url || undefined) : (first?.music_preview_url || undefined);

  // Instagram jaisa audio length (0:12) — original audio ke liye video ki length padho
  useEffect(() => {
    setMediaDurationMs(null);
    if (!preview) return;
    const el = document.createElement(isOriginal ? 'video' : 'audio');
    el.preload = 'metadata';
    (el as HTMLMediaElement).muted = true;
    const onMeta = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) setMediaDurationMs(el.duration * 1000);
    };
    el.addEventListener('loadedmetadata', onMeta);
    el.src = preview;
    return () => {
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeAttribute('src');
      el.load();
    };
  }, [preview, isOriginal]);
  const durationMs = (!isOriginal && first?.music_duration_ms) || mediaDurationMs;

  const asTrack = (): MusicTrack | null => {
    if (!trackId || !preview) return null;
    const dur = first?.music_duration_ms || (isOriginal ? 30000 : 180000);
    return {
      id: trackId,
      title,
      artist,
      artwork: artwork || '',
      previewUrl: preview,
      durationMs: dur,
      isFullSong: !isOriginal,
    };
  };

  // Saved songs list se pata karo ki ye gana pehle se save hai ya nahi
  useEffect(() => {
    if (!trackId) return;
    getSavedSongs().then(list => setSaved(list.some(t => t.id === trackId))).catch(() => {});
  }, [trackId]);

  const toggleSave = async () => {
    const track = asTrack();
    if (!track) return;
    if (saved) {
      setSaved(false);
      await unsaveSong(track.id).catch(() => {});
      toast.success('Song saved list se hata diya');
    } else {
      setSaved(true);
      await saveSong(track).catch(() => {});
      toast.success('Song save ho gaya 🎵');
    }
  };

  const useAudio = () => {
    const track = asTrack();
    if (!track) { toast.error('Is audio ka preview available nahi'); return; }
    navigate('/create-reel', { state: { track } });
  };

  const isThisPlaying = activeTrack?.id === trackId && isPlaying;
  const togglePlay = () => {
    const track = asTrack();
    if (!track) return;
    if (activeTrack?.id === track.id && isPlaying) {
      pause();
    } else if (activeTrack?.id === track.id && !isPlaying) {
      resume();
    } else {
      void playTrack(track);
    }
  };

  const fmtDur = (ms: number | null) => {
    if (!ms || !Number.isFinite(ms) || ms <= 0) return null;
    const total = Math.round(ms / 1000);
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  };
  const fmtCount = (n: number) =>
    n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
      : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`
        : n.toLocaleString('en-IN');
  const durText = fmtDur(durationMs);
  const reelsText = `${fmtCount(reels.length)} ${reels.length === 1 ? 'reel' : 'reels'}`;
  const shareUrl = typeof window !== 'undefined' ? `${window.location.origin}/song/${trackId}` : '';

  const copyLink = async () => {
    setMenuOpen(false);
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast.success('Link copy ho gaya');
    } catch {
      toast.error('Link copy nahi hua');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-[#0b0d12] text-white overflow-y-auto overscroll-contain"
      style={{ colorScheme: 'dark' }}
    >
      {/* Top bar — back, Trending, more */}
      <div
        className="sticky top-0 z-10 flex items-center justify-between px-3 pb-2 bg-[#0b0d12]/95 backdrop-blur"
        style={{ paddingTop: 'max(env(safe-area-inset-top), 10px)' }}
      >
        <button onClick={goBack} aria-label="Back" className="p-2 rounded-full active:bg-white/10">
          <ArrowLeft className="w-6 h-6" />
        </button>
        <div className="flex items-center gap-2">
          {reels.length > 1 && (
            <span className="flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-white/10 text-[15px] font-medium">
              <TrendingUp className="w-4 h-4" /> Trending
            </span>
          )}
          <div className="relative">
            <button onClick={() => setMenuOpen(v => !v)} aria-label="More" className="p-2 rounded-full active:bg-white/10">
              <MoreHorizontal className="w-6 h-6" />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 top-11 z-20 w-44 rounded-xl bg-[#262a33] shadow-xl overflow-hidden text-[15px]">
                  <button onClick={copyLink} className="flex items-center gap-3 w-full px-4 py-3 active:bg-white/10">
                    <LinkIcon className="w-4 h-4" /> Copy link
                  </button>
                  <button
                    onClick={() => { setMenuOpen(false); setShareOpen(true); }}
                    className="flex items-center gap-3 w-full px-4 py-3 active:bg-white/10"
                  >
                    <Send className="w-4 h-4" /> Share
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-7 h-7 animate-spin text-white/70" /></div>
      ) : (
        <>
          {/* Cover + title + owner */}
          <div className="flex items-center gap-4 px-4 pt-3">
            <div className="relative w-[104px] h-[104px] rounded-2xl overflow-hidden bg-white/10 shrink-0">
              {artwork ? (
                <img src={artwork} alt={title} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Music2 className="w-9 h-9 text-white/50" />
                </div>
              )}
              {preview && (
                <button
                  onClick={togglePlay}
                  aria-label={isThisPlaying ? 'Pause' : 'Play'}
                  className="absolute inset-0 flex items-center justify-center"
                >
                  <span className="w-14 h-14 rounded-full border-[3px] border-white/90 bg-black/30 flex items-center justify-center">
                    {isThisPlaying
                      ? <Pause className="w-6 h-6 fill-white text-white" />
                      : <Play className="w-6 h-6 fill-white text-white ml-0.5" />}
                  </span>
                </button>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="font-bold text-[22px] leading-tight truncate">{title}</h2>
              {owner ? (
                <button
                  onClick={() => navigate(`/profile/${owner.user_id}`)}
                  className="flex items-center gap-2 mt-2 max-w-full text-left"
                >
                  <Avatar className="w-7 h-7 shrink-0">
                    <AvatarImage src={owner.avatar_url || undefined} />
                    <AvatarFallback className="bg-white/15 text-white text-xs font-bold">
                      {owner.username?.[0]?.toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span className="text-[17px] truncate">{owner.username}</span>
                  {owner.is_verified && <BadgeCheck className="w-5 h-5 shrink-0 fill-[#3897f0] text-[#0b0d12]" />}
                </button>
              ) : (
                <p className="text-[17px] text-white/80 mt-2 truncate">{artist}</p>
              )}
            </div>
          </div>

          {/* Duration · reels  +  Save / Send */}
          <div className="flex items-center justify-between gap-3 px-4 mt-5">
            <p className="text-[17px] text-white/90 truncate">
              {durText ? `${durText} · ` : ''}{reelsText}
            </p>
            <div className="flex items-center gap-3 shrink-0">
              <button
                onClick={toggleSave}
                aria-label="Save audio"
                className="w-[52px] h-[52px] rounded-full bg-white/10 flex items-center justify-center active:scale-95 transition-transform"
              >
                <Bookmark className={`w-6 h-6 ${saved ? 'fill-white' : ''}`} />
              </button>
              <button
                onClick={() => setShareOpen(true)}
                aria-label="Share audio"
                className="w-[52px] h-[52px] rounded-full bg-white/10 flex items-center justify-center active:scale-95 transition-transform"
              >
                <Send className="w-6 h-6" />
              </button>
            </div>
          </div>

          {/* Use Audio — full width (Use on Edits nahi) */}
          <div className="px-4 mt-5 mb-4">
            <button
              onClick={useAudio}
              className="w-full h-12 rounded-xl bg-[#4a5df9] font-semibold text-[17px] active:scale-[0.98] transition-transform"
            >
              Use Audio
            </button>
          </div>

          {/* Reels grid */}
          {reels.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center px-6">
              <Music2 className="w-10 h-10 text-white/40 mb-2" />
              <p className="text-sm text-white/60">इस audio पर अभी कोई reel नहीं</p>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-[2px] pb-8" style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 24px)' }}>
              {reels.map(reel => (
                <button
                  key={reel.id}
                  onClick={() => navigate(`/reels?r=${reel.id}`)}
                  className="relative aspect-[9/16] bg-[#1a1d24] overflow-hidden"
                >
                  {reel.thumbnail_url ? (
                    <img src={reel.thumbnail_url} alt="" loading="lazy" className="w-full h-full object-cover" />
                  ) : (
                    <video src={firstFrameSrc(reel.video_url)} className="w-full h-full object-cover" muted playsInline preload="metadata" />
                  )}
                  <span className="absolute bottom-2 left-2 flex items-center gap-1 text-white text-[15px] font-semibold drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                    <Eye className="w-4 h-4" /> {fmtCount(reel.views_count || 0)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      )}

      <InstagramShareSheet
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        url={shareUrl}
        title={title}
        mediaType="reel"
        thumbnailUrl={artwork}
      />
    </div>
  );
};

export default SongPage;
