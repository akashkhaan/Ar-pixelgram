import { reelPreload } from '@/lib/reelsStartup.js';
import { useLaunchDone } from '@/lib/launchGate';
import React, { useState, useRef, useEffect, useCallback, useLayoutEffect } from 'react';
import { useStatusBarOverlay } from '@/lib/statusBarOverlay';
import StoryRing from '@/components/common/StoryRing';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Camera, Trash2, VideoOff, UserCheck, Pencil, Flag } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { getReelsFeed, getReelById, recordReelView, toggleReelLike, deleteReel, createNotification, getReelCommentsCount, getFollowStatus, followUser, unfollowUser, cleanDisplayCaption, getUserReels, updateReelCaption, reportReel, REEL_REPORT_REASONS, type Reel } from '@/services/api';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { withTimeout } from '@/lib/withTimeout';
import { toast } from 'sonner';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import ReelCommentsSheet from '@/components/common/ReelCommentsSheet';
import InstagramShareSheet from '@/components/common/InstagramShareSheet';
import BottomNav from '@/components/layouts/BottomNav';
import { audioPlayerService } from '@/services/audioPlayerService';
import { retryMediaOnError, isLegacyMediaUrl } from '@/lib/mediaUrl';

// Only render video for active ± 1 reels — prevents loading all videos at once
const RENDER_WINDOW = 1;

/**
 * Instagram jaisa: khada (vertical) video poori screen bhar de, lekin aada/chauda
 * (landscape ya square) video zoom na ho — poora video dikhe, upar-neeche kaala.
 * Width/height ratio 0.7 se zyada ho to "contain".
 */
type ReelFit = 'cover' | 'contain';
const reelFitCache = new Map<string, ReelFit>();
const fitFor = (w: number, h: number): ReelFit | null =>
  w > 0 && h > 0 ? (w / h > 0.7 ? 'contain' : 'cover') : null;
const FEED_PAGE = 20;

