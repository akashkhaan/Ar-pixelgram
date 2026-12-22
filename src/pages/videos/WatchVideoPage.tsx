import useGoBack from '@/hooks/use-go-back';
import LazyVideoThumb from '@/components/videos/LazyVideoThumb';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react';
import { useNavigate, useParams, Link, useSearchParams, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  ThumbsUp,
  ThumbsDown,
  MessageCircle,
  Share2,
  Trash2,
  Eye,
  Loader2,
  Lock,
  Send,
  Download,
  Bookmark,
  BookmarkCheck,
  UserPlus,
  UserCheck,
  X,
  ChevronDown,
  MoreVertical,
  Play,
  Flag,
  Maximize,
  Minimize,
  Settings,
  Check,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import StoryRing from '@/components/common/StoryRing';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import {
  getVideoById,
  getVideosFeed,
  peekVideo,
  peekVideosFeed,
  getVideoComments,
  addVideoComment,
  toggleVideoLike,
  recordVideoView,
  deleteVideo,
  formatVideoViews,
  formatDuration,
  timeAgoHi,
  type AppVideo,
  type AppVideoComment,
} from '@/services/videos';
import {
  followUser,
  unfollowUser,
  getFollowStatus,
  getFollowersCount,
  createNotification,
  reportVideo,
  VIDEO_REPORT_REASONS,
} from '@/services/api';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { openMiniPlayer, closeMiniPlayer, getMiniPlayer, takeMiniElement, disposeVideoElement, skipNextMiniAnim } from '@/lib/miniPlayer';
import InstagramShareSheet from '@/components/common/InstagramShareSheet';
import { getCommentLikeStates, toggleCommentLike, type CommentLikeState } from '@/services/commentLikes';
import { notifyMentions } from '@/lib/mentions';

const SAVED_VIDEOS_STORAGE = 'pixelgram_saved_videos';

function isVideoSavedLocal(id: string): boolean {
  try {
    const list: string[] = JSON.parse(localStorage.getItem(SAVED_VIDEOS_STORAGE) || '[]');
    return list.includes(id);
  } catch {
    return false;
  }
}

function toggleSaveVideoLocal(id: string): boolean {
  try {
    const list: string[] = JSON.parse(localStorage.getItem(SAVED_VIDEOS_STORAGE) || '[]');
    const exists = list.includes(id);
    const next = exists ? list.filter((x) => x !== id) : [...list, id];
    localStorage.setItem(SAVED_VIDEOS_STORAGE, JSON.stringify(next));
    return !exists;
  } catch {
    return false;
  }
}

/**
 * YouTube-style Watch Page — Complete with:
 * - Clean Video Player (Back button, no autoplay toggle)
 * - Compact Title & Creator Row (Close together, tap title to open description)
 * - Real Follow/Following toggle connected to user followers list
 * - Action Bar: Like / Dislike, Share (InstagramShareSheet), Download, Save, Remix, Report
 * - Comments preview card & Comments Bottom Sheet
 * - Recommended videos feed
 */
function renderDescriptionWithLinks(text?: string | null) {
  if (!text || !text.trim()) {
    return <span className="text-muted-foreground italic">No description provided.</span>;
  }

  // Regex to split text by URLs (http://, https://, or www.)
  const urlRegex = /((?:https?:\/\/|www\.)[^\s<]+)/gi;
  const parts = text.split(urlRegex);

  return (
    <>
      {parts.map((part, index) => {
        if (/^(?:https?:\/\/|www\.)/i.test(part)) {
          // Clean trailing punctuation from URL if user wrote e.g. "www.facebook.com."
          let cleanUrl = part;
          let trailing = "";
          const match = part.match(/([.,;:!?)]+)$/);
          if (match) {
            trailing = match[1];
            cleanUrl = part.slice(0, -trailing.length);
          }
          const href = cleanUrl.startsWith("http") ? cleanUrl : `https://${cleanUrl}`;

          return (
            <React.Fragment key={index}>
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  e.stopPropagation();
                }}
                className="text-blue-500 dark:text-blue-400 font-medium underline underline-offset-2 hover:text-blue-600 dark:hover:text-blue-300 break-all cursor-pointer transition-colors"
              >
                {cleanUrl}
              </a>
              {trailing}
            </React.Fragment>
          );
        }

        // Highlight hashtags
        const hashtagRegex = /(#[a-zA-Z0-9_\u0900-\u097F]+)/g;
        if (hashtagRegex.test(part)) {
          const subParts = part.split(hashtagRegex);
          return (
            <React.Fragment key={index}>
              {subParts.map((sub, sIdx) => {
                if (sub.startsWith("#")) {
                  return (
                    <span
                      key={sIdx}
                      className="text-blue-500 dark:text-blue-400 font-medium hover:underline cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                      }}
                    >
                      {sub}
                    </span>
                  );
                }
                return sub;
              })}
            </React.Fragment>
          );
        }

        return <React.Fragment key={index}>{part}</React.Fragment>;
      })}
    </>
  );
}

