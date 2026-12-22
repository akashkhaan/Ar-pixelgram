import { readScreenCache, writeScreenCache } from '@/lib/screenCache';
import { SITE_ORIGIN } from '@/lib/shareLinks';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { refreshStoryUsers } from '@/hooks/useStoryUsers';
import MobileLayout from '@/components/layouts/MobileLayout';
import { useAuth } from '@/contexts/AuthContext';
import { withTimeout } from '@/lib/withTimeout';
import {
  getFeedStories, getAllPosts, createStory, deleteStory, resolveSharedStory,
  toggleStoryLike, isStoryLiked, getStoryViewers, recordStoryView, sendMessage, createNotification,
  type StoryViewer
} from '@/services/api';
import type { Story, Profile, Post } from '@/types/types';
import PostFeed from '@/components/feed/PostFeed';
import { setFeedMediaSuspended } from '@/components/feed/FeedPostCard';
import '@/components/feed/feed.css';
import PullToRefresh from '@/components/common/PullToRefresh';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { SHARE_LABEL, sharedStoryPath, type SharedStoryRef } from '@/lib/storyShare';
import { getSharedStoryVideoUrl } from '@/lib/sharedStoryMedia.mjs';
import SharedStoryVideo from '@/components/stories/SharedStoryVideo';
import { getStoryTapDirection, getStoryViewerLocation, readStoryViewerLocation, getStoryCloseTarget } from './storyNavigation';
import { useStatusBarOverlay } from '@/lib/statusBarOverlay';
import { Plus, X, MoreVertical, Trash2, Loader2, Share2, Heart, Send, Clock, Music2 } from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage } from '@/contexts/LanguageContext';
import MusicPickerSheet from '@/components/reels/MusicPickerSheet';
import MusicTrimmer from '@/components/reels/MusicTrimmer';
import type { MusicTrack } from '@/services/music';
import { composeMediaWithMusic } from '@/services/mediaComposer';
import { uploadMediaWithProgress } from '@/services/mediaUpload';
import { compressStoryVideo, supportsStoryVideoCompress } from '@/services/storyVideoCompress';
import GallerySheet from '@/components/reels/GallerySheet';
import { canUseInAppGallery } from '@/services/deviceGallery';
import { finishUpload, startUpload, updateUpload } from '@/services/uploadManager';
import StoryViewersSheet, { EyeIcon, HeartIcon, type ViewerFilter } from './StoryViewersSheet';
import StoryEditor from '@/components/stories/StoryEditor';
import StoryUploadBubbles from '@/components/stories/StoryUploadBubbles';
import StoryTextLayer from '@/components/stories/StoryTextLayer';
import { encodeStoryText, type StoryTextOverlay } from '@/lib/storyText';
import { savePersistentJob, deletePersistentJob, updatePersistentJobProgress, markJobActive, unmarkJobActive, markUploadActiveInSession, clearUploadActiveInSession } from '@/services/persistentUploadQueue';

function groupStoriesByUser(stories: Story[]): Record<string, { profile: Profile; stories: Story[] }> {
  const groups: Record<string, { profile: Profile; stories: Story[] }> = {};
  for (const story of stories) {
    if (!story.profile) continue;
    const uid = story.user_id;
    if (!groups[uid]) groups[uid] = { profile: story.profile, stories: [] };
    groups[uid].stories.push(story);
  }
  // Instagram jaisa: ek user ki stories purani se nayi chalti hain (jo pehle
  // upload hui wo pehle, jo last me upload hui wo last me), ulti nahi.
  for (const uid of Object.keys(groups)) {
    groups[uid].stories.sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
  }
  return groups;
}

// Pehle se load ki gayi story videos (GC na ho isliye yahan rakhi hain)
let storyVideoWarm: HTMLVideoElement[] = [];