const ReelCard: React.FC<{
  reel: Reel;
  isActive: boolean;
  isNext: boolean;
  isNear: boolean; // within render window — mount video element
  onDelete: (id: string) => void;
  onUpdate: (reel: Reel) => void;
  /** Opened from the owner's profile: only then can the owner edit/delete. */
  manageable: boolean;
  autoOpenComments?: boolean;
  highlightCommentId?: string | null;
}> = ({ reel, isActive: isActiveProp, isNext, isNear, onDelete, onUpdate, manageable, autoOpenComments, highlightCommentId }) => {
  // Launch animation khatam hone tak reel na chale, na awaaz aaye
  const launchDone = useLaunchDone();
  const isActive = isActiveProp && launchDone;
  const { user } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const hasMusic = !!reel.music_preview_url;
  const isOriginalAudio = !reel.music_track_id || reel.music_track_id.startsWith('original__');
  const musicStart = (reel.music_start_ms || 0) / 1000;
  const muteOriginal = hasMusic && !!reel.mute_original;
  const [liked, setLiked] = useState(reel.is_liked || false);
  useEffect(() => { setLiked(reel.is_liked || false); }, [reel.is_liked]);
  const [likesCount, setLikesCount] = useState(reel.likes_count || 0);
  const [commentsCount, setCommentsCount] = useState(reel.comments_count || 0);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const isOwner = user?.id === reel.user_id;
  const [followStatus, setFollowStatus] = useState<'accepted' | 'pending' | null>(null);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const bufferTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [fit, setFitState] = useState<ReelFit>(() => reelFitCache.get(reel.id) || 'cover');
  const setFit = (w: number, h: number) => {
    const f = fitFor(w, h);
    if (!f) return;
    reelFitCache.set(reel.id, f);
    setFitState(f);
  };

  useEffect(() => {
    let alive = true;
    if (!user || isOwner) {
      setFollowStatus(null);
      return () => { alive = false; };
    }
    getFollowStatus(user.id, reel.user_id)
      .then(status => { if (alive) setFollowStatus(status); })
      .catch(() => { if (alive) setFollowStatus(null); });
    return () => { alive = false; };
  }, [user?.id, reel.user_id, isOwner]);

  const [audioOwner, setAudioOwner] = useState<Reel['profile']>(reel.profile);

  // Reused original audio ka owner source reel se live profile ke saath lao,
  // taaki creator apni profile photo badle to yahan bhi nayi photo dikhe.
  useEffect(() => {
    let alive = true;
    const sourceId = reel.music_track_id?.startsWith('original__')
      ? reel.music_track_id.slice('original__'.length)
      : null;
    if (!sourceId) {
      setAudioOwner(reel.profile);
      return () => { alive = false; };
    }
    getReelById(sourceId)
      .then(source => { if (alive) setAudioOwner(source?.profile || reel.profile); })
      .catch(() => { if (alive) setAudioOwner(reel.profile); });
    return () => { alive = false; };
  }, [reel.id, reel.music_track_id, reel.profile?.user_id]);

  // Deep-link from a notification: "reel X, open comments"
  useEffect(() => {
    if (autoOpenComments) setCommentsOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenComments, reel.id]);

  useEffect(() => {
    let alive = true;
    getReelCommentsCount(reel.id).then(c => { if (alive) setCommentsCount(c); });
    return () => { alive = false; };
  }, [reel.id]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (isActive) {
      let isCancelled = false;
      v.muted = muteOriginal;
      const tryPlay = () => {
        if (isCancelled) return;
        const p = v.play();
        if (p !== undefined) {
          p.catch(() => {
            // Scroll ke beech pause hua to dobara mat chalao (warna do awaaz saath)
            if (isCancelled) return;
            if (!v.muted) {
              v.muted = true;
              v.play().catch(() => {});
            }
          });
        }
      };
      tryPlay();
      v.addEventListener('canplay', tryPlay, { once: true });
      v.addEventListener('loadeddata', tryPlay, { once: true });
      return () => {
        isCancelled = true;
        v.removeEventListener('canplay', tryPlay);
        v.removeEventListener('loadeddata', tryPlay);
        try { v.muted = true; v.pause(); } catch {}
      };
    } else {
      // Jo reel screen par nahi, uski awaaz hamesha band — chahe galti se chal bhi jaye
      try { v.muted = true; v.pause(); } catch {}
    }
  }, [isActive, muteOriginal]);

  // Reel ka gana — strictly synchronized: ONLY plays when video is actually rendered & playing
  useEffect(() => {
    const a = audioRef.current;
    const v = videoRef.current;
    if (!a || !hasMusic) return;
    if (isActive && videoReady) {
      let isCancelled = false;
      a.muted = false;
      try {
        if (Math.abs(a.currentTime - musicStart) > 1) {
          a.currentTime = musicStart;
        }
      } catch {}
      a.play().catch(() => {});

      const syncAudioOnVideoLoop = () => {
        if (isCancelled || !isActive) return;
        if (v && v.currentTime < 0.35 && a.currentTime > musicStart + 1) {
          try { a.currentTime = musicStart; } catch {}
          a.play().catch(() => {});
        }
      };
      const onVideoPlay = () => {
        if (isCancelled || !isActive) return;
        if (a.paused && videoReady) {
          a.play().catch(() => {});
        }
      };
      const onVideoPause = () => {
        try { a.pause(); } catch {}
      };

      if (v) {
        v.addEventListener('timeupdate', syncAudioOnVideoLoop);
        v.addEventListener('play', onVideoPlay);
        v.addEventListener('pause', onVideoPause);
      }
      return () => {
        isCancelled = true;
        if (v) {
          v.removeEventListener('timeupdate', syncAudioOnVideoLoop);
          v.removeEventListener('play', onVideoPlay);
          v.removeEventListener('pause', onVideoPause);
        }
        try {
          a.muted = true;
          a.pause();
          a.currentTime = musicStart;
        } catch {}
      };
    } else {
      try {
        a.muted = true;
        a.pause();
        a.currentTime = musicStart;
      } catch {}
    }
  }, [isActive, videoReady, hasMusic, musicStart]);

  // Ensure video and audio always pause when ReelCard unmounts
  useEffect(() => {
    return () => {
      try { videoRef.current?.pause(); } catch {}
      try { audioRef.current?.pause(); } catch {}
    };
  }, []);

  // Count a view once this reel has actually been watched for a moment
  // (avoids counting a quick scroll-past as a "view").
  const viewRecordedRef = useRef(false);
  useEffect(() => {
    if (!isActive || viewRecordedRef.current) return;
    const t = setTimeout(() => {
      viewRecordedRef.current = true;
      recordReelView(reel.id).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [isActive, reel.id]);

  const handleLike = async () => {
    if (!user) return;
    const wasLiked = liked;
    setLiked(!wasLiked);
    setLikesCount(prev => wasLiked ? prev - 1 : prev + 1);
    try {
      await toggleReelLike(reel.id, user.id, wasLiked);
      // notify reel owner when we newly like
      if (!wasLiked && reel.user_id !== user.id) {
        createNotification(reel.user_id, 'reel_like', user.id, reel.id).catch(() => {});
      }
    } catch {
      setLiked(wasLiked);
      setLikesCount(prev => wasLiked ? prev + 1 : prev - 1);
    }
  };

  const handleFollow = async () => {
    if (!user || !profile || followLoading) return;
    setFollowLoading(true);
    try {
      const isAlreadyFollowing = followStatus === 'accepted' || followStatus === 'pending';
      if (isAlreadyFollowing) {
        await unfollowUser(profile.user_id, user.id);
        setFollowStatus(null);
        toast.success('Unfollowed @' + profile.username);
      } else {
        await followUser(profile.user_id, !!profile.is_private);
        const nextStatus = profile.is_private ? 'pending' : 'accepted';
        setFollowStatus(nextStatus);
        await createNotification(
          profile.user_id,
          profile.is_private ? 'follow_request' : 'follow',
          user.id,
        ).catch(() => {});
        toast.success(profile.is_private ? 'Follow request sent' : 'Following @' + profile.username);
      }
    } catch {
      toast.error('Follow status update nahi ho paaya');
    } finally {
      setFollowLoading(false);
    }
  };

  const handleShare = () => {
    setShareSheetOpen(true);
  };

  const [editOpen, setEditOpen] = useState(false);
  const [editCaption, setEditCaption] = useState('');
  const [savingCaption, setSavingCaption] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<string>('');
  const [reporting, setReporting] = useState(false);

  const openEdit = () => {
    setEditCaption(cleanDisplayCaption(reel.caption));
    setEditOpen(true);
  };

  const saveCaption = async () => {
    setSavingCaption(true);
    try {
      const caption = await updateReelCaption(reel.id, editCaption);
      onUpdate({ ...reel, caption });
      toast.success('Title updated');
      setEditOpen(false);
    } catch {
      toast.error('Title save nahi hua, dobara try karein');
    } finally {
      setSavingCaption(false);
    }
  };

  const submitReport = async () => {
    if (!reportReason) return;
    setReporting(true);
    try {
      await reportReel(reel, reportReason);
      toast.success('Report bhej di gayi. Shukriya!');
      setReportOpen(false);
      setReportReason('');
    } catch {
      toast.error('Report nahi bheji ja saki');
    } finally {
      setReporting(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Ye reel hamesha ke liye delete karni hai?')) return;
    try {
      await deleteReel(reel.id);
      toast.success('Reel deleted');
      onDelete(reel.id);
    } catch {
      toast.error('Failed to delete reel');
    }
  };

  const profile = reel.profile as { username: string; full_name: string | null; avatar_url: string | null; is_verified: boolean; is_private: boolean; user_id: string } | undefined;

  return (
    <div className="relative mx-auto h-full w-full max-w-[430px] overflow-hidden bg-black select-none">
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Change reel title</DialogTitle>
          </DialogHeader>
          <Textarea value={editCaption} onChange={e => setEditCaption(e.target.value)} rows={4} maxLength={2200} placeholder="Reel title / caption" />
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button onClick={saveCaption} disabled={savingCaption}>{savingCaption ? 'Saving...' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Report reel</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">Is reel me kya problem hai?</p>
          <div className="flex flex-col gap-2">
            {REEL_REPORT_REASONS.map(reason => (
              <button
                key={reason}
                type="button"
                onClick={() => setReportReason(reason)}
                className={`rounded-xl border px-3 py-2.5 text-left text-sm transition-colors ${reportReason === reason ? 'border-destructive bg-destructive/10 text-destructive font-semibold' : 'border-border hover:bg-muted'}`}
              >
                {reason}
              </button>
            ))}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setReportOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={submitReport} disabled={!reportReason || reporting}>{reporting ? 'Sending...' : 'Report'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Purane (band ho chuke) server ka video kabhi chalega nahi */}
      {isLegacyMediaUrl(reel.video_url) ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#12111d] text-white/70 px-8 text-center">
          <VideoOff className="w-10 h-10" />
          <p className="text-sm">Yeh reel purane server par thi, video ab available nahi hai.</p>
        </div>
      ) : isNear ? (
        <>
        {/* Instant Poster & Shimmer Placeholder (Never solid black) */}
        <div
          className={
            "absolute inset-0 z-10 transition-opacity duration-300 pointer-events-none " +
            (videoReady ? "opacity-0" : "opacity-100")
          }
        >
          {reel.thumbnail_url ? (
            <img
              src={reel.thumbnail_url}
              alt=""
              className={`w-full h-full ${fit === 'contain' ? 'object-contain bg-black' : 'object-cover'}`}
              onLoad={(e) => setFit(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
            />
          ) : null}
        </div>

        <video
          ref={videoRef}
          src={reel.video_url}
          className={`absolute inset-0 w-full h-full z-0 bg-black ${fit === 'contain' ? 'object-contain' : 'object-cover'}`}
          muted={muteOriginal || !isActive}
          onLoadedMetadata={(e) => setFit(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
          loop
          playsInline
          poster={reel.thumbnail_url || undefined}
          preload={reelPreload(isActiveProp, isNext)}
          onLoadedData={() => {
            setVideoReady(true);
            setIsBuffering(false);
          }}
          onCanPlay={() => {
            setVideoReady(true);
            setIsBuffering(false);
          }}
          onPlaying={() => {
            if (bufferTimerRef.current) clearTimeout(bufferTimerRef.current);
            setIsBuffering(false);
            setVideoReady(true);
            if (!isActive) {
              try { videoRef.current?.pause(); } catch {}
              return;
            }
            if (hasMusic && audioRef.current) {
              try {
                if (Math.abs(audioRef.current.currentTime - musicStart) > 1) {
                  audioRef.current.currentTime = musicStart;
                }
                audioRef.current.play().catch(() => {});
              } catch {}
            }
          }}
          onPause={() => {
            audioRef.current?.pause();
          }}
          onSeeked={() => {
            if (audioRef.current && videoRef.current) {
              audioRef.current.currentTime = musicStart + videoRef.current.currentTime;
            }
          }}
          onWaiting={() => {
            if (bufferTimerRef.current) clearTimeout(bufferTimerRef.current);
            bufferTimerRef.current = setTimeout(() => {
              setIsBuffering(true);
            }, 500);
          }}
          onStalled={() => {
            if (bufferTimerRef.current) clearTimeout(bufferTimerRef.current);
            bufferTimerRef.current = setTimeout(() => {
              setIsBuffering(true);
            }, 800);
          }}
          onError={(e) => retryMediaOnError(e.currentTarget, reel.video_url)}
          onClick={() => {
            const v = videoRef.current;
            if (!v) return;
            const a = audioRef.current;
            if (v.paused) {
              v.play().catch(() => {});
              a?.play().catch(() => {});
            } else {
              v.pause();
              a?.pause();
            }
          }}
        />
        </>
      ) : (
        // Placeholder for far-away reels — thumbnail dikhate hain taki
        // scroll karte waqt kaala/khali frame na dikhe.
        <div
          className={`absolute inset-0 bg-black bg-center bg-no-repeat ${fit === 'contain' ? 'bg-contain' : 'bg-cover'}`}
          style={reel.thumbnail_url ? { backgroundImage: `url(${reel.thumbnail_url})` } : undefined}
        />
      )}

      {/* Reel ka gana */}
      {isNear && hasMusic && (
        <audio
          ref={audioRef}
          src={reel.music_preview_url || undefined}
          preload="auto"
          playsInline
          onEnded={(e) => {
            if (isActive && videoReady) {
              try { e.currentTarget.currentTime = musicStart; } catch {}
              e.currentTarget.play().catch(() => {});
            } else {
              e.currentTarget.pause();
            }
          }}
        />
      )}

      {/* Gradient overlays */}
      <div className="absolute inset-0 pointer-events-none" style={{ background: "linear-gradient(180deg,rgba(0,0,0,.45) 0,transparent 18%,transparent 55%,rgba(0,0,0,.72) 100%)" }} />

      {/* Sleek Instagram / YouTube style center buffering spinner */}
      {isBuffering && (
        <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
          <div className="w-10 h-10 rounded-full border-2 border-white/20 border-t-white animate-spin drop-shadow-md" />
        </div>
      )}

      {/* Header: exact HTML layout with Reels next to back and camera on the right */}
      <div
        className="absolute left-0 right-0 top-0 z-30 flex items-center justify-between px-4 pb-2.5"
        style={{ paddingTop: 'calc(14px + var(--pg-status-bar, env(safe-area-inset-top, 0px)))' }}
      >
        <button
          type="button"
          onClick={() => ((manageable && (window.history.state?.idx ?? 0) > 0) ? navigate(-1) : navigate('/profile'))}
          className="flex items-center gap-1.5 text-[19px] font-bold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.4)]"
          aria-label="Back to profile"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="m15 5-7 7 7 7" /></svg>
          Reels
        </button>
        <button
          type="button"
          onClick={() => navigate('/create-reel')}
          className="flex items-center justify-center text-white"
          aria-label="Open reel camera"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className="w-[26px] h-[26px] drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]" fill="none" stroke="white" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="6" width="18" height="14" rx="4"/><path d="M8.5 6 10 3.5h4L15.5 6"/><circle cx="12" cy="13" r="3.3"/></svg>
        </button>
      </div>

      {/* Right-side actions: match the supplied HTML's icon-only rail */}
      <div className="absolute right-2.5 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-20 flex flex-col items-center gap-[22px]">
        <button
          type="button"
          onClick={handleLike}
          className="flex flex-col items-center gap-1 active:scale-90 transition-transform"
          aria-label={liked ? 'Unlike reel (' + likesCount + ')' : 'Like reel (' + likesCount + ')'}
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className={"w-[30px] h-[30px] drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)] transition-transform " + (liked ? "scale-110" : "")} fill="none" stroke={liked ? "#ff2d55" : "white"} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 20.5s-8-4.9-8-11A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5c0 6.1-8 11-8 11Z" fill={liked ? "#ff2d55" : "transparent"} />
          </svg>
          <span className="text-white text-xs font-bold tracking-tight drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">{likesCount > 999 ? (likesCount / 1000).toFixed(1) + 'k' : likesCount}</span>
        </button>

        <button
          type="button"
          onClick={() => setCommentsOpen(true)}
          className="flex flex-col items-center gap-1 active:scale-90 transition-transform"
          aria-label={'Comments (' + commentsCount + ')'}
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className="w-[30px] h-[30px] drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]" fill="none" stroke="white" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
            <path d="M20.5 12A8.5 8.5 0 1 0 12 20.5c1.4 0 2.7-.3 3.8-.9l4.2.9-1-3.9A8.4 8.4 0 0 0 20.5 12Z" />
          </svg>
          <span className="text-white text-xs font-bold tracking-tight drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">{commentsCount > 999 ? (commentsCount / 1000).toFixed(1) + 'k' : commentsCount}</span>
        </button>

        <button
          type="button"
          onClick={handleShare}
          className="flex items-center justify-center active:scale-90 transition-transform"
          aria-label={t('share')}
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className="w-[30px] h-[30px] drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]" fill="none" stroke="white" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 3 10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5 21 3Z" />
          </svg>
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex items-center justify-center active:scale-90 transition-transform" aria-label="More reel options">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className="w-6 h-6 drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]" fill="none" stroke="white" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"><circle cx="5" cy="12" r=".6"/><circle cx="12" cy="12" r=".6"/><circle cx="19" cy="12" r=".6"/></svg>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {isOwner && manageable ? (
              <>
                <DropdownMenuItem onClick={openEdit} className="gap-2">
                  <Pencil className="w-4 h-4" /> Change title
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleDelete} className="text-destructive gap-2">
                  <Trash2 className="w-4 h-4" /> {t('delete')}
                </DropdownMenuItem>
              </>
            ) : isOwner ? (
              <DropdownMenuItem onClick={() => navigate(`/profile/${reel.user_id}`)} className="gap-2">
                <Pencil className="w-4 h-4" /> Edit / delete: profile se reel kholein
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => setReportOpen(true)} className="text-destructive gap-2">
                <Flag className="w-4 h-4" /> Report reel
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Bottom info: live creator, caption, and audio in the supplied HTML positions */}
      <div className="absolute left-0 right-16 bottom-0 z-20 px-[14px] pb-[calc(16px+env(safe-area-inset-bottom))]">
        <div className="flex items-center gap-[9px] text-white">
          <button onClick={() => navigate('/profile/' + profile?.user_id)} className="flex min-w-0 items-center gap-[9px] group" aria-label="Open creator profile">
            <div className="relative shrink-0 rounded-full">
              <StoryRing userId={profile?.user_id}>
                <Avatar className="w-[34px] h-[34px] rounded-full border border-white/90 bg-black">
                  <AvatarImage src={profile?.avatar_url || undefined} />
                  <AvatarFallback className="bg-gradient-to-br from-orange-400 via-pink-600 to-violet-700 text-white text-[12px] font-bold">
                    {profile?.username?.[0]?.toUpperCase()}
                  </AvatarFallback>
                </Avatar>
              </StoryRing>
            </div>
            <span className="truncate text-[14.5px] font-bold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.5)]">{profile?.username}</span>
          </button>
          {!isOwner && (
            <button
              type="button"
              onClick={handleFollow}
              disabled={followLoading}
              className={"ml-1 flex h-7 shrink-0 items-center gap-1.5 rounded-lg border bg-black/20 px-[13px] text-[13px] font-semibold text-white transition active:scale-95 disabled:opacity-50 " + (followStatus ? "border-white/55 text-white/85" : "border-white/90")}
            >
              {followStatus === 'accepted' ? (
                <><UserCheck className="w-3.5 h-3.5" /><span>Following</span></>
              ) : followStatus === 'pending' ? (
                <span>Requested</span>
              ) : (
                <span>Follow</span>
              )}
            </button>
          )}
        </div>
        {(() => {
          const cleanCap = cleanDisplayCaption(reel.caption);
          if (!cleanCap) return null;
          return (
            <div
              onClick={(e) => {
                e.stopPropagation();
                setCaptionExpanded(prev => !prev);
              }}
              className="mt-[10px] max-w-full cursor-pointer select-none active:opacity-90"
              title="Tap to expand full caption"
            >
              <p className={"text-[13.5px] leading-[1.38] text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.5)] transition-all " + (captionExpanded ? "max-h-48 overflow-y-auto pr-2" : "line-clamp-2")}>
                {cleanCap}
              </p>
              {cleanCap.length > 50 && (
                <span className="mt-0.5 inline-block text-[11px] font-semibold text-white/70">
                  {captionExpanded ? '...less' : '...more'}
                </span>
              )}
            </div>
          );
        })()}
        <button
          type="button"
          onClick={() => navigate('/song/' + (reel.music_track_id || 'original__' + reel.id))}
          className="mt-[11px] flex max-w-full items-center gap-2 overflow-hidden whitespace-nowrap text-[13px] text-white"
          aria-label="Open reel audio"
        >
          {isOriginalAudio ? (
            <Avatar className="w-6 h-6 shrink-0 border border-white/50">
              <AvatarImage src={(audioOwner || profile)?.avatar_url || undefined} />
              <AvatarFallback className="bg-white/20 text-[9px] font-bold text-white">{(audioOwner || profile)?.username?.[0]?.toUpperCase()}</AvatarFallback>
            </Avatar>
          ) : reel.music_artwork_url ? (
            <img src={reel.music_artwork_url} alt={reel.music_title || 'song'} className="w-6 h-6 shrink-0 rounded-full border border-white/40 object-cover" />
          ) : (
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/20 text-base">♪</span>
          )}
          <span className="truncate text-white/90">
            {isOriginalAudio
              ? 'Original audio · ' + ((audioOwner || profile)?.username || 'user')
              : reel.music_title + ' · ' + reel.music_artist}
          </span>
        </button>
      </div>

      <ReelCommentsSheet
        reelId={reel.id}
        reelOwnerId={reel.user_id}
        open={commentsOpen}
        onClose={() => setCommentsOpen(false)}
        onCountChange={setCommentsCount}
        highlightCommentId={highlightCommentId}
      />
      <InstagramShareSheet
        open={shareSheetOpen}
        onClose={() => setShareSheetOpen(false)}
        url={`${window.location.origin}/reels?r=${reel.id}`}
        title={`Reel by @${profile?.username || 'user'} on Pixelgram`}
        mediaType="reel"
        thumbnailUrl={reel.thumbnail_url || undefined}
        videoUrl={reel.video_url || undefined}
        creatorUsername={profile?.username}
        creatorAvatarUrl={profile?.avatar_url}
        contentId={reel.id}
        ownerId={reel.user_id}
        musicTitle={reel.music_title || null}
        musicArtist={reel.music_artist || null}
        musicArtworkUrl={reel.music_artwork_url || null}
        musicPreviewUrl={reel.music_preview_url || null}
        musicTrackId={reel.music_track_id || null}
        musicStartMs={reel.music_start_ms || 0}
        snippet={reel.caption ? reel.caption.slice(0, 90) : null}
      />
    </div>
  );
};

// Profile grid already has this user's reels: reuse them so the tapped reel
// opens instantly instead of waiting on the network.
const readProfileReels = (userId: string | null): Reel[] => {
  if (!userId) return [];
  try {
    const raw = sessionStorage.getItem(`pg_profile_reels:${userId}`);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const ReelsPage: React.FC = () => {
  // App me reels status bar (time) ke peeche tak full screen
  useStatusBarOverlay(true);
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [profileUserId] = useState<string | null>(() =>
    searchParams.get('from') === 'profile' ? searchParams.get('u') : null,
  );
  const feedOffsetRef = useRef(0);
  const hasMoreRef = useRef(true);
  const loadingMoreRef = useRef(false);
  const [initialProfileReels] = useState<Reel[]>(() => readProfileReels(profileUserId));
  const [initialTargetIndex] = useState<number>(() => {
    const id = searchParams.get('r');
    return id ? initialProfileReels.findIndex(r => r.id === id) : -1;
  });
  const [reels, setReels] = useState<Reel[]>(() => {
    if (searchParams.get('from') === 'profile') return initialProfileReels;
    try {
      const cached = localStorage.getItem('pixelgram_cached_reels') || sessionStorage.getItem('pixelgram_cached_reels');
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [loading, setLoading] = useState<boolean>(() => {
    if (searchParams.get('from') === 'profile') return initialProfileReels.length === 0;
    try {
      const cached = localStorage.getItem('pixelgram_cached_reels') || sessionStorage.getItem('pixelgram_cached_reels');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return false;
      }
    } catch {}
    return true;
  });
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, initialTargetIndex));
  const [openCommentsFor, setOpenCommentsFor] = useState<string | null>(null);
  const [highlightCommentFor, setHighlightCommentFor] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const reelsCountRef = useRef(0);
  const activeIndexRef = useRef(Math.max(0, initialTargetIndex));
  // Index to jump to as soon as the reel list is on screen (before paint).
  const pendingScrollRef = useRef<number | null>(initialTargetIndex >= 0 ? initialTargetIndex : null);
  const positionedRef = useRef(false);
  const reelsRef = useRef<Reel[]>(reels);
  reelsRef.current = reels;
  const [navHidden, setNavHidden] = useState(false);
  const lastScrollTopRef = useRef(0);

  const activateReel = useCallback((index: number) => {
    activeIndexRef.current = index;
    const container = containerRef.current;
    if (container) {
      const activeItem = container.querySelector(`[data-reel-index="${index}"]`);
      container.querySelectorAll<HTMLAudioElement | HTMLVideoElement>('audio, video').forEach((media) => {
        if (!activeItem || !activeItem.contains(media)) {
          try {
            media.muted = true;
            media.pause();
            if (media.tagName === 'AUDIO') media.currentTime = 0;
          } catch {}
        }
      });
    }
    setActiveIndex((current) => (current === index ? current : index));
  }, []);

  const loadReels = useCallback(async () => {
    try {
      const targetId = searchParams.get('r');
      const wantsComments = searchParams.get('comments') === '1';
      const commentIdParam = searchParams.get('c');
      let data = profileUserId
        ? await withTimeout(getUserReels(profileUserId), 10000)
        : await withTimeout(getReelsFeed(FEED_PAGE, 0, targetId ? undefined : (rows) => {
            if (!rows.length) return;
            feedOffsetRef.current = FEED_PAGE;
            hasMoreRef.current = rows.length > 0;
            setReels(rows);
            reelsCountRef.current = rows.length;
            try {
              localStorage.setItem('pixelgram_cached_reels', JSON.stringify(rows.slice(0, 15)));
              sessionStorage.setItem('pixelgram_cached_reels', JSON.stringify(rows.slice(0, 15)));
            } catch {}
            setLoading(false);
          }), 10000);
      if (!profileUserId) {
        feedOffsetRef.current = FEED_PAGE;
        hasMoreRef.current = data.length > 0;
      }

      // Deep link from a notification/share link — if that reel isn't in the
      // first page, fetch it directly and pin it to the front.
      if (targetId && !data.some(r => r.id === targetId)) {
        const target = await withTimeout(getReelById(targetId), 10000).catch(() => null);
        if (target) data = [target, ...data];
      }

      // Already showing the tapped reel from the profile list: keep the same reel
      // on screen even if the fresh list order shifted.
      const shownId = positionedRef.current ? reelsRef.current[activeIndexRef.current]?.id : undefined;
      setReels(data);
      if (shownId) {
        const keepIdx = data.findIndex(r => r.id === shownId);
        if (keepIdx >= 0 && keepIdx !== activeIndexRef.current) {
          activateReel(keepIdx);
          pendingScrollRef.current = keepIdx;
        }
      }
      try {
        if (!profileUserId && data && data.length > 0) {
          localStorage.setItem('pixelgram_cached_reels', JSON.stringify(data.slice(0, 15)));
          sessionStorage.setItem('pixelgram_cached_reels', JSON.stringify(data.slice(0, 15)));
        }
      } catch {}
      reelsCountRef.current = data.length;

      if (targetId) {
        const idx = data.findIndex(r => r.id === targetId);
        if (idx >= 0) {
          if (!positionedRef.current) {
            activateReel(idx);
            pendingScrollRef.current = idx;
          }
          if (wantsComments || commentIdParam) {
            setOpenCommentsFor(targetId);
            if (commentIdParam) setHighlightCommentFor(commentIdParam);
          }
        }
        setSearchParams({}, { replace: true });
      }
    } catch {
      toast.error('Failed to load reels');
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activateReel]);

  useEffect(() => { loadReels(); }, [loadReels]);

  // Jump straight to the tapped reel once the list is rendered, before the
  // browser paints, so the first reel never flashes or starts playing.
  useLayoutEffect(() => {
    const idx = pendingScrollRef.current;
    const el = containerRef.current;
    if (idx === null || loading || !el || reels.length <= idx) return;
    if (!el.querySelector(`[data-reel-index="${idx}"]`)) return;
    el.scrollTop = idx * el.clientHeight;
    lastScrollTopRef.current = el.scrollTop;
    pendingScrollRef.current = null;
    positionedRef.current = true;
  }, [reels, loading]);

  // Load the reel camera screen in the background so the camera icon opens it instantly
  useEffect(() => {
    const t = setTimeout(() => { void import('./CreateReelPage').catch(() => {}); }, 1200);
    return () => clearTimeout(t);
  }, []);

  // Feed shows every user's reels: keep fetching older pages while scrolling.
  useEffect(() => {
    if (profileUserId || loading || !hasMoreRef.current || loadingMoreRef.current) return;
    if (activeIndex < reels.length - 3) return;
    loadingMoreRef.current = true;
    const offset = feedOffsetRef.current;
    getReelsFeed(FEED_PAGE, offset)
      .then(more => {
        feedOffsetRef.current = offset + FEED_PAGE;
        hasMoreRef.current = more.length > 0;
        setReels(prev => {
          const seen = new Set(prev.map(r => r.id));
          const next = [...prev, ...more.filter(r => !seen.has(r.id))];
          reelsCountRef.current = next.length;
          return next;
        });
      })
      .catch(() => {})
      .finally(() => { loadingMoreRef.current = false; });
  }, [activeIndex, reels.length, loading, profileUserId]);

  // Instagram-style IntersectionObserver: Active reel detection runs completely
  // off the main thread without re-rendering while swiping.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || reels.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            const idxStr = entry.target.getAttribute('data-reel-index');
            if (idxStr !== null) {
              const idx = parseInt(idxStr, 10);
              if (!isNaN(idx)) {
                activateReel(idx);
              }
            }
          }
        });
      },
      {
        root: el,
        threshold: 0.6,
      }
    );

    const items = el.querySelectorAll('[data-reel-index]');
    items.forEach(item => observer.observe(item));

    return () => observer.disconnect();
  }, [activateReel, reels.length]);

  // Immediate active reel index calculation on scroll + bottom nav visibility
  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const current = el.scrollTop;
    const h = el.clientHeight;
    if (h > 0) {
      const newIndex = Math.round(current / h);
      if (newIndex >= 0 && newIndex < reelsCountRef.current && newIndex !== activeIndexRef.current) {
        activateReel(newIndex);
      }
    }
    const delta = current - lastScrollTopRef.current;
    if (current <= 40) {
      setNavHidden(false);
    } else if (delta > 15) {
      setNavHidden(true);
    } else if (delta < -15) {
      setNavHidden(false);
    }
    lastScrollTopRef.current = current;
  }, [activateReel]);

  // Catch late media play events from a reel that became inactive during a swipe.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const stopInactiveMedia = (event: Event) => {
      const media = event.target;
      if (!(media instanceof HTMLMediaElement)) return;
      const reelItem = media.closest('[data-reel-index]');
      const reelIndex = Number(reelItem?.getAttribute('data-reel-index'));
      if (!reelItem || reelIndex !== activeIndexRef.current) {
        media.muted = true;
        media.pause();
        return;
      }

      container.querySelectorAll<HTMLAudioElement | HTMLVideoElement>('audio, video').forEach((otherMedia) => {
        if (otherMedia === media) return;
        const otherItem = otherMedia.closest('[data-reel-index]');
        if (Number(otherItem?.getAttribute('data-reel-index')) !== activeIndexRef.current) {
          otherMedia.muted = true;
          otherMedia.pause();
        }
      });
    };

    container.addEventListener('play', stopInactiveMedia, true);
    container.addEventListener('playing', stopInactiveMedia, true);
    return () => {
      container.removeEventListener('play', stopInactiveMedia, true);
      container.removeEventListener('playing', stopInactiveMedia, true);
    };
  }, [reels.length]);

  // Enforce single active reel audio/video — pause all other reels immediately
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const allAudios = el.querySelectorAll('audio');
    const allVideos = el.querySelectorAll('video');
    const activeItem = el.querySelector(`[data-reel-index="${activeIndex}"]`);

    allAudios.forEach((audio) => {
      if (!activeItem || !activeItem.contains(audio)) {
        try {
          audio.pause();
          audio.currentTime = 0;
        } catch {}
      }
    });

    allVideos.forEach((video) => {
      if (!activeItem || !activeItem.contains(video)) {
        try {
          video.pause();
        } catch {}
      }
    });
  }, [activeIndex]);

  // Stop external background music completely on entering Reels, and pause all reel media on unmount / navigation
  useEffect(() => {
    audioPlayerService.stop();
    return () => {
      const el = containerRef.current;
      if (!el) return;
      el.querySelectorAll('audio').forEach((a) => {
        try {
          a.pause();
          a.currentTime = 0;
          a.removeAttribute('src');
          a.load();
        } catch {}
      });
      el.querySelectorAll('video').forEach((v) => {
        try {
          v.pause();
          v.currentTime = 0;
          v.removeAttribute('src');
          v.load();
        } catch {}
      });
    };
  }, []);

  // Auto pause all reels immediately when screen turns off, phone is locked, or app is minimized / back pressed
  useEffect(() => {
    const pauseAllMedia = () => {
      try { audioPlayerService.stop(); } catch {}
      const el = containerRef.current;
      if (el) {
        el.querySelectorAll('audio').forEach((a) => {
          try { a.pause(); } catch {}
        });
        el.querySelectorAll('video').forEach((v) => {
          try { v.pause(); } catch {}
        });
      }
      document.querySelectorAll('audio, video').forEach((m) => {
        try { (m as HTMLMediaElement).pause(); } catch {}
      });
    };

    const handleVisibilityChange = () => {
      if (document.hidden || document.visibilityState === 'hidden') {
        pauseAllMedia();
      } else if (document.visibilityState === 'visible') {
        const el = containerRef.current;
        if (!el) return;
        const activeItem = el.querySelector(`[data-reel-index="${activeIndexRef.current}"]`);
        if (activeItem) {
          const v = activeItem.querySelector('video');
          const a = activeItem.querySelector('audio');
          try { v?.play().catch(() => {}); } catch {}
          try { a?.play().catch(() => {}); } catch {}
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', pauseAllMedia);
    window.addEventListener('blur', pauseAllMedia);
    window.addEventListener('beforeunload', pauseAllMedia);

    return () => {
      pauseAllMedia();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', pauseAllMedia);
      window.removeEventListener('blur', pauseAllMedia);
      window.removeEventListener('beforeunload', pauseAllMedia);
    };
  }, []);

  // Keyboard support for desktop
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const el = containerRef.current;
      if (!el) return;
      if (e.key === 'ArrowDown') el.scrollBy({ top: el.clientHeight, behavior: 'smooth' });
      if (e.key === 'ArrowUp') el.scrollBy({ top: -el.clientHeight, behavior: 'smooth' });
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const handleUpdate = (updated: Reel) => {
    setReels(prev => prev.map(r => (r.id === updated.id ? updated : r)));
  };

  const handleDelete = (id: string) => {
    setReels(prev => {
      const next = prev.filter(r => r.id !== id);
      reelsCountRef.current = next.length;
      setActiveIndex(i => Math.min(i, Math.max(0, next.length - 1)));
      return next;
    });
  };

  // No blocking "reels loading" screen any more: the fetch above is hard
  // capped by withTimeout, and we only paint a plain backdrop for the few
  // hundred ms it takes, so nobody can get stuck on a spinner.
  if (loading) {
    return (
      <div className="h-[100dvh] w-full bg-[#0B0B0F] relative flex flex-col justify-between overflow-hidden select-none">
        <div
          className="absolute left-0 right-0 top-0 z-30 flex items-center justify-between px-4 pb-2.5"
          style={{ paddingTop: 'calc(14px + var(--pg-status-bar, env(safe-area-inset-top, 0px)))' }}
        >
          <button type="button" onClick={() => ((profileUserId && (window.history.state?.idx ?? 0) > 0) ? navigate(-1) : navigate('/profile'))} className="flex items-center gap-1.5 text-[19px] font-bold text-white" aria-label="Back to profile">
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="m15 5-7 7 7 7" /></svg>
            Reels
          </button>
          <button type="button" onClick={() => navigate('/create-reel')} className="flex items-center justify-center text-white" aria-label="Open reel camera">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" className="w-[26px] h-[26px] drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]" fill="none" stroke="white" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="6" width="18" height="14" rx="4"/><path d="M8.5 6 10 3.5h4L15.5 6"/><circle cx="12" cy="13" r="3.3"/></svg>
          </button>
        </div>
        <div className="flex-1 w-full flex items-center justify-center relative">
          <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/85" />
          <div className="w-14 h-14 rounded-full bg-white/5 animate-pulse flex items-center justify-center">
            <div className="w-0 h-0 border-t-[8px] border-t-transparent border-l-[14px] border-l-white/20 border-b-[8px] border-b-transparent ml-1" />
          </div>
        </div>
        <div className="absolute right-3.5 bottom-24 z-20 flex flex-col items-center gap-5">
          <div className="flex flex-col items-center gap-1">
            <div className="w-10 h-10 rounded-full bg-white/10 animate-pulse" />
            <div className="w-5 h-2 rounded bg-white/10" />
          </div>
          <div className="flex flex-col items-center gap-1">
            <div className="w-10 h-10 rounded-full bg-white/10 animate-pulse" />
            <div className="w-5 h-2 rounded bg-white/10" />
          </div>
          <div className="w-10 h-10 rounded-full bg-white/10 animate-pulse" />
        </div>
        <div className="absolute left-4 bottom-20 z-20 max-w-[75%] space-y-2.5">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-full bg-white/15 animate-pulse" />
            <div className="w-28 h-3.5 rounded bg-white/15 animate-pulse" />
          </div>
          <div className="w-48 h-3 rounded bg-white/10" />
          <div className="w-36 h-5 rounded-full bg-white/10" />
        </div>
        <BottomNav />
      </div>
    );
  }

  if (!reels.length) {
    return (
      <div className="h-[100dvh] bg-black flex flex-col items-center justify-center gap-6 px-8">
        <div className="w-20 h-20 rounded-2xl bg-white/10 flex items-center justify-center">
          <span className="text-4xl">🎬</span>
        </div>
        <div className="text-center space-y-2">
          <h2 className="text-white text-xl font-bold">{t('noReelsYet')}</h2>
          <p className="text-white/50 text-sm">Be the first to create a reel!</p>
        </div>
        <button
          onClick={() => navigate('/create-reel')}
          className="flex items-center gap-2 rounded-lg border border-white/90 bg-black/25 px-6 py-3 font-semibold text-white"
        >
          <Camera className="h-5 w-5" /> {t('newReel')}
        </button>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 h-full w-full bg-black overflow-hidden">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="h-full w-full overflow-y-scroll snap-y snap-mandatory no-scrollbar"
        style={{
          scrollSnapType: 'y mandatory',
          WebkitOverflowScrolling: 'touch',
          overscrollBehaviorY: 'contain',
        }}
      >
        {reels.map((reel, idx) => {
          const isActive = idx === activeIndex;
          const isNear = Math.abs(idx - activeIndex) <= RENDER_WINDOW;
          return (
            <div
              key={reel.id}
              data-reel-index={idx}
              className="relative mx-auto h-full w-full max-w-[430px] snap-start snap-always shrink-0"
              style={{
                height: '100%',
                minHeight: '100%',
                maxHeight: '100%',
                scrollSnapAlign: 'start',
                scrollSnapStop: 'always',
              }}
            >
              <ReelCard
                reel={reel}
                isActive={isActive}
                isNext={idx === activeIndex + 1}
                isNear={isNear}
                onDelete={handleDelete}
                onUpdate={handleUpdate}
                manageable={!!profileUserId}
                autoOpenComments={openCommentsFor === reel.id}
                highlightCommentId={openCommentsFor === reel.id ? highlightCommentFor : null}
              />
            </div>
          );
        })}
      </div>
      <BottomNav overlay hidden={navHidden} />
    </div>
  );
};

export default ReelsPage;