const VerifiedTick = () => (
  <svg viewBox="0 0 24 24" aria-label="Verified" className="pgv-tick">
    <path
      d="M12 1.8l2.5 1.7 3-.2 1.2 2.8 2.7 1.4-.4 3 1.3 2.7-2 2.3-.3 3-3 .8-1.8 2.4-2.8-1.1-2.8 1.1-1.8-2.4-3-.8-.3-3-2-2.3 1.3-2.7-.4-3 2.7-1.4 1.2-2.8 3 .2z"
      fill="#2f8bff"
    />
    <path d="M7.8 12.3l3 3 5.6-6" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// ---- Video quality (YouTube jaisa) ----
type QualityMode = 'auto' | 'high' | 'saver' | 'fixed';
type QualitySource = { h: number; url: string };

/** Video ke saare available resolutions (upar se neeche). Original hamesha shamil. */
function getQualitySources(v: { video_url: string } & Record<string, unknown>, originalH: number): QualitySource[] {
  const list: QualitySource[] = [];
  const raw = (v as Record<string, unknown>).quality_urls;
  if (raw && typeof raw === 'object') {
    for (const [k, url] of Object.entries(raw as Record<string, unknown>)) {
      const h = parseInt(k, 10);
      if (h > 0 && typeof url === 'string' && url && url !== v.video_url) list.push({ h, url });
    }
  }
  const origH = originalH || (list.length ? Math.max(...list.map((q) => q.h)) + 1 : 0);
  list.push({ h: origH, url: v.video_url });
  const seen = new Set<number>();
  return list.sort((a, b) => b.h - a.h).filter((q) => (seen.has(q.h) ? false : (seen.add(q.h), true)));
}

/** Auto: phone ke network ke hisaab se sabse sahi quality. */
function autoQualityCap(): number {
  const c = (navigator as Navigator & { connection?: { effectiveType?: string; downlink?: number; saveData?: boolean } }).connection;
  if (!c) return 720;
  if (c.saveData) return 360;
  if (c.effectiveType === '4g') return (c.downlink ?? 0) >= 5 ? 1080 : 720;
  if (c.effectiveType === '3g') return 480;
  return 360;
}

function pickQuality(sources: QualitySource[], mode: QualityMode, res: number | null): QualitySource {
  if (mode === 'fixed' && res != null) return sources.find((q) => q.h === res) || sources[0];
  if (mode === 'high') return sources[0];
  if (mode === 'saver') return sources[sources.length - 1];
  const cap = autoQualityCap();
  return sources.find((q) => q.h <= cap) || sources[sources.length - 1];
}

const qLabel = (h: number) => (h > 0 ? `${h}p` : 'Original');

type FsBridge = { setVideoFullscreen?: (on: boolean) => void };
const nativeFs = (): FsBridge | undefined =>
  typeof window !== 'undefined' ? (window as unknown as { AndroidStatusBar?: FsBridge }).AndroidStatusBar : undefined;

const WatchVideoPage: React.FC = () => {
  const { videoId } = useParams<{ videoId: string }>();
  const [videoSearchParams] = useSearchParams();
  const highlightCommentId = videoSearchParams.get('comment');
  const navigate = useNavigate();
  const location = useLocation();
  const goBack = useGoBack('/videos');
  // Fullscreen ek history step hai: back dabane par pehle fullscreen band hota hai, page nahi.
  const isFs = !!(location.state as { pgvFs?: boolean } | null)?.pgvFs;
  const [fsRotate, setFsRotate] = useState(false);
  const { user } = useAuth();

  // List se aaya video cache me hota hai -> page turant khulta hai, data peeche se refresh.
  // Mini box se khula ho to wahi chalta video element yahan aata hai — bina ruke.
  const [adoptFrom] = useState(() => {
    const m = getMiniPlayer();
    return m && m.video.id === videoId ? m.video : null;
  });
  const [video, setVideo] = useState<AppVideo | null>(() => adoptFrom || peekVideo(videoId));
  const [loading, setLoading] = useState(() => !adoptFrom && !peekVideo(videoId));
  const slotRef = useRef<HTMLDivElement | null>(null);
  const adoptedElRef = useRef<HTMLVideoElement | null>(null);
  const [related, setRelated] = useState<AppVideo[]>(() => peekVideosFeed().filter((r) => r.id !== videoId));
  const [comments, setComments] = useState<AppVideoComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [posting, setPosting] = useState(false);
  const [commentsSort, setCommentsSort] = useState<'top' | 'newest'>('newest');

  // Engagement states
  const [liked, setLiked] = useState(false);
  const [disliked, setDisliked] = useState(false);
  const [likesCount, setLikesCount] = useState(0);
  const [isSaved, setIsSaved] = useState(false);
  // Report — reels/post jaisa: problem chuno, phir bhejo
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reporting, setReporting] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // Channel & follow state (real Follow system linked to Supabase follows table)
  const [isFollowing, setIsFollowing] = useState(false);
  const [isRequested, setIsRequested] = useState(false);
  const [followersCount, setFollowersCount] = useState(0);
  const [togglingFollow, setTogglingFollow] = useState(false);

  // Sheets & modals
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [descSheetOpen, setDescSheetOpen] = useState(false);
  const [commentsSheetOpen, setCommentsSheetOpen] = useState(!!highlightCommentId);
  const [commentLikes, setCommentLikes] = useState<Record<string, CommentLikeState>>({});
  const [commentLikeBusy, setCommentLikeBusy] = useState<Record<string, boolean>>({});

  // 3-dots action menu for recommended video
  const [recommendedMenuVideo, setRecommendedMenuVideo] = useState<AppVideo | null>(null);

  // Player settings (YouTube jaisa gear): Quality for current video
  const [playerMenuOpen, setPlayerMenuOpen] = useState(false);
  const [qualityView, setQualityView] = useState<null | 'main' | 'advanced'>(null);
  const [qualityMode, setQualityMode] = useState<QualityMode>('auto');
  const [qualityRes, setQualityRes] = useState<number | null>(null);
  const [nativeHeight, setNativeHeight] = useState(0);
  const appliedSrcRef = useRef<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  const qualitySources = useMemo(
    () => (video ? getQualitySources(video as unknown as { video_url: string } & Record<string, unknown>, nativeHeight) : []),
    [video, nativeHeight],
  );
  const currentQuality = qualitySources.length ? pickQuality(qualitySources, qualityMode, qualityRes) : null;

  // Naya video khule to quality wapas Auto (YouTube: selection sirf current video ke liye).
  useEffect(() => {
    setQualityMode('auto');
    setQualityRes(null);
    setNativeHeight(0);
    appliedSrcRef.current = video?.video_url || null;
  }, [video?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Quality badalte hi usi second se, bina ruke, naya source chalao.
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !currentQuality) return;
    if (appliedSrcRef.current === currentQuality.url) return;
    const t = el.currentTime || 0;
    const wasPlaying = !el.paused;
    appliedSrcRef.current = currentQuality.url;
    const onMeta = () => {
      try { if (t > 0 && Number.isFinite(el.duration)) el.currentTime = Math.min(t, el.duration - 0.2); } catch { /* ignore */ }
      if (wasPlaying) void el.play().catch(() => {});
    };
    el.addEventListener('loadedmetadata', onMeta, { once: true });
    el.src = currentQuality.url;
    el.load();
  }, [currentQuality?.url]); // eslint-disable-line react-hooks/exhaustive-deps
  const rootRef = useRef<HTMLDivElement | null>(null);
  // Mini player handoff ke liye: page band hote waqt bhi video element aur data mile.
  const keepElRef = useRef<HTMLVideoElement | null>(null);
  const videoDataRef = useRef<AppVideo | null>(null);
  const startAtAppliedRef = useRef<string | null>(null);
  const swipeRef = useRef<{
    x0: number; y0: number; dy: number; active: boolean; on: boolean;
    p: number; tx: number; ty: number; s: number; span: number; lastY: number; lastT: number; vy: number; busy: boolean;
  }>({ x0: 0, y0: 0, dy: 0, active: false, on: false, p: 0, tx: 0, ty: 0, s: 1, span: 1, lastY: 0, lastT: 0, vy: 0, busy: false });
  const viewCountedRef = useRef<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const playerBoxRef = useRef<HTMLDivElement | null>(null);

  // Custom player controls (new design)
  const [playing, setPlaying] = useState(false);
  const [playerTime, setPlayerTime] = useState(0);
  const [playerDuration, setPlayerDuration] = useState(0);
  const [seekFx, setSeekFx] = useState<{ side: -1 | 1; secs: number; key: number } | null>(null);
  const tapRef = useRef<{ t: number; pending: -1 | 0 | 1; seeking: -1 | 0 | 1; timer?: number; fxTimer?: number }>({
    t: 0,
    pending: 0,
    seeking: 0,
  });
  // YouTube jaisa: fullscreen me controls 2 sec baad chhup jaate hain, tap se wapas.
  const [ctlVisible, setCtlVisible] = useState(true);
  const [ctlPoke, setCtlPoke] = useState(0);
  // Progress bar ko ungli se aage/peeche ghasitna (scrub)
  const [scrubPct, setScrubPct] = useState<number | null>(null);
  const scrubRef = useRef<{ wasPlaying: boolean; raf: number; target: number }>({ wasPlaying: false, raf: 0, target: 0 });
  // Fullscreen me do ungli failane par video poori screen bhar de (zoom to fill)
  const [fsFill, setFsFill] = useState(false);
  const [fillHint, setFillHint] = useState<{ text: string; key: number } | null>(null);
  const pinchRef = useRef<{ d0: number; done: boolean; until: number; hintTimer?: number }>({ d0: 0, done: false, until: 0 });
  const [likeFx, setLikeFx] = useState(0);
  const [dislikeFx, setDislikeFx] = useState(0);

  const load = useCallback(async () => {
    if (!videoId) return;
    const cached = peekVideo(videoId);
    if (cached) {
      setVideo(cached);
      setLiked(!!cached.is_liked);
      setLikesCount(cached.likes_count || 0);
      setIsSaved(isVideoSavedLocal(cached.id));
      const feedNow = peekVideosFeed();
      if (feedNow.length) setRelated(feedNow.filter((r) => r.id !== cached.id));
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const fresh = await getVideoById(videoId);
      const v = fresh;
      setVideo(v);

      if (v) {
        setLiked(!!v.is_liked);
        setLikesCount(v.likes_count || 0);
        setIsSaved(isVideoSavedLocal(v.id));

        // Load comments, channel follower count, follow status, and related feed
        const [cs, feed, count, followStatus] = await Promise.all([
          getVideoComments(v.id),
          getVideosFeed(35, 0),
          getFollowersCount(v.user_id).catch(() => 0),
          user ? getFollowStatus(user.id, v.user_id).catch(() => null) : Promise.resolve(null),
        ]);

        setComments(cs);
        setRelated(feed.filter((r) => r.id !== v.id));
        setFollowersCount(count);
        setIsFollowing(followStatus === 'accepted');
        setIsRequested(followStatus === 'pending');
      }
    } catch (e) {
      console.error('watch load failed', e);
    } finally {
      setLoading(false);
    }
  }, [videoId, user]);

  useEffect(() => {
    load();
    // Scroll container to top when switching videos
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [load]);

  videoDataRef.current = video;

  // Watch page khulte hi mini player band (wahi video yahan bada chalega).
  // Doosra video chal raha ho to mini band; wahi video ho to bada player chalu hote hi band hoga.
  useEffect(() => {
    const m = getMiniPlayer();
    if (m && m.video.id !== videoId) closeMiniPlayer();
  }, [videoId]);

  // Mini box ka chalta element isi pal player me lagao (same task => browser pause nahi karta).
  useLayoutEffect(() => {
    if (!adoptFrom) return;
    const slot = slotRef.current;
    const el = slot ? takeMiniElement(adoptFrom.id) : null;
    if (!slot || !el) return;
    slot.appendChild(el);
    adoptedElRef.current = el;
    videoRef.current = el;
    keepElRef.current = el;
    if (el.paused && !el.ended) void el.play().catch(() => {});
    const onPlay = () => setPlaying(true);
    const onStop = () => setPlaying(false);
    const onTime = () => setPlayerTime(el.currentTime);
    const onMeta = () => setPlayerDuration(el.duration || 0);
    setPlaying(!el.paused && !el.ended);
    setPlayerTime(el.currentTime);
    setPlayerDuration(el.duration || 0);
    el.addEventListener('play', onPlay);
    el.addEventListener('playing', onPlay);
    el.addEventListener('pause', onStop);
    el.addEventListener('ended', onStop);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('loadedmetadata', onMeta);
    el.addEventListener('durationchange', onMeta);
    return () => {
      el.removeEventListener('play', onPlay);
      el.removeEventListener('playing', onPlay);
      el.removeEventListener('pause', onStop);
      el.removeEventListener('ended', onStop);
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('durationchange', onMeta);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Page par hi doosra video khola to purana (mini se aaya) element band.
  const useAdopted = !!adoptFrom && video?.id === adoptFrom.id && !!(adoptedElRef.current || getMiniPlayer());
  useEffect(() => {
    const el = adoptedElRef.current;
    if (el && adoptFrom && videoId !== adoptFrom.id) {
      adoptedElRef.current = null;
      if (keepElRef.current === el) keepElRef.current = null;
      disposeVideoElement(el);
    }
  }, [videoId, adoptFrom]);

  // YouTube jaisa: chalte video ke saath page chhoda to video neeche mini player me chalta rahe.
  useLayoutEffect(() => {
    return () => {
      const el = keepElRef.current;
      const v = videoDataRef.current;
      if (!el || !v || el.paused || el.ended) return;
      openMiniPlayer(v, el);
    };
  }, []);

  // View count once after brief watching
  useEffect(() => {
    if (!video || viewCountedRef.current === video.id) return;
    const t = setTimeout(() => {
      viewCountedRef.current = video.id;
      setVideo((prev) => (prev ? { ...prev, views_count: prev.views_count + 1 } : prev));
      recordVideoView(video.id).catch(() => {});
    }, 2000);
    return () => clearTimeout(t);
  }, [video]);

  // Like button handling
  const handleLike = async () => {
    if (!user || !video) {
      toast.error('Like karne ke liye login karein');
      return;
    }
    const was = liked;
    setLiked(!was);
    if (disliked) setDisliked(false);
    setLikesCount((c) => (was ? Math.max(0, c - 1) : c + 1));
    try {
      await toggleVideoLike(video.id, user.id, was);
      if (!was && video.user_id && video.user_id !== user.id) {
        createNotification(video.user_id, 'video_like', user.id, video.id).catch(() => {});
      }
    } catch {
      setLiked(was);
      setLikesCount((c) => (was ? c + 1 : Math.max(0, c - 1)));
      toast.error('Like save nahi hua');
    }
  };

  const handleDislike = () => {
    if (!user) {
      toast.error('Login karein');
      return;
    }
    if (!disliked && liked) {
      handleLike();
    }
    setDisliked((d) => !d);
  };

  // Follow / Unfollow creator toggle (stores in database, adds to followers list)
  const handleFollowToggle = async () => {
    if (!user || !video) {
      toast.error('Follow karne ke liye login karein');
      return;
    }
    if (user.id === video.user_id) {
      toast.info('Yeh aapka hi account hai');
      return;
    }

    setTogglingFollow(true);
    const wasFollowing = isFollowing || isRequested;
    const willFollow = !wasFollowing;

    if (willFollow) {
      const isPrivate = !!video.profile?.is_private;
      if (isPrivate) {
        setIsRequested(true);
        setIsFollowing(false);
      } else {
        setIsFollowing(true);
        setIsRequested(false);
        setFollowersCount((c) => c + 1);
      }
    } else {
      setIsFollowing(false);
      setIsRequested(false);
      setFollowersCount((c) => Math.max(0, c - 1));
    }

    try {
      if (willFollow) {
        const isPrivate = !!video.profile?.is_private;
        await followUser(video.user_id, isPrivate);
        if (isPrivate) {
          await createNotification(video.user_id, 'follow_request', user.id).catch(() => {});
          toast.success('Follow request sent');
        } else {
          await createNotification(video.user_id, 'follow', user.id).catch(() => {});
          toast.success(`@${video.profile?.username || 'user'} को फॉलो किया`);
        }
      } else {
        await unfollowUser(video.user_id, user.id);
        toast.info(`@${video.profile?.username || 'user'} को अनफॉलो किया`);
      }
    } catch {
      setIsFollowing(wasFollowing);
      setIsRequested(false);
      setFollowersCount((c) => (wasFollowing ? c + 1 : Math.max(0, c - 1)));
      toast.error('Action failed, please try again');
    } finally {
      setTogglingFollow(false);
    }
  };

  // Video download
  const handleDownload = async () => {
    if (!video) return;
    setDownloading(true);
    toast.info('Video download shuru ho raha hai...');
    try {
      const cleanTitle = (video.title || 'video').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 30);
      const res = await fetch(video.video_url);
      if (!res.ok) throw new Error('Fetch failed');
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `${cleanTitle}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
      toast.success('Video device me download ho gaya! 📥');
    } catch {
      // Fallback direct link download
      const a = document.createElement('a');
      a.href = video.video_url;
      a.target = '_blank';
      a.download = 'video.mp4';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      toast.success('Download link open ho gaya');
    } finally {
      setDownloading(false);
    }
  };

  // Save to Watch Later
  const handleSaveToggle = () => {
    if (!video) return;
    const nowSaved = toggleSaveVideoLocal(video.id);
    setIsSaved(nowSaved);
    if (nowSaved) {
      toast.success('Saved to Watch Later playlist 📁');
    } else {
      toast.info('Removed from Watch Later');
    }
  };

  // Fullscreen: app me phone landscape me ghoomta hai (YouTube jaisa); website par browser fullscreen + landscape.
  useEffect(() => {
    if (!isFs) return;
    const bridge = nativeFs();
    let cancelled = false;
    if (bridge?.setVideoFullscreen) {
      bridge.setVideoFullscreen(true);
    } else {
      const docEl = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
      const lock = async () => {
        try {
          if (!document.fullscreenElement && docEl.requestFullscreen) await docEl.requestFullscreen();
        } catch { /* ignore */ }
        try {
          const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
          if (o?.lock) {
            await o.lock('landscape');
            return;
          }
        } catch { /* ignore */ }
        if (!cancelled) setFsRotate(window.innerHeight > window.innerWidth);
      };
      void lock();
    }
    return () => {
      cancelled = true;
      setFsRotate(false);
      if (bridge?.setVideoFullscreen) {
        bridge.setVideoFullscreen(false);
      } else {
        try { (screen.orientation as ScreenOrientation & { unlock?: () => void })?.unlock?.(); } catch { /* ignore */ }
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      }
    };
  }, [isFs]);

  // Fullscreen badalte hi controls dikhao; bahar aate hi zoom reset.
  useEffect(() => {
    setCtlVisible(true);
    setCtlPoke((n) => n + 1);
    if (!isFs) setFsFill(false);
  }, [isFs]);

  // Fullscreen me video chal raha ho to 2 sec baad controls gayab.
  useEffect(() => {
    if (!playing || !ctlVisible || scrubPct !== null) return;
    const t = window.setTimeout(() => setCtlVisible(false), 2000);
    return () => window.clearTimeout(t);
  }, [playing, ctlVisible, scrubPct, ctlPoke]);

  // Browser ka fullscreen Esc/back se band ho to player bhi chhota ho jaye.
  useEffect(() => {
    if (!isFs || nativeFs()?.setVideoFullscreen) return;
    let wasFs = false;
    const onChange = () => {
      if (document.fullscreenElement) wasFs = true;
      else if (wasFs) navigate(-1);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [isFs, navigate]);

  // Comment submission
  const handleComment = async () => {
    if (!video || !commentText.trim()) return;
    if (!user) {
      toast.error('Comment karne ke liye login karein');
      return;
    }
    setPosting(true);
    try {
      await addVideoComment(video.id, commentText.trim());
      if (video.user_id && video.user_id !== user.id) {
        createNotification(video.user_id, 'video_comment', user.id, video.id, undefined, commentText.trim().slice(0, 120)).catch(() => {});
      }
      setCommentText('');
      const updated = await getVideoComments(video.id);
      setComments(updated);
      const text = commentText.trim();
      if (text) {
        void notifyMentions({
          text,
          actorId: user.id,
          kind: 'video',
          contentId: video.id,
          skipUserIds: [video.user_id],
        });
      }
      toast.success('Comment post ho gaya!');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Comment post nahi hua');
    } finally {
      setPosting(false);
    }
  };

  const handleDelete = async () => {
    if (!video) return;
    try {
      await deleteVideo(video.id);
      toast.success('Video delete ho gaya');
      navigate('/videos', { replace: true });
    } catch {
      toast.error('Delete nahi hua');
    }
  };

  // Comment like count + mera like
  useEffect(() => {
    if (!comments.length) return;
    let live = true;
    getCommentLikeStates('video', comments.map(c => c.id), user?.id)
      .then(map => { if (live) setCommentLikes(map); })
      .catch(() => {});
    return () => { live = false; };
  }, [comments, user?.id]);

  const handleLikeComment = async (comment: AppVideoComment) => {
    if (!user || !video) return;
    setCommentLikeBusy(prev => ({ ...prev, [comment.id]: true }));
    try {
      const { liked } = await toggleCommentLike('video', comment.id, comment.user_id, {
        contentId: video.id,
        actorId: user.id,
        commentPreview: comment.content,
      });
      setCommentLikes(prev => {
        const cur = prev[comment.id] || { count: 0, mine: false };
        return { ...prev, [comment.id]: { count: Math.max(0, cur.count + (liked ? 1 : -1)), mine: liked } };
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Like nahi hua');
    } finally {
      setCommentLikeBusy(prev => ({ ...prev, [comment.id]: false }));
    }
  };

  // Sorted comments
  // Notification se aaye to liked/mentioned comment tak scroll
  useEffect(() => {
    if (!highlightCommentId || !commentsSheetOpen) return;
    const t = setTimeout(() => {
      document.getElementById(`comment-${highlightCommentId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 300);
    return () => clearTimeout(t);
  }, [highlightCommentId, commentsSheetOpen, comments]);

  const displayedComments = useMemo(() => {
    if (commentsSort === 'top') {
      return [...comments];
    }
    return [...comments];
  }, [comments, commentsSort]);

  if (!loading && !video) {
    return (
      <div className="pgv fixed inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
        <Lock className="w-10 h-10" style={{ color: 'var(--sub)' }} />
        <p className="text-sm font-semibold">यह video उपलब्ध नहीं है या private है।</p>
        <button onClick={goBack} className="text-xs font-bold" style={{ color: '#c4b5fd' }}>
          वीडियो पर वापस जाएं
        </button>
      </div>
    );
  }

  if (!video) {
    return (
      <div className="pgv fixed inset-0 flex flex-col">
        <div className="pgv-player w-full">
          <button onClick={goBack} className="pgv-back pgv-glass" aria-label="वापस">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="pgv-big pgv-glass">
            <Loader2 className="w-7 h-7 animate-spin" />
          </div>
        </div>
      </div>
    );
  }

  const isOwner = user?.id === video.user_id;
  const authorName = video.profile?.username || 'user';
  const authorFullName = video.profile?.full_name || authorName;
  const authorAvatar = video.profile?.avatar_url;
  const topComment = comments[0];
  const progressPct = playerDuration > 0 ? Math.min(100, (playerTime / playerDuration) * 100) : 0;

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  };

  const toggleFullscreen = () => {
    if (isFs) navigate(-1);
    else navigate(`${location.pathname}${location.search}`, { state: { ...((location.state as object) || {}), pgvFs: true } });
  };

  const pokeControls = () => {
    setCtlVisible(true);
    setCtlPoke((n) => n + 1);
  };

  // Single tap: fullscreen me controls chhupe hon to sirf dikhao, warna play/pause.
  const singleTap = () => {
    if (!ctlVisible) {
      pokeControls();
      return;
    }
    togglePlay();
    pokeControls();
  };

  // YouTube jaisa: right side double tap = 10 sec aage, left side = 10 sec peeche. Beech me tap = play/pause.
  const seekBy = (side: -1 | 1) => {
    const el = videoRef.current;
    if (!el) return;
    const dur = Number.isFinite(el.duration) ? el.duration : playerDuration;
    el.currentTime = Math.max(0, Math.min(dur || el.currentTime + 10, el.currentTime + side * 10));
    setSeekFx((prev) => ({ side, secs: prev && prev.side === side ? prev.secs + 10 : 10, key: (prev?.key || 0) + 1 }));
    const s = tapRef.current;
    window.clearTimeout(s.fxTimer);
    s.fxTimer = window.setTimeout(() => setSeekFx(null), 750);
  };

  const onPlayerTap = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() < pinchRef.current.until) return;
    const box = e.currentTarget;
    const x = box.offsetWidth ? e.nativeEvent.offsetX / box.offsetWidth : 0.5;
    const side: -1 | 0 | 1 = x < 0.38 ? -1 : x > 0.62 ? 1 : 0;
    const s = tapRef.current;
    const now = Date.now();
    if (side && s.seeking === side && now - s.t < 700) {
      s.t = now;
      seekBy(side);
      return;
    }
    if (side && s.pending === side && now - s.t < 300) {
      window.clearTimeout(s.timer);
      s.pending = 0;
      s.seeking = side;
      s.t = now;
      seekBy(side);
      return;
    }
    window.clearTimeout(s.timer);
    s.t = now;
    s.seeking = 0;
    s.pending = side;
    if (!side) singleTap();
    else s.timer = window.setTimeout(() => { s.pending = 0; singleTap(); }, 260);
  };

  const touchDist = (t: React.TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

  const onPinchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!isFs || e.touches.length !== 2) return;
    pinchRef.current.d0 = touchDist(e.touches);
    pinchRef.current.done = false;
    pinchRef.current.until = Date.now() + 600;
  };

  const onPinchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const p = pinchRef.current;
    if (!isFs || e.touches.length !== 2 || !p.d0 || p.done) return;
    p.until = Date.now() + 600;
    const ratio = touchDist(e.touches) / p.d0;
    let next: boolean | null = null;
    if (ratio > 1.12) next = true;
    else if (ratio < 0.88) next = false;
    if (next === null) return;
    p.done = true;
    setFsFill(next);
    setFillHint((prev) => ({ text: next ? 'Zoomed to fill' : 'Original', key: (prev?.key || 0) + 1 }));
    window.clearTimeout(p.hintTimer);
    p.hintTimer = window.setTimeout(() => setFillHint(null), 1100);
  };

  // YouTube jaisa: player ungli ke saath chhota hota jata hai aur seedha mini box ki jagah pahunchta hai.
  // Peeche videos list pehle se bani rehti hai, isliye white screen nahi aati.
  const applySwipe = (p: number) => {
    const root = rootRef.current;
    const sw = swipeRef.current;
    if (!root) return;
    sw.p = p;
    const sc = 1 - p * (1 - sw.s);
    root.style.transform = `translate3d(${p * sw.tx}px,${p * sw.ty}px,0) scale(${sc})`;
    root.style.setProperty('--pgv-fade', String(Math.max(0, 1 - p * 1.8)));
    const box = playerBoxRef.current;
    if (box) box.style.borderRadius = `${(p * 14) / sc}px`;
  };

  const resetSwipe = () => {
    const root = rootRef.current;
    if (root) {
      root.classList.remove('pgv-drag', 'pgv-swipe');
      root.style.transform = '';
      root.style.removeProperty('--pgv-fade');
    }
    if (playerBoxRef.current) playerBoxRef.current.style.borderRadius = '';
  };

  const onSwipeStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const sw = swipeRef.current;
    sw.active = !isFs && !sw.busy && e.touches.length === 1;
    sw.on = false;
    sw.dy = 0;
    if (!sw.active) return;
    sw.x0 = e.touches[0].clientX;
    sw.y0 = e.touches[0].clientY;
    sw.lastY = sw.y0;
    sw.lastT = performance.now();
    sw.vy = 0;
  };

  const onSwipeMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const sw = swipeRef.current;
    if (!sw.active || e.touches.length !== 1) return;
    const y = e.touches[0].clientY;
    const dx = e.touches[0].clientX - sw.x0;
    const dy = y - sw.y0;
    if (!sw.on) {
      if (Math.abs(dy) < 8) return;
      if (dy < 0 || Math.abs(dx) > Math.abs(dy)) {
        sw.active = false;
        return;
      }
      const root = rootRef.current;
      const box = playerBoxRef.current;
      if (!root || !box) {
        sw.active = false;
        return;
      }
      // Mini box kahan aayega — wahi target
      const r = box.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const miniW = Math.min(vw * 0.46, 230);
      const miniH = (miniW * 9) / 16;
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;bottom:0;height:env(safe-area-inset-bottom,0px);visibility:hidden;pointer-events:none';
      document.body.appendChild(probe);
      const safeB = probe.getBoundingClientRect().height || 0;
      probe.remove();
      sw.s = miniW / Math.max(1, r.width);
      const targetX = vw - 12 - miniW;
      const targetY = vh - 84 - safeB - miniH;
      sw.tx = targetX - sw.s * r.left;
      sw.ty = targetY - sw.s * r.top;
      sw.span = Math.max(120, targetY - r.top);
      root.classList.remove('pgv-swipe');
      root.classList.add('pgv-drag');
      sw.on = true;
      sw.y0 = y; // jahan se khinchna shuru hua wahi zero
    }
    const now = performance.now();
    const dt = Math.max(1, now - sw.lastT);
    sw.vy = sw.vy * 0.6 + ((y - sw.lastY) / dt) * 0.4;
    sw.lastY = y;
    sw.lastT = now;
    sw.dy = Math.max(0, y - sw.y0);
    pinchRef.current.until = Date.now() + 500;
    applySwipe(Math.min(1, sw.dy / sw.span));
  };

  const onSwipeEnd = () => {
    const sw = swipeRef.current;
    if (!sw.on) {
      sw.active = false;
      return;
    }
    sw.on = false;
    sw.active = false;
    const root = rootRef.current;
    if (!root) return;
    const toMini = sw.p > 0.28 || (sw.vy > 0.6 && sw.p > 0.05);
    const playing = !!videoRef.current && !videoRef.current.paused && !videoRef.current.ended;
    root.classList.add('pgv-swipe');
    if (toMini) {
      sw.busy = true;
      applySwipe(1);
      if (!playing) root.style.opacity = '0';
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        root.removeEventListener('transitionend', finish);
        if (playing) skipNextMiniAnim();
        goBack();
      };
      root.addEventListener('transitionend', finish);
      window.setTimeout(finish, 260);
    } else {
      applySwipe(0);
      window.setTimeout(() => {
        if (!swipeRef.current.on) resetSwipe();
      }, 230);
    }
  };

  const onPinchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) pinchRef.current.d0 = 0;
  };

  const renderTitle = (title: string) =>
    title.split(/(#[\p{L}\p{M}\p{N}_]+)/u).map((part, i) =>
      part.startsWith('#') && part.length > 1 ? (
        <span
          key={i}
          className="pgv-tag"
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/videos?q=${encodeURIComponent(part)}`);
          }}
        >
          {part}
        </span>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      ),
    );

  // Progress bar par ungli rakh ke ghasito: video ka scene saath-saath badalta hai.
  const scrubFrac = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    // Rotated fullscreen (90deg) me bar screen par upar-neeche hota hai.
    const f = isFs && fsRotate ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    return Math.max(0, Math.min(1, f));
  };

  const scrubSeek = (frac: number) => {
    const el = videoRef.current;
    const dur = el && Number.isFinite(el.duration) ? el.duration : playerDuration;
    if (!el || !dur) return;
    const sc = scrubRef.current;
    sc.target = frac * dur;
    if (sc.raf) return;
    sc.raf = window.requestAnimationFrame(() => {
      sc.raf = 0;
      const v = videoRef.current;
      if (!v) return;
      const fast = (v as HTMLVideoElement & { fastSeek?: (t: number) => void }).fastSeek;
      if (typeof fast === 'function') fast.call(v, sc.target);
      else v.currentTime = sc.target;
    });
  };

  const onScrubDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = videoRef.current;
    if (!el || !playerDuration) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    scrubRef.current.wasPlaying = !el.paused;
    el.pause();
    const f = scrubFrac(e);
    setScrubPct(f * 100);
    scrubSeek(f);
    pokeControls();
  };

  const onScrubMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubPct === null) return;
    const f = scrubFrac(e);
    setScrubPct(f * 100);
    scrubSeek(f);
  };

  const onScrubUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubPct === null) return;
    const el = videoRef.current;
    const sc = scrubRef.current;
    if (sc.raf) {
      window.cancelAnimationFrame(sc.raf);
      sc.raf = 0;
    }
    const f = e.type === 'pointercancel' ? scrubPct / 100 : scrubFrac(e);
    if (el && playerDuration) {
      el.currentTime = f * playerDuration;
      setPlayerTime(el.currentTime);
      if (sc.wasPlaying) void el.play().catch(() => {});
    }
    setScrubPct(null);
    pokeControls();
  };

  const onLikeClick = () => {
    if (!liked) setLikeFx((n) => n + 1);
    void handleLike();
  };

  const onDislikeClick = () => {
    setDislikeFx((n) => n + 1);
    handleDislike();
  };

  const PgAv = ({ src, name, cls = '' }: { src?: string | null; name?: string | null; cls?: string }) => (
    <div className={`pgv-av ${cls}`}>
      {src ? <img src={src} alt="" /> : (name || '?').slice(0, 2).toUpperCase()}
    </div>
  );

  return (
    <div ref={rootRef} className="pgv fixed inset-0 flex flex-col select-none overflow-hidden">
      {/* 1. VIDEO PLAYER */}
      <div
        ref={playerBoxRef}
        className={`pgv-player w-full ${isFs ? 'pgv-fs' : ''} ${isFs && fsRotate ? 'pgv-fs-rot' : ''} ${isFs && fsFill ? 'pgv-fill' : ''} ${!ctlVisible && scrubPct === null ? 'pgv-hidectl' : ''}`}
      >
        {useAdopted ? (
          <div ref={slotRef} style={{ display: 'contents' }} />
        ) : (
        <video
          ref={(el) => {
            videoRef.current = el;
            if (el) keepElRef.current = el;
          }}
          key={video.id}
          src={video.video_url}
          poster={video.thumbnail_url || undefined}
          autoPlay
          playsInline
          preload="auto"
          onPlay={() => setPlaying(true)}
          onPlaying={() => {
            const m = getMiniPlayer();
            if (m && m.video.id === video.id) closeMiniPlayer();
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(e) => setPlayerTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            setPlayerDuration(el.duration || 0);
            if (video && (el.currentSrc === video.video_url || el.src === video.video_url) && el.videoWidth && el.videoHeight) {
              setNativeHeight(Math.min(el.videoWidth, el.videoHeight));
            }
            // Mini player se khula ho to usi pal ke second se chalu.
            const m = getMiniPlayer();
            if (m && m.video.id === video.id && m.el.currentTime > 0) {
              startAtAppliedRef.current = video.id;
              el.currentTime = m.el.currentTime + 0.25;
            }
            const startAt = (location.state as { startAt?: number } | null)?.startAt;
            if (startAt && startAtAppliedRef.current !== video.id && Number.isFinite(el.duration) && startAt < el.duration) {
              startAtAppliedRef.current = video.id;
              el.currentTime = startAt;
            }
            // Doosri video khulte hi apne aap chalu.
            if (el.paused) void el.play().catch(() => {});
            setCtlVisible(true);
            setCtlPoke((n) => n + 1);
          }}
        />
        )}
        <div
          className="pgv-tap"
          onClick={onPlayerTap}
          onTouchStart={(e) => {
            onPinchStart(e);
            onSwipeStart(e);
          }}
          onTouchMove={(e) => {
            onPinchMove(e);
            onSwipeMove(e);
          }}
          onTouchEnd={(e) => {
            onPinchEnd(e);
            onSwipeEnd();
          }}
          onTouchCancel={(e) => {
            onPinchEnd(e);
            onSwipeEnd();
          }}
        />
        {fillHint && (
          <div key={fillHint.key} className="pgv-fillhint">
            {fillHint.text}
          </div>
        )}
        {seekFx && (
          <div key={seekFx.key} className={`pgv-seekfx ${seekFx.side < 0 ? 'l' : 'r'}`}>
            <b>{seekFx.side < 0 ? '◀◀' : '▶▶'}</b>
            <span>{seekFx.secs} seconds</span>
          </div>
        )}
        <div className={`pgv-big pgv-glass ${playing ? 'hide' : ''}`}>
          <Play className="w-7 h-7 fill-white" />
        </div>
        <div className="pgv-ctl">
          <span className="pgv-time">
            {formatDuration(Math.floor(scrubPct !== null ? (scrubPct / 100) * playerDuration : playerTime)) || '0:00'}
            {isFs && playerDuration > 0 ? ` / ${formatDuration(Math.floor(playerDuration))}` : ''}
          </span>
          <span className="sp" />
          <button onClick={toggleFullscreen} aria-label={isFs ? 'Exit fullscreen' : 'Fullscreen'}>
            {isFs ? <Minimize className="w-[22px] h-[22px]" /> : <Maximize className="w-[22px] h-[22px]" />}
          </button>
          <button onClick={() => { setQualityView(null); setPlayerMenuOpen(true); }} aria-label="Settings">
            <Settings className="w-[22px] h-[22px]" />
          </button>
        </div>
        <div
          className={`pgv-trk ${scrubPct !== null ? 'drag' : ''}`}
          onPointerDown={onScrubDown}
          onPointerMove={onScrubMove}
          onPointerUp={onScrubUp}
          onPointerCancel={onScrubUp}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="pgv-trkbar">
            <div className="pgv-trkfill" style={{ width: `${scrubPct ?? progressPct}%` }} />
          </div>
          {scrubPct !== null && playerDuration > 0 && (
            <span className="pgv-trktip" style={{ left: `${scrubPct}%` }}>
              {formatDuration(Math.floor((scrubPct / 100) * playerDuration)) || '0:00'}
            </span>
          )}
        </div>
      </div>

      {/* 2. SCROLLABLE DETAILS & UP NEXT FEED */}
      <div ref={scrollContainerRef} className="pgv-scroller flex-1 overflow-y-auto">
        <div key={video.id} className="pgv-main">
          <div className="pgv-trow" onClick={() => setDescSheetOpen(true)} role="button" tabIndex={0}>
            <h1>{renderTitle(video.title)}</h1>
          </div>
          <div className="pgv-meta">
            <Eye className="w-4 h-4" />
            <span>{formatVideoViews(video.views_count)} views</span>
            <span>•</span>
            <span>{timeAgoHi(video.created_at)}</span>
            {video.duration_sec && (
              <>
                <span>•</span>
                <span>{formatDuration(video.duration_sec)}</span>
              </>
            )}
            {video.visibility === 'private' && <span style={{ color: '#f87171', fontWeight: 600 }}>• Private</span>}
            <b onClick={() => setDescSheetOpen(true)}>…more</b>
          </div>

          {/* CREATOR ROW */}
          <div className="pgv-up">
            <Link to={`/profile/${video.user_id}`} className="flex items-center gap-3 min-w-0 flex-1">
              <StoryRing userId={video.user_id}><PgAv src={authorAvatar} name={authorName} /></StoryRing>
              <div className="pgv-txt">
                <b className="pgv-name">
                  <span>{authorFullName}</span>
                  {video.profile?.is_verified && <VerifiedTick />}
                </b>
                <span>
                  @{authorName}
                  {followersCount > 0 && ` • ${formatVideoViews(followersCount)} followers`}
                </span>
              </div>
            </Link>
            {!isOwner ? (
              <button
                onClick={handleFollowToggle}
                disabled={togglingFollow}
                className={`pgv-follow ${isFollowing || isRequested ? 'off' : ''}`}
              >
                {isFollowing ? (
                  <>
                    <UserCheck className="w-4 h-4" />
                    <span>Following</span>
                  </>
                ) : isRequested ? (
                  <span>Requested</span>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>Follow</span>
                  </>
                )}
              </button>
            ) : (
              <button onClick={handleDelete} className="pgv-trash" aria-label="Delete video" title="Delete video">
                <Trash2 className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* ACTION BAR */}
          <div className="pgv-acts">
            <div className="pgv-pill">
              <button
                key={`like-${likeFx}`}
                onClick={onLikeClick}
                className={`${liked ? 'on' : ''} ${likeFx ? 'pgv-pop' : ''}`}
              >
                <ThumbsUp className="w-5 h-5" />
                <span>{likesCount > 0 ? likesCount : 'Like'}</span>
                {liked && likeFx > 0 && (
                  <span className="pgv-burst">
                    {Array.from({ length: 8 }).map((_, k) => (
                      <b key={k} style={{ ['--a' as string]: `${k * 45}deg`, ['--c' as string]: k % 2 ? '#ec4899' : '#8b5cf6' }} />
                    ))}
                  </span>
                )}
              </button>
              <i className="dv" />
              <button
                key={`dis-${dislikeFx}`}
                onClick={onDislikeClick}
                className={`${disliked ? 'on' : ''} ${dislikeFx ? 'pgv-wig' : ''}`}
                aria-label="Dislike"
              >
                <ThumbsDown className="w-5 h-5" />
              </button>
            </div>

            <button onClick={() => setShareSheetOpen(true)} className="pgv-btn">
              <Share2 className="w-[18px] h-[18px]" />
              <span>Share</span>
            </button>

            <button onClick={handleDownload} disabled={downloading} className={`pgv-btn ${downloading ? 'busy' : ''}`}>
              {downloading ? <Loader2 className="w-[18px] h-[18px] animate-spin" /> : <Download className="w-[18px] h-[18px]" />}
              <span>{downloading ? 'Downloading...' : 'Download'}</span>
            </button>

            <button onClick={handleSaveToggle} className={`pgv-btn ${isSaved ? 'on' : ''}`}>
              {isSaved ? <BookmarkCheck className="w-[18px] h-[18px]" /> : <Bookmark className="w-[18px] h-[18px]" />}
              <span>{isSaved ? 'Saved' : 'Save'}</span>
            </button>


            <button
              onClick={() => {
                if (!user) { toast.error('Report karne ke liye login karein'); return; }
                setReportReason('');
                setReportOpen(true);
              }}
              className="pgv-btn"
            >
              <Flag className="w-[18px] h-[18px]" />
              <span>Report</span>
            </button>
          </div>

          {/* COMMENTS PREVIEW */}
          <div className="pgv-ccard" onClick={() => setCommentsSheetOpen(true)}>
            <div className="pgv-ch">
              <div>
                Comments<span>{comments.length}</span>
              </div>
              <ChevronDown className="w-5 h-5" />
            </div>
            {topComment ? (
              <div className="pgv-cp">
                <PgAv src={topComment.profile?.avatar_url} name={topComment.profile?.username} cls="xs" />
                <span>
                  <b>@{topComment.profile?.username}:</b> {topComment.content}
                </span>
              </div>
            ) : (
              <div className="pgv-cp z">
                <MessageCircle className="w-[18px] h-[18px]" />
                <span>Add a comment...</span>
              </div>
            )}
          </div>

          {/* RECOMMENDED */}
          <div className="pgv-rel">
            {related.length === 0 ? (
              <div className="text-center py-8 text-sm" style={{ color: 'var(--sub)' }}>
                Aur video upload hone par yahan show honge
              </div>
            ) : (
              related.map((r) => (
                <div key={r.id} className="pgv-rc" onClick={() => navigate(`/videos/${r.id}`)}>
                  <div className="pgv-th">
                    {r.thumbnail_url ? (
                      <img src={r.thumbnail_url} alt={r.title} loading="lazy" />
                    ) : (
                      <LazyVideoThumb url={r.video_url} alt={r.title} />
                    )}
                    {r.duration_sec && <div className="pgv-dur">{formatDuration(r.duration_sec)}</div>}
                    {r.visibility === 'private' && (
                      <div className="pgv-priv">
                        <Lock className="w-3 h-3" /> Private
                      </div>
                    )}
                  </div>
                  <div className="pgv-ri">
                    <Link to={`/profile/${r.user_id}`} onClick={(e) => e.stopPropagation()} className="shrink-0">
                      <StoryRing userId={r.user_id}><PgAv src={r.profile?.avatar_url} name={r.profile?.username} /></StoryRing>
                    </Link>
                    <div className="pgv-txt">
                      <div className="t">{r.title}</div>
                      <div className="u">
                        {r.profile?.full_name || r.profile?.username || 'user'} • {formatVideoViews(r.views_count)} views • {timeAgoHi(r.created_at)}
                      </div>
                    </div>
                    <button
                      className="pgv-dots"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRecommendedMenuVideo(r);
                      }}
                      aria-label="More options"
                    >
                      <MoreVertical className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* DESCRIPTION SHEET */}
      {descSheetOpen && (
        <>
          <div className="pgv-scrim" onClick={() => setDescSheetOpen(false)} />
          <div className="pgv-sheet" style={{ maxHeight: '80vh', overflowY: 'auto' }}>
            <div className="pgv-hd" />
            <div className="pgv-sh">
              <h3>Description</h3>
              <button className="pgv-x" onClick={() => setDescSheetOpen(false)} aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="pgv-stg">
              <div style={{ fontSize: 17, fontWeight: 700 }}>{renderTitle(video.title)}</div>
              <div className="pgv-tiles">
                <div className="pgv-tile">
                  <b>{formatVideoViews(video.views_count)}</b>
                  <span>Views</span>
                </div>
                <div className="pgv-tile">
                  <b>{formatVideoViews(likesCount)}</b>
                  <span>Likes</span>
                </div>
                <div className="pgv-tile">
                  <b>{new Date(video.created_at).toLocaleDateString('hi-IN', { day: 'numeric', month: 'short' })}</b>
                  <span>{new Date(video.created_at).getFullYear()}</span>
                </div>
              </div>
              <div className="pgv-dbox">{renderDescriptionWithLinks(video.description)}</div>
              <Link to={`/profile/${video.user_id}`} onClick={() => setDescSheetOpen(false)} className="pgv-ucard">
                <PgAv src={authorAvatar} name={authorName} />
                <div className="pgv-txt">
                  <b className="pgv-name">
                    <span>{authorFullName}</span>
                    {video.profile?.is_verified && <VerifiedTick />}
                  </b>
                  <span>
                    @{authorName} • {formatVideoViews(followersCount)} followers
                  </span>
                </div>
              </Link>
            </div>
          </div>
        </>
      )}

      {/* COMMENTS SHEET */}
      {commentsSheetOpen && (
        <>
          <div className="pgv-scrim" onClick={() => setCommentsSheetOpen(false)} />
          <div className="pgv-sheet pgv-csheet">
            <div className="pgv-hd" />
            <div className="pgv-sh">
              <h3>
                Comments <span>{comments.length}</span>
              </h3>
              <button className="pgv-sort" onClick={() => setCommentsSort((s) => (s === 'newest' ? 'top' : 'newest'))}>
                {commentsSort === 'newest' ? 'Newest' : 'Top'}
              </button>
              <button className="pgv-x" onClick={() => setCommentsSheetOpen(false)} aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="pgv-clist">
              {displayedComments.length === 0 ? (
                <div style={{ textAlign: 'center', color: 'var(--sub)', padding: '40px 0' }}>
                  अभी कोई comment नहीं है। पहला comment लिखें!
                </div>
              ) : (
                displayedComments.map((c) => (
                  <div key={c.id} id={`comment-${c.id}`} className={`pgv-cm ${highlightCommentId === c.id ? 'hl' : ''}`}>
                    <PgAv src={c.profile?.avatar_url} name={c.profile?.username} cls="s" />
                    <div className="pgv-cb">
                      <div className="pgv-cu">
                        @{c.profile?.username || 'user'}
                        <span>{timeAgoHi(c.created_at)}</span>
                      </div>
                      <div className="pgv-cx">{c.content}</div>
                      <div className="pgv-ca">
                        <button
                          type="button"
                          disabled={!!commentLikeBusy[c.id]}
                          onClick={() => void handleLikeComment(c)}
                          className={commentLikes[c.id]?.mine ? 'on' : ''}
                          aria-label={commentLikes[c.id]?.mine ? 'Comment like hatayein' : 'Comment like karein'}
                        >
                          <ThumbsUp className="w-4 h-4" />
                          {!!commentLikes[c.id]?.count && <span>{commentLikes[c.id]?.count}</span>}
                        </button>
                        <button onClick={() => setCommentText(`@${c.profile?.username} `)}>Reply</button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="pgv-cbot">
              <div className="pgv-emo">
                {['❤️', '🔥', '👏', '😂', '😍', '🙌', '💯'].map((emoji) => (
                  <button key={emoji} type="button" onClick={() => setCommentText((prev) => prev + emoji)}>
                    {emoji}
                  </button>
                ))}
              </div>
              <div className="pgv-inp">
                <PgAv src={user?.user_metadata?.avatar_url} name={user?.email || 'ME'} cls="s" />
                <input
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Add a comment..."
                  autoComplete="off"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleComment();
                  }}
                />
                <button
                  onClick={handleComment}
                  disabled={posting || !commentText.trim()}
                  className={`pgv-send ${commentText.trim() ? 'on' : ''}`}
                  aria-label="Send comment"
                >
                  {posting ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* 3-DOTS MENU */}
      {playerMenuOpen && (
        <>
          <div className="pgv-scrim" style={{ zIndex: 96 }} onClick={() => { setPlayerMenuOpen(false); setQualityView(null); }} />
          <div className="pgv-sheet" style={{ zIndex: 97 }}>
            <div className="pgv-hd" />
            {qualityView === null && (
              <>
                <div className="pgv-sh">
                  <h3 style={{ fontSize: 16 }}>Settings</h3>
                  <button className="pgv-x" onClick={() => setPlayerMenuOpen(false)} aria-label="Close">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="pgv-stg">
                  <button className="pgv-opt" onClick={() => setQualityView('main')}>
                    <Settings className="w-[22px] h-[22px]" />
                    <span style={{ flex: 1, textAlign: 'left' }}>Quality</span>
                    <span style={{ opacity: 0.6, fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {qualityMode === 'auto' ? 'Auto' : ''}{qualityMode === 'auto' ? ' (' : ''}{currentQuality ? qLabel(currentQuality.h) : ''}{qualityMode === 'auto' ? ')' : ''}
                      <ChevronRight className="w-4 h-4" />
                    </span>
                  </button>
                  <button
                    className="pgv-opt"
                    onClick={() => {
                      setPlayerMenuOpen(false);
                      setShareSheetOpen(true);
                    }}
                  >
                    <Share2 className="w-[22px] h-[22px]" />
                    <span>Share video</span>
                  </button>
                  <button
                    className="pgv-opt"
                    onClick={() => {
                      toggleSaveVideoLocal(video.id);
                      toast.success('Saved to Watch Later');
                      setPlayerMenuOpen(false);
                    }}
                  >
                    <Bookmark className="w-[22px] h-[22px]" />
                    <span>Save to Watch Later</span>
                  </button>
                </div>
              </>
            )}
            {qualityView === 'main' && (
              <>
                <div className="pgv-sh">
                  <h3 style={{ fontSize: 16 }}>
                    Quality for current video{currentQuality ? <span style={{ opacity: 0.6, fontWeight: 500 }}> • {qLabel(currentQuality.h)}</span> : null}
                  </h3>
                  <button className="pgv-x" onClick={() => setQualityView(null)} aria-label="Back">
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                </div>
                <div className="pgv-stg">
                  {([
                    ['auto', 'Auto (recommended)', 'Adjusts to give you the best experience for your conditions'],
                    ['high', 'Higher picture quality', 'Uses more data'],
                    ['saver', 'Data saver', 'Lower picture quality'],
                  ] as const).map(([mode, title, sub]) => (
                    <button
                      key={mode}
                      className="pgv-opt"
                      style={{ alignItems: 'flex-start' }}
                      onClick={() => {
                        setQualityMode(mode);
                        setQualityRes(null);
                        setPlayerMenuOpen(false);
                        setQualityView(null);
                      }}
                    >
                      <span style={{ width: 22, flexShrink: 0 }}>{qualityMode === mode && <Check className="w-[22px] h-[22px]" />}</span>
                      <span style={{ display: 'flex', flexDirection: 'column', textAlign: 'left' }}>
                        <span>{title}</span>
                        <small style={{ opacity: 0.6, fontWeight: 400 }}>{sub}</small>
                      </span>
                    </button>
                  ))}
                  <button className="pgv-opt" style={{ alignItems: 'flex-start' }} onClick={() => setQualityView('advanced')}>
                    <span style={{ width: 22, flexShrink: 0 }}>{qualityMode === 'fixed' && <Check className="w-[22px] h-[22px]" />}</span>
                    <span style={{ display: 'flex', flexDirection: 'column', textAlign: 'left' }}>
                      <span>Advanced</span>
                      <small style={{ opacity: 0.6, fontWeight: 400 }}>Select a specific resolution</small>
                    </span>
                  </button>
                </div>
                <p style={{ fontSize: 12.5, opacity: 0.65, padding: '6px 18px 14px' }}>
                  Ye selection sirf is video ke liye hai.
                </p>
              </>
            )}
            {qualityView === 'advanced' && (
              <>
                <div className="pgv-sh">
                  <h3 style={{ fontSize: 16 }}>Select a specific resolution</h3>
                  <button className="pgv-x" onClick={() => setQualityView('main')} aria-label="Back">
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                </div>
                <div className="pgv-stg">
                  {qualitySources.map((q) => (
                    <button
                      key={q.h + q.url}
                      className="pgv-opt"
                      onClick={() => {
                        setQualityMode('fixed');
                        setQualityRes(q.h);
                        setPlayerMenuOpen(false);
                        setQualityView(null);
                      }}
                    >
                      <span style={{ width: 22, flexShrink: 0 }}>
                        {qualityMode === 'fixed' && currentQuality?.h === q.h && <Check className="w-[22px] h-[22px]" />}
                      </span>
                      <span>{qLabel(q.h)}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}

      {recommendedMenuVideo && (
        <>
          <div className="pgv-scrim" onClick={() => setRecommendedMenuVideo(null)} />
          <div className="pgv-sheet">
            <div className="pgv-hd" />
            <div className="pgv-sh">
              <h3 style={{ fontSize: 16 }} className="truncate">
                {recommendedMenuVideo.title}
              </h3>
              <button className="pgv-x" onClick={() => setRecommendedMenuVideo(null)} aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="pgv-stg">
              <button
                className="pgv-opt"
                onClick={() => {
                  navigate(`/videos/${recommendedMenuVideo.id}`);
                  setRecommendedMenuVideo(null);
                }}
              >
                <Play className="w-[22px] h-[22px]" style={{ fill: '#8b5cf6' }} />
                <span>Play video</span>
              </button>
              <button
                className="pgv-opt"
                onClick={() => {
                  setRecommendedMenuVideo(null);
                  setShareSheetOpen(true);
                }}
              >
                <Share2 className="w-[22px] h-[22px]" />
                <span>Share video</span>
              </button>
              <button
                className="pgv-opt"
                onClick={() => {
                  toggleSaveVideoLocal(recommendedMenuVideo.id);
                  toast.success('Saved to Watch Later');
                  setRecommendedMenuVideo(null);
                }}
              >
                <Bookmark className="w-[22px] h-[22px]" />
                <span>Save to Watch Later</span>
              </button>
            </div>
          </div>
        </>
      )}

      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        {/* Video page z-index 55 par hai; popup uske upar rahe warna screen atak jaati hai */}
        <DialogContent className="max-w-sm z-[95]" overlayClassName="z-[94]">
          <DialogHeader>
            <DialogTitle>Report video</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">Is video me kya problem hai?</p>
          <div className="flex flex-col gap-2">
            {VIDEO_REPORT_REASONS.map(reason => (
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
            <Button
              variant="destructive"
              disabled={!reportReason || reporting}
              onClick={async () => {
                if (!reportReason || !video) return;
                setReporting(true);
                try {
                  await reportVideo(video, reportReason);
                  toast.success('Report bhej di gayi. Shukriya!');
                  setReportOpen(false);
                  setReportReason('');
                } catch {
                  toast.error('Report nahi bheji ja saki');
                } finally {
                  setReporting(false);
                }
              }}
            >
              {reporting ? 'Sending...' : 'Report'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 10. REELS-STYLE INSTAGRAM SHARE SHEET (for Videos!) */}
      <InstagramShareSheet
        open={shareSheetOpen}
        onClose={() => setShareSheetOpen(false)}
        url={`${window.location.origin}/videos/${video.id}`}
        title={`Video by @${authorName} on Pixelgram: ${video.title}`}
        mediaType="video"
        thumbnailUrl={video.thumbnail_url || undefined}
        contentId={video.id}
        ownerId={video.user_id}
        creatorUsername={authorName}
        snippet={video.title || null}
      />
    </div>
  );
};

export default WatchVideoPage;