const StoriesPage: React.FC = () => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const { userId: viewerUserId, index: storyIndex } = readStoryViewerLocation(location.search);
  // Pichhli baar ki stories aur post turant dikhao; naye peeche se aakar badal dete hain.
  const [cachedStories] = useState(() => readScreenCache<Story[]>(user ? `stories:${user.id}` : null));
  const [cachedPosts] = useState(() => readScreenCache<Post[]>(user ? `posts:${user.id}` : null));
  const [stories, setStories] = useState<Story[]>(cachedStories ?? []);
  const [loading, setLoading] = useState(!cachedStories);
  const [uploading, setUploading] = useState(false);
  // Story khuli ho to Android me time wali patti ke peeche tak full screen
  useStatusBarOverlay(!!viewerUserId);
  // Instagram jaisa auto-advance: story ka progress bar khud bharta hai aur
  // khatam hote hi agla story apne aap chal padta hai.
  const [storyProgress, setStoryProgress] = useState(0);
  const [videoDurationMs, setVideoDurationMs] = useState(0);
  const progressKeyRef = useRef<string | null>(null);
  const progressStartRef = useRef(0);
  const advanceGuardRef = useRef(0);
  const [showUpload, setShowUpload] = useState(false);
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<'image' | 'video'>('image');
  const [caption, setCaption] = useState('');
  const storyFileInputRef = useRef<HTMLInputElement>(null);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);
  const [trimTrack, setTrimTrack] = useState<MusicTrack | null>(null);
  const [storyTrack, setStoryTrack] = useState<MusicTrack | null>(null);
  const [musicStartMs, setMusicStartMs] = useState(0);
  // Trimmer me chuni hui gaane ki length (15/30/60 sec) — story utni der chalegi
  const [musicClipMs, setMusicClipMs] = useState(0);
  // Jis story ka photo/video sach me dikhne laga — tabhi timer chalu hota hai (black screen nahi)
  const [readyStoryId, setReadyStoryId] = useState<string | null>(null);
  // Instagram jaisa: khada video/photo poori screen; aada ya square ho to zoom nahi, poora dikhe
  const [storyFit, setStoryFit] = useState<Record<string, 'cover' | 'contain'>>({});
  const markStoryFit = (id: string, w: number, h: number) => {
    if (!(w > 0 && h > 0)) return;
    const f = w / h > 0.7 ? 'contain' : 'cover';
    setStoryFit(prev => (prev[id] === f ? prev : { ...prev, [id]: f }));
  };
  const progressReadyKeyRef = useRef<string | null>(null);
  const [muteOriginal, setMuteOriginal] = useState(true);
  const [likedMap, setLikedMap] = useState<Record<string, boolean>>({});
  const [replyText, setReplyText] = useState('');
  const [showReply, setShowReply] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [showViewers, setShowViewers] = useState(false);
  const [viewerFilter, setViewerFilter] = useState<ViewerFilter>('all');
  // storyId -> asli viewers (DB se). undefined = abhi load ho raha hai
  const [viewersMap, setViewersMap] = useState<Record<string, StoryViewer[] | undefined>>({});
  const [resolvedSharedMap, setResolvedSharedMap] = useState<Record<string, SharedStoryRef>>({});
  const videoViewerRef = useRef<HTMLVideoElement>(null);
  const storyAudioRef = useRef<HTMLAudioElement>(null);
  const [posts, setPosts] = useState<Post[]>(cachedPosts ?? []);
  const [postsLoading, setPostsLoading] = useState(!cachedPosts);
  const [postsPage, setPostsPage] = useState(0);
  const [hasMorePosts, setHasMorePosts] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const POSTS_PAGE_SIZE = 10;

  useEffect(() => {
    if (!user) return;
    withTimeout(getFeedStories(user.id), 20000)
      .then(s => { setStories(s); writeScreenCache(`stories:${user.id}`, s); })
      .catch((e) => { console.error('stories load failed', e); })
      .finally(() => { setLoading(false); });
  }, [user]);

  // Load posts feed (shown below the stories row)
  useEffect(() => {
    if (!user) return;
    setPostsLoading(!readScreenCache<Post[]>(`posts:${user.id}`));
    withTimeout(getAllPosts(0, POSTS_PAGE_SIZE, user.id), 20000)
      .then(p => { setPosts(p); setPostsPage(0); setHasMorePosts(p.length === POSTS_PAGE_SIZE); writeScreenCache(`posts:${user.id}`, p); })
      .catch(e => { console.error('posts load failed', e); })
      .finally(() => setPostsLoading(false));
  }, [user]);

  const loadMorePosts = async () => {
    if (!user || loadingMore || !hasMorePosts) return;
    setLoadingMore(true);
    try {
      const next = postsPage + 1;
      const more = await withTimeout(getAllPosts(next, POSTS_PAGE_SIZE, user.id), 20000);
      setPosts(prev => {
        const seen = new Set(prev.map(p => p.id));
        return [...prev, ...more.filter(p => !seen.has(p.id))];
      });
      setPostsPage(next);
      setHasMorePosts(more.length === POSTS_PAGE_SIZE);
    } catch (e) {
      console.error('load more posts failed', e);
    } finally {
      setLoadingMore(false);
    }
  };


  // Instagram jaisa pull-to-refresh — stories + posts dono dobara load
  const handleRefresh = async () => {
    if (!user) return;
    try {
      const [s, p] = await Promise.all([
        withTimeout(getFeedStories(user.id), 20000),
        withTimeout(getAllPosts(0, POSTS_PAGE_SIZE, user.id), 20000),
      ]);
      setStories(s);
      setPosts(p);
      setPostsPage(0);
      setHasMorePosts(p.length === POSTS_PAGE_SIZE);
    } catch (e) {
      console.error('refresh failed', e);
    }
  };

  // Record view when story is opened + load liked state
  useEffect(() => {
    if (!viewerUserId || !user || !currentStory) return;
    recordStoryView(currentStory.id, user.id).catch(() => {});
    isStoryLiked(currentStory.id, user.id).then(v => setLikedMap(m => ({ ...m, [currentStory.id]: v })));
  }, [viewerUserId, storyIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  // Story viewer khule to page scroll lock — pura screen sirf story dikhe
  useEffect(() => {
    if (!viewerUserId) return;
    const prevOverflow = document.body.style.overflow;
    const html = document.documentElement;
    const prevHtmlOs = html.style.overscrollBehaviorY;
    const prevBodyOs = document.body.style.overscrollBehaviorY;
    document.body.style.overflow = 'hidden';
    // Story dekhte waqt neeche swipe karne par browser page refresh na kare
    html.style.overscrollBehaviorY = 'none';
    document.body.style.overscrollBehaviorY = 'none';
    return () => {
      document.body.style.overflow = prevOverflow;
      html.style.overscrollBehaviorY = prevHtmlOs;
      document.body.style.overscrollBehaviorY = prevBodyOs;
    };
  }, [viewerUserId]);

  const openViewersSheet = (filter: ViewerFilter = 'all') => {
    setViewerFilter(filter);
    setShowViewers(true);
  };

  const groups = groupStoriesByUser(stories);
  const groupKeys = Object.keys(groups);

  // The viewer is a real history step, not local state layered over the feed.
  const openViewer = (uid: string) => {
    navigate(getStoryViewerLocation(location, uid, 0));
  };
  const setStoryIndex = (index: number) => {
    if (!viewerUserId) return;
    navigate(getStoryViewerLocation(location, viewerUserId, index), { replace: true });
  };
  const stopViewerMedia = () => {
    storyAudioRef.current?.pause();
    if (storyAudioRef.current) storyAudioRef.current.currentTime = 0;
    videoViewerRef.current?.pause();
    progressKeyRef.current = null;
    setStoryProgress(0);
    setShowReply(false);
    setShowViewers(false);
  };
  const closeViewer = () => {
    stopViewerMedia();
    const target = getStoryCloseTarget(location, window.history.state?.idx ?? 0);
    if (target === -1) navigate(-1);
    else navigate(target, { replace: true });
  };
  const openFromViewer = (path: string) => {
    // Keep this story in history so Back from a profile/song/post restores it.
    stopViewerMedia();
    navigate(path);
  };
  useEffect(() => {
    setShowReply(false);
    setShowViewers(false);
    progressKeyRef.current = null;
    setStoryProgress(0);
  }, [location.key]);

  const viewerGroup = viewerUserId ? groups[viewerUserId] : null;
  const currentStory = viewerGroup?.stories[storyIndex];
  const isOwnGroup = !!user && viewerUserId === user.id;
  const currentShared = currentStory?.shared
    ? resolvedSharedMap[currentStory.id] || currentStory.shared
    : null;
  const currentSharedVideoUrl = getSharedStoryVideoUrl(currentShared);

  // Nayi aur purani shared stories dono me original video aur creator profile lao.
  useEffect(() => {
    const story = currentStory;
    if (!story?.shared || resolvedSharedMap[story.id]) return;
    let cancelled = false;
    void resolveSharedStory(story.shared).then((resolved) => {
      if (!cancelled) setResolvedSharedMap((previous) => ({ ...previous, [story.id]: resolved }));
    });
    return () => { cancelled = true; };
  }, [currentStory?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Apni story khuli ho to har story ke asli viewers + likes DB se load karo (koi fake data nahi)
  const loadOwnViewers = (ids: string[]) => {
    ids.forEach(id => {
      getStoryViewers(id)
        .then(list => list.filter(v => v.profile.user_id !== user?.id))
        .catch(() => [] as StoryViewer[])
        .then(list => setViewersMap(m => ({ ...m, [id]: list })));
    });
  };
  useEffect(() => {
    if (!isOwnGroup || !viewerGroup) return;
    loadOwnViewers(viewerGroup.stories.map(s => s.id));
  }, [isOwnGroup, viewerUserId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Sheet khulte hi current story ka data refresh
  useEffect(() => {
    if (showViewers && currentStory && isOwnGroup) loadOwnViewers([currentStory.id]);
  }, [showViewers]); // eslint-disable-line react-hooks/exhaustive-deps
  const ownViewers = currentStory ? viewersMap[currentStory.id] : undefined;
  const ownViewCount = ownViewers ? String(ownViewers.length) : '…';
  const ownLikeCount = ownViewers ? String(ownViewers.filter(v => v.liked).length) : '…';

  useEffect(() => {
    const a = storyAudioRef.current;
    if (!a) return;
    if (viewerUserId && currentStory?.music_preview_url && !currentSharedVideoUrl) {
      const startSec = (currentStory.music_start_ms || 0) / 1000;
      try { a.currentTime = startSec; } catch {}
      a.play().catch(() => {});
    } else {
      a.pause();
    }
  }, [viewerUserId, currentStory, storyIndex, currentSharedVideoUrl]);

  // Pause story audio when screen turns off or page loses focus
  useEffect(() => {
    const pauseStoryAudio = () => {
      storyAudioRef.current?.pause();
    };
    const handleVisibility = () => {
      if (document.hidden || document.visibilityState === 'hidden') {
        pauseStoryAudio();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', pauseStoryAudio);
    window.addEventListener('blur', pauseStoryAudio);
    return () => {
      pauseStoryAudio();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', pauseStoryAudio);
      window.removeEventListener('blur', pauseStoryAudio);
    };
  }, []);

  // Stories page se bahar nikalte hi audio/video band (back button se bhi)
  useEffect(() => {
    return () => {
      storyAudioRef.current?.pause();
      videoViewerRef.current?.pause();
    };
  }, []);

  const nextStory = () => {
    if (!viewerGroup || !viewerUserId) return;
    // Timer aur video ke end — dono ek saath aa sakte hain, isliye ek hi baar aage badho
    const now = Date.now();
    if (now - advanceGuardRef.current < 250) return;
    advanceGuardRef.current = now;
    setShowReply(false);
    if (storyIndex < viewerGroup.stories.length - 1) {
      setStoryIndex(storyIndex + 1);
    } else {
      const ci = groupKeys.indexOf(viewerUserId);
      if (ci < groupKeys.length - 1) {
        const nextUserId = groupKeys[ci + 1];
        if (nextUserId) navigate(getStoryViewerLocation(location, nextUserId, 0), { replace: true });
      }
      else closeViewer();
    }
  };

  const prevStory = () => {
    if (storyIndex > 0) { setStoryIndex(storyIndex - 1); setShowReply(false); }
  };

  // Instagram jaisa auto-advance: photo 5 second, video apni length tak;
  // progress bar usi speed se bharta hai, pura hone par agla story khud chalta hai.
  useEffect(() => {
    if (!viewerUserId || !currentStory) return;
    const key = `${viewerUserId}:${currentStory.id}`;
    if (progressKeyRef.current !== key) {
      progressKeyRef.current = key;
      progressStartRef.current = performance.now();
      progressReadyKeyRef.current = null;
      advanceGuardRef.current = 0;
      setVideoDurationMs(0);
      setStoryProgress(0);
    }
    // Purani share ka media resolve hone tak 5-second photo timer na chalao.
    if (currentStory.shared && !currentSharedVideoUrl && !resolvedSharedMap[currentStory.id]) return;
    const isVideo = !!currentSharedVideoUrl || (!!currentStory && (
      (currentStory as Story & { media_type?: string }).media_type === 'video' ||
      !!currentStory.image_url?.match(/\.(mp4|mov|webm|avi)(\?|$)/i)
    ));
    // Photo/video load hone se pehle timer na chalao — warna story black me hi nikal jati hai.
    if (currentStory.image_url && readyStoryId !== currentStory.id) return;
    if (progressReadyKeyRef.current !== key) {
      progressReadyKeyRef.current = key;
      progressStartRef.current = performance.now();
    }
    // Gaane wali photo story utni der chale jitna gaana chuna gaya (15/30/60 sec).
    const musicMs = currentStory.music_preview_url ? Number(currentStory.music_duration_ms) || 0 : 0;
    const photoDuration = musicMs > 0 ? Math.min(60000, Math.max(5000, musicMs)) : 5000;
    const duration = isVideo ? (videoDurationMs > 0 ? videoDurationMs : 15000) : photoDuration;
    let frame = 0;
    const tick = () => {
      const elapsed = performance.now() - progressStartRef.current;
      const ratio = Math.min(1, elapsed / duration);
      setStoryProgress(ratio);
      if (ratio >= 1) { nextStory(); return; }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [viewerUserId, storyIndex, currentStory?.id, currentShared, currentSharedVideoUrl, videoDurationMs, readyStoryId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Media kabhi load hi na ho (net/kharab file) to story atke nahi — 10 sec baad timer chala do.
  useEffect(() => {
    const id = currentStory?.id;
    if (!viewerUserId || !id || readyStoryId === id) return;
    const t = window.setTimeout(() => setReadyStoryId(id), 10000);
    return () => window.clearTimeout(t);
  }, [viewerUserId, currentStory?.id, readyStoryId]);

  // Stories ke photo pehle se download kar lo taaki kholte hi turant dikhe.
  useEffect(() => {
    const isVid = (u?: string | null) => !!u?.match(/\.(mp4|mov|webm|avi)(\?|$)/i);
    const urls: string[] = [];
    if (viewerGroup) viewerGroup.stories.forEach(st => { if (st.image_url && !isVid(st.image_url)) urls.push(st.image_url); });
    else groupKeys.slice(0, 8).forEach(k => { const u = groups[k]?.stories[0]?.image_url; if (u && !isVid(u)) urls.push(u); });
    urls.forEach(u => { const im = new Image(); im.decoding = 'async'; im.src = u; });
    // List par: pehle 3 logon ki pehli story video pehle se load, taaki ring dabate hi chale
    if (!viewerGroup) {
      storyVideoWarm.forEach(v => { v.removeAttribute('src'); v.load(); });
      storyVideoWarm = [];
      groupKeys.slice(0, 3).forEach(k => {
        const u = groups[k]?.stories[0]?.image_url;
        if (!u || !isVid(u)) return;
        const v = document.createElement('video');
        v.preload = 'auto'; v.muted = true; v.src = u; v.load();
        storyVideoWarm.push(v);
      });
    }
  }, [stories.length, viewerUserId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Agli story video ki shuruaat pehle se load, taaki tap karte hi chal jaye.
  useEffect(() => {
    if (!viewerGroup || !currentStory) return;
    const isVid = (u?: string | null) => !!u?.match(/\.(mp4|mov|webm|avi)(\?|$)/i);
    const idx = viewerGroup.stories.findIndex(st => st.id === currentStory.id);
    const next = viewerGroup.stories[idx + 1]?.image_url;
    if (!next || !isVid(next)) return;
    const v = document.createElement('video');
    v.preload = 'auto';
    v.muted = true;
    v.src = next;
    v.load();
    return () => { v.removeAttribute('src'); v.load(); };
  }, [viewerUserId, viewerGroup?.stories.length, currentStory?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLike = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user || !currentStory) return;
    const prev = likedMap[currentStory.id] ?? false;
    setLikedMap(m => ({ ...m, [currentStory.id]: !prev }));
    await toggleStoryLike(currentStory.id, user.id, prev);
    setStories(s => s.map(st => st.id === currentStory.id ? { ...st, likes_count: (st.likes_count || 0) + (prev ? -1 : 1) } : st));
    // Notify story owner on new like
    if (!prev && currentStory.user_id !== user.id) {
      createNotification(currentStory.user_id, 'story_like', user.id, currentStory.id).catch(() => {});
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || !user || !currentStory) return;
    setSendingReply(true);
    await sendMessage(currentStory.user_id, `↩️ Story reply: ${replyText.trim()}`);
    if (currentStory.user_id !== user.id) {
      createNotification(currentStory.user_id, 'story_reply', user.id, currentStory.id, undefined, replyText.trim().slice(0, 120)).catch(() => {});
    }
    toast.success('Reply भेजा गया!');
    setReplyText('');
    setShowReply(false);
    setSendingReply(false);
  };

  // 24h timer
  const getTimeLeft = (expiresAt: string) => {
    const diff = new Date(expiresAt).getTime() - Date.now();
    if (diff <= 0) return '0h';
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  };

  // Instagram jaisa: app ki apni gallery (phone ke system picker ka "Preparing your selected media" nahi aata)
  const [storyGalleryOpen, setStoryGalleryOpen] = useState(false);
  const openStoryPicker = () => {
    if (canUseInAppGallery()) {
      setStoryGalleryOpen(true);
      return;
    }
    storyFileInputRef.current?.click();
  };

  // Story gallery, editor ya story play ho rahi ho to feed ki post video ki awaaz na aaye
  const storyComposerOpen = storyGalleryOpen || showUpload || !!viewerUserId;
  useEffect(() => {
    setFeedMediaSuspended(storyComposerOpen);
  }, [storyComposerOpen]);
  useEffect(() => () => setFeedMediaSuspended(false), []);

  const handleMediaSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    acceptStoryFile(file);
  };

  const acceptStoryFile = (file: File, pickedType?: 'image' | 'video') => {
    const type: 'image' | 'video' = pickedType || (file.type.startsWith('video') || /\.(mp4|mov|webm|mkv|3gp|avi)$/i.test(file.name) ? 'video' : 'image');
    if (type === 'image' && file.size > 10 * 1024 * 1024) { toast.error('Image must be under 10MB'); return; }
    // App me video pehle chhota hota hai, isliye 1GB tak chalega; browser me purani 100MB limit
    const maxVideo = supportsStoryVideoCompress() ? 1024 * 1024 * 1024 : 100 * 1024 * 1024;
    if (type === 'video' && file.size > maxVideo) { toast.error(supportsStoryVideoCompress() ? 'Video must be under 1GB' : 'Video must be under 100MB'); return; }
    setMediaFile(file);
    setMediaType(type);
    setMediaPreview(URL.createObjectURL(file));
    setStoryTrack(null);
    setTrimTrack(null);
    setMusicStartMs(0);
    setShowUpload(true);
  };

  const closeStoryEditor = () => {
    setShowUpload(false);
    setMediaFile(null);
    setMediaPreview(null);
    setStoryTrack(null);
    setTrimTrack(null);
  };

  const handleUploadStory = async (overlays: StoryTextOverlay[] = []) => {
    if (!mediaFile || !user) return;
    const captionText = encodeStoryText(caption.trim() || null, overlays) || '';
    const uploadId = startUpload('story', 'Story upload', mediaPreview || undefined, mediaType);
    // Instagram jaisa: Post dabate hi screen band, upload peeche chalta rahe (upar % dikhta hai)
    setShowUpload(false);
    setMediaPreview(null);
    setCaption('');
    setUploading(true);
    const musicPayload = storyTrack
      ? {
          track_id: storyTrack.id,
          title: storyTrack.title,
          artist: storyTrack.artist,
          artwork_url: storyTrack.artwork,
          preview_url: storyTrack.previewUrl,
          start_ms: musicStartMs,
          duration_ms: musicClipMs || storyTrack.durationMs,
          mute_original: muteOriginal,
        }
      : null;
    // WhatsApp jaisa: video pehle phone par H.264 720p me chhoti, taaki sabke phone par turant chale
    let sourceFile: File = mediaFile;
    if (mediaType === 'video') {
      try {
        sourceFile = await compressStoryVideo(mediaFile, p => updateUpload(uploadId, p * 0.3));
      } catch {
        sourceFile = mediaFile;
      }
    }
    const uploadOffset = sourceFile !== mediaFile ? 30 : 0;
        // Refresh-proof: consistent storage path taaki refresh par 50% se aage resume ho, 1% se nahi
    const persistentJobId = `upload_story_${Date.now()}`;
    const extension = (sourceFile.name.split(".").pop() || (sourceFile.type.includes("image") ? "jpg" : "webm")).toLowerCase();
    const storagePath = `${user.id}/stories_${persistentJobId}.${extension}`;
    markJobActive(persistentJobId);
    markUploadActiveInSession(persistentJobId);
    void savePersistentJob({
      id: persistentJobId,
      kind: "story",
      label: "Story Upload",
      fileBlob: sourceFile,
      fileName: sourceFile.name,
      fileType: sourceFile.type,
      storagePath,
      userId: user.id,
      caption: captionText.trim() || null,
      musicPayload,
      progress: 0,
      status: "uploading",
      createdAt: Date.now(),
    });

    try {
      let fileToUpload = sourceFile;
      const url = await uploadMediaWithProgress("stories", fileToUpload, user.id, (progress) => {
        updateUpload(uploadId, uploadOffset + progress * (100 - uploadOffset) / 100);
        void updatePersistentJobProgress(persistentJobId, progress);
      }, storagePath);
      await createStory(url, captionText.trim() || null, musicPayload);
      await deletePersistentJob(persistentJobId);
      clearUploadActiveInSession(persistentJobId);
      const updated = await getFeedStories(user.id);
      setStories(updated);
      void refreshStoryUsers(user.id);
      setMediaFile(null);
      setStoryTrack(null);
      setMusicStartMs(0);
      setMuteOriginal(true);
      finishUpload(uploadId);
    } catch {
      await deletePersistentJob(persistentJobId);
      clearUploadActiveInSession(persistentJobId);
      toast.error("Failed to post story");
      finishUpload(uploadId, "Story upload fail hua");
    } finally {
      unmarkJobActive(persistentJobId);
      setUploading(false);
    }
  };

  const handleDeleteStory = async (storyId: string) => {
    await deleteStory(storyId);
    toast.success('Story deleted');
    setStories(prev => prev.filter(s => s.id !== storyId));
    closeViewer();
  };

  const currentIsVideo = currentStory && (
    (currentStory as Story & { media_type?: string }).media_type === 'video' ||
    currentStory.image_url?.match(/\.(mp4|mov|webm|avi)(\?|$)/i)
  );

  return (
    <MobileLayout autoHideNav stickyContent statusBarOverlay>
      <PullToRefresh onRefresh={handleRefresh} disabled={!!viewerUserId || showUpload}>
      <div className="page-transition">
        <div className="pgf">
          <div className="pgf-bg" />
          {/* Stories row */}
          <div className="pgf-stories">
            {/* Add story button */}
            <input
              ref={storyFileInputRef}
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={handleMediaSelect}
            />
            <GallerySheet
              fullscreen
              open={storyGalleryOpen}
              onClose={() => setStoryGalleryOpen(false)}
              onPick={(file, type) => { setStoryGalleryOpen(false); acceptStoryFile(file, type); }}
              onBrowseFiles={() => { setStoryGalleryOpen(false); storyFileInputRef.current?.click(); }}
            />
            <button type="button" onClick={openStoryPicker} className="pgf-ns own">
              <div className="pgf-ring">
                <Plus className="w-[22px] h-[22px]" strokeWidth={2.4} />
              </div>
              <span>{t('newStory')}</span>
            </button>

            <StoryUploadBubbles />

            {loading ? (
              <div className="flex items-center justify-center h-[50px] px-2">
                <Loader2 className="w-5 h-5 animate-spin text-primary" />
              </div>
            ) : groupKeys.map(uid => {
              const group = groups[uid];
              const p = group.profile;
              return (
                <button type="button" key={uid} onClick={() => openViewer(uid)} className="pgf-ns">
                  <div className="pgf-ring has">
                    {p.avatar_url ? (
                      <img src={p.avatar_url} alt={p.username} />
                    ) : (
                      p.username[0]?.toUpperCase()
                    )}
                  </div>
                  <span>{uid === user?.id ? 'You' : p.username}</span>
                </button>
              );
            })}
          </div>

          {/* Posts feed — below the stories row */}
          {postsLoading ? (
            <div className="pgf-state">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : posts.length === 0 ? (
            <div className="pgf-state">
              <span className="text-5xl mb-4">🖼️</span>
              <h3>अभी कोई पोस्ट नहीं</h3>
              <p className="text-sm">पहली पोस्ट अपलोड करें!</p>
            </div>
          ) : (
            <>
              <PostFeed posts={posts} />
              {hasMorePosts && (
                <div className="pgf-more">
                  <button type="button" onClick={loadMorePosts} disabled={loadingMore}>
                    {loadingMore ? <Loader2 className="w-4 h-4 animate-spin" /> : 'और पोस्ट देखें'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Story viewer — pura full screen (bottom nav ke upar) */}
      {viewerUserId && viewerGroup && currentStory && createPortal(
        <div
          className="fixed inset-0 z-[100] bg-gradient-to-b from-[#181528] via-[#0d0c15] to-[#12101e] flex flex-col items-center justify-center overscroll-none"
          style={{ height: '100dvh', width: '100vw' }}
          onClick={e => {
            const bounds = e.currentTarget.getBoundingClientRect();
            if (getStoryTapDirection(e.clientX, bounds.left, bounds.width) === 'previous') prevStory();
            else nextStory();
          }}
        >
          {/* Progress bars — current story ka bar khud bharta hai (Instagram jaisa) */}
          <div className="absolute top-0 left-0 right-0 flex gap-1 p-3 z-10" style={{ paddingTop: 'calc(var(--pg-status-bar, 0px) + 0.75rem)' }}>
            {viewerGroup.stories.map((_, i) => (
              <div key={i} className="flex-1 h-0.5 rounded-full bg-white/30 overflow-hidden">
                <div
                  className="h-full bg-white"
                  style={{ width: i < storyIndex ? '100%' : i === storyIndex ? `${storyProgress * 100}%` : '0%' }}
                />
              </div>
            ))}
          </div>

          {/* User info */}
          <div className="absolute top-8 left-4 right-16 flex items-center gap-2 z-10 min-w-0" style={{ top: 'calc(var(--pg-status-bar, 0px) + 2rem)' }} onClick={e => e.stopPropagation()}>
            <button onClick={() => { openFromViewer(`/profile/${viewerGroup.profile.user_id}`); }}>
              {viewerGroup.profile.avatar_url ? (
                <img src={viewerGroup.profile.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover ring-2 ring-white" />
              ) : (
                <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center">
                  <span className="text-white font-bold text-sm">{viewerGroup.profile.username[0]?.toUpperCase()}</span>
                </div>
              )}
            </button>
            <div className="min-w-0">
              <button className="max-w-full" onClick={() => { openFromViewer(`/profile/${viewerGroup.profile.user_id}`); }}>
                <p className="text-white font-semibold text-sm truncate">{viewerGroup.profile.username}</p>
              </button>
              {currentStory.music_title ? (
                /* Instagram jaisa: gaane ke naam par tap karo to song page khule */
                <button
                  type="button"
                  onClick={() => {
                    if (!currentStory.music_track_id) return;
                    openFromViewer(`/song/${currentStory.music_track_id}`);
                  }}
                  className="flex items-center gap-1.5 text-white/95 text-xs bg-black/30 backdrop-blur-sm px-2 py-0.5 rounded-full mt-0.5 w-fit active:scale-95 transition-transform"
                >
                  <Music2 className="w-3 h-3 text-primary animate-pulse shrink-0" />
                  <span className="font-semibold truncate max-w-[170px]">
                    {currentStory.music_title} · {currentStory.music_artist}
                  </span>
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <p className="text-white/70 text-xs">{new Date(currentStory.created_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}</p>
                  {currentStory.expires_at && (
                    <span className="flex items-center gap-0.5 text-white/60 text-[10px]">
                      <Clock className="w-2.5 h-2.5" />{getTimeLeft(currentStory.expires_at)}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Story actions — no top counters or separate close/share/delete buttons */}
          <div className="absolute top-8 right-4 z-10" style={{ top: 'calc(var(--pg-status-bar, 0px) + 2rem)' }} onClick={e => e.stopPropagation()}>
            <DropdownMenu key={currentStory.id}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Story options" className="h-10 w-10 rounded-full bg-black/40 text-white backdrop-blur-sm ring-1 ring-white/30 hover:bg-black/50 hover:text-white">
                  <MoreVertical className="w-5 h-5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="z-[110]" onClick={e => e.stopPropagation()}>
                <DropdownMenuItem onSelect={() => {
                  const url = SITE_ORIGIN;
                  if (navigator.share) navigator.share({ title: 'Pixelgram Story', url }).catch(() => {});
                  else navigator.clipboard.writeText(url).then(() => toast.success('Link copied!')).catch(() => {});
                }}>
                  <Share2 className="w-4 h-4" /> Share story
                </DropdownMenuItem>
                {currentStory.user_id === user?.id && (
                  <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => { void handleDeleteStory(currentStory.id); }}>
                    <Trash2 className="w-4 h-4" /> Delete story
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Ambient blurred backdrop so screen is never pure black */}
          <div
            className="absolute inset-0 bg-cover bg-center filter blur-3xl opacity-35 scale-110 pointer-events-none"
            style={{
              backgroundImage: `url(${currentStory.image_url || ''})`,
            }}
          />
          {/* Video chalu hone tak loader (khaali black nahi) */}
          {currentIsVideo && readyStoryId !== currentStory.id && (
            <div className="absolute inset-0 z-[5] flex items-center justify-center pointer-events-none">
              <Loader2 className="w-10 h-10 animate-spin text-white/80" />
            </div>
          )}
          {/* Story media — image or video */}
          {currentIsVideo ? (
            <video
              key={currentStory.id}
              ref={videoViewerRef}
              src={currentStory.image_url}
              className={`absolute inset-0 w-full h-full ${storyFit[currentStory.id] === 'contain' ? 'object-contain' : 'object-cover'}`}
              autoPlay
              playsInline
              preload="auto"
              muted={!!currentStory.music_preview_url && !!currentStory.mute_original}
              onLoadedMetadata={e => {
                setVideoDurationMs((e.currentTarget.duration || 0) * 1000);
                markStoryFit(currentStory.id, e.currentTarget.videoWidth, e.currentTarget.videoHeight);
              }}
              onPlaying={() => setReadyStoryId(currentStory.id)}
              onError={() => setReadyStoryId(currentStory.id)}
              onCanPlay={e => {
                // Kai phone awaaz ke saath autoplay rok dete hain — tab bina awaaz ke chala do, black na rahe
                const v = e.currentTarget;
                if (v.paused) v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
              }}
              onEnded={nextStory}
            />
          ) : (
            <img
              key={currentStory.id}
              src={currentStory.image_url}
              alt=""
              decoding="async"
              ref={el => { if (el?.complete && el.naturalWidth > 0) { setReadyStoryId(currentStory.id); markStoryFit(currentStory.id, el.naturalWidth, el.naturalHeight); } }}
              onLoad={e => { setReadyStoryId(currentStory.id); markStoryFit(currentStory.id, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight); }}
              onError={() => setReadyStoryId(currentStory.id)}
              className={`absolute inset-0 w-full h-full ${storyFit[currentStory.id] === 'contain' ? 'object-contain' : 'object-cover'}`}
            />
          )}
          <StoryTextLayer overlays={currentStory.text_overlays} />

          {/* Shared reel/post/video sticker — original video story ke andar chalta hai */}
          {currentShared && currentShared.kind === 'reel' && currentSharedVideoUrl && (
            <>
              <SharedStoryVideo
                key={`${currentStory.id}:${currentSharedVideoUrl}`}
                src={currentSharedVideoUrl}
                poster={currentShared.thumbnailUrl}
                videoRef={videoViewerRef}
                onLoadedMetadata={setVideoDurationMs}
                onEnded={nextStory}
                fullscreen
              />
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  openFromViewer(sharedStoryPath(currentShared));
                }}
                className="absolute bottom-24 left-4 z-30 flex max-w-[75%] items-center gap-2 rounded-full bg-black/55 px-3 py-1.5 text-white backdrop-blur-sm"
                aria-label={`${SHARE_LABEL[currentShared.kind]} kholein`}
              >
                {currentShared.ownerAvatarUrl ? (
                  <img src={currentShared.ownerAvatarUrl} alt="" className="h-6 w-6 rounded-full object-cover" />
                ) : null}
                <span className="truncate text-[12px] font-bold">@{currentShared.ownerUsername || 'pixelgram'}</span>
                <span className="rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-extrabold text-black">{SHARE_LABEL[currentShared.kind]}</span>
              </button>
            </>
          )}
          {currentShared && !(currentShared.kind === 'reel' && currentSharedVideoUrl) && (
            <div
              role="button"
              tabIndex={0}
              onClick={e => {
                e.stopPropagation();
                openFromViewer(sharedStoryPath(currentShared));
              }}
              onKeyDown={e => {
                if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                e.preventDefault();
                openFromViewer(sharedStoryPath(currentShared));
              }}
              className="absolute left-1/2 top-1/2 z-20 w-[76%] max-w-[320px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl bg-black/45 shadow-2xl ring-1 ring-white/25 backdrop-blur-sm active:scale-[0.98] transition-transform"
              aria-label={`${SHARE_LABEL[currentShared.kind]} kholein`}
            >
              {currentSharedVideoUrl ? (
                <SharedStoryVideo
                  key={`${currentStory.id}:${currentSharedVideoUrl}`}
                  src={currentSharedVideoUrl}
                  poster={currentShared.thumbnailUrl}
                  videoRef={videoViewerRef}
                  onLoadedMetadata={setVideoDurationMs}
                  onEnded={nextStory}
                />
              ) : currentShared.thumbnailUrl ? (
                <div className="relative aspect-[4/5] w-full overflow-hidden">
                  <img src={currentShared.thumbnailUrl} alt="" className="h-full w-full object-cover" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                </div>
              ) : null}

              {(currentSharedVideoUrl || currentShared.thumbnailUrl) && (
                <span className="absolute left-2.5 top-2.5 rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-extrabold text-black">
                  {SHARE_LABEL[currentShared.kind]}
                </span>
              )}

              <div className="flex items-center gap-2 px-3 py-2.5 text-left">
                {currentShared.ownerAvatarUrl ? (
                  <img src={currentShared.ownerAvatarUrl} alt="" className="h-7 w-7 rounded-full object-cover ring-1 ring-white/40" />
                ) : (
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-white/25 text-[11px] font-bold text-white">
                    {(currentShared.ownerUsername || 'P')[0]?.toUpperCase()}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12px] font-bold text-white">
                    {!currentSharedVideoUrl && !currentShared.thumbnailUrl && (
                      <span className="mr-1.5 rounded bg-white/20 px-1.5 py-0.5 text-[10px]">
                        {SHARE_LABEL[currentShared.kind]}
                      </span>
                    )}
                    @{currentShared.ownerUsername || 'pixelgram'}
                  </p>
                  {currentShared.title ? (
                    <p className="flex items-center gap-1 truncate text-[10.5px] text-white/85">
                      <Music2 className="h-2.5 w-2.5 shrink-0" />
                      <span className="truncate">{currentShared.title}{currentShared.artist ? ` · ${currentShared.artist}` : ''}</span>
                    </p>
                  ) : currentShared.snippet ? (
                    <p className="truncate text-[10.5px] text-white/85">{currentShared.snippet}</p>
                  ) : (
                    <p className="text-[10.5px] text-white/70">Tap to open</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Story background audio */}
          {currentStory.music_preview_url && !currentSharedVideoUrl && (
            <audio
              ref={storyAudioRef}
              src={currentStory.music_preview_url}
              autoPlay
              loop
              preload="auto"
              playsInline
              onLoadedMetadata={(e) => {
                e.currentTarget.currentTime = (currentStory.music_start_ms || 0) / 1000;
                e.currentTarget.play().catch(() => {});
              }}
              onCanPlay={(e) => {
                if (e.currentTarget.paused) {
                  e.currentTarget.play().catch(() => {});
                }
              }}
            />
          )}

          {/* Caption */}
          {currentStory.caption && (
            <div className="absolute bottom-24 left-4 right-4 text-center" onClick={e => e.stopPropagation()}>
              <p className="text-white font-medium text-sm bg-black/40 rounded-xl px-4 py-2 text-pretty">{currentStory.caption}</p>
            </div>
          )}

          {/* Apni story — "kitno ne dekha" bar (Instagram jaisa) */}
          {currentStory.user_id === user?.id && (
            <button
              className="psv-pill"
              onClick={e => { e.stopPropagation(); openViewersSheet('all'); }}
            >
              <span><EyeIcon /><i style={{ fontStyle: 'normal' }}>{ownViewCount} ने देखा</i></span>
              <span><HeartIcon className="h" /><i style={{ fontStyle: 'normal' }}>{ownLikeCount}</i></span>
            </button>
          )}

          {/* Bottom actions: Like + Reply (for other's stories) */}
          {currentStory.user_id !== user?.id && (
            <div className="absolute bottom-6 left-4 right-4 flex items-center gap-3" onClick={e => e.stopPropagation()}>
              {/* Reply input */}
              {showReply ? (
                <form onSubmit={handleSendReply} className="flex-1 flex items-center gap-2">
                  <Input
                    placeholder="Reply भेजें…"
                    value={replyText}
                    onChange={e => setReplyText(e.target.value)}
                    className="flex-1 h-10 bg-white/10 border-white/30 text-white placeholder:text-white/60 rounded-full"
                    autoFocus
                  />
                  <Button type="submit" size="icon" className="h-10 w-10 rounded-full bg-white/20 shrink-0" disabled={!replyText.trim() || sendingReply}>
                    {sendingReply ? <Loader2 className="w-4 h-4 animate-spin text-white" /> : <Send className="w-4 h-4 text-white" />}
                  </Button>
                  <button type="button" onClick={() => setShowReply(false)} className="p-2 rounded-full bg-white/20 text-white">
                    <X className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <>
                  <button
                    onClick={() => setShowReply(true)}
                    className="flex-1 h-10 rounded-full bg-white/10 border border-white/30 text-white/80 text-sm flex items-center px-4 gap-2"
                  >
                    <Send className="w-4 h-4" />Reply भेजें
                  </button>
                  <button onClick={handleLike} className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/10 border border-white/30">
                    <Heart className={`w-5 h-5 transition-all ${likedMap[currentStory.id] ? 'fill-red-500 text-red-500' : 'text-white'}`} />
                    <span className="text-white text-xs font-semibold">{currentStory.likes_count || 0}</span>
                  </button>
                </>
              )}
            </div>
          )}

        </div>,
        document.body
      )}

      {/* Kisne dekha — naya viewers sheet (story-viewers design, sirf asli data) */}
      {isOwnGroup && viewerGroup && (
        <StoryViewersSheet
          open={showViewers}
          stories={viewerGroup.stories}
          index={storyIndex}
          viewersMap={viewersMap}
          initialFilter={viewerFilter}
          onSelect={i => setStoryIndex(i)}
          onClose={() => setShowViewers(false)}
          onOpenProfile={uid => { openFromViewer(`/profile/${uid}`); }}
        />
      )}

      {/* Story composer */}
      {showUpload && mediaPreview && (
        <StoryEditor
          mediaUrl={mediaPreview}
          mediaType={mediaType}
          track={storyTrack}
          uploading={uploading}
          onClose={closeStoryEditor}
          onOpenMusic={() => setMusicPickerOpen(true)}
          onCutMusic={() => storyTrack && setTrimTrack(storyTrack)}
          onShare={overlays => void handleUploadStory(overlays)}
        />
      )}

      <MusicPickerSheet
        open={musicPickerOpen}
        onClose={() => setMusicPickerOpen(false)}
        onSelect={(selected) => {
          setMusicPickerOpen(false);
          setTrimTrack(selected);
        }}
      />

      {trimTrack && mediaPreview && (
        <MusicTrimmer
          track={trimTrack}
          videoUrl={mediaPreview}
          mediaType={mediaType}
          initialStartMs={trimTrack.id === storyTrack?.id ? musicStartMs : 0}
          initialMuteOriginal={muteOriginal}
          onBack={() => setTrimTrack(null)}
          onDone={({ startMs, clipMs, muteOriginal: nextMuteOriginal }) => {
            setStoryTrack(trimTrack);
            setMusicStartMs(startMs);
            setMusicClipMs(clipMs);
            setMuteOriginal(nextMuteOriginal);
            setTrimTrack(null);
            toast.success('Story music set ho gaya 🎵');
          }}
        />
      )}
      </PullToRefresh>
    </MobileLayout>
  );
};
export default StoriesPage;
