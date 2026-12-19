import { ProfileBioLinksSheet } from "@/components/profile/ProfileBioLinksSheet";
import LazyVideoThumb from '@/components/videos/LazyVideoThumb';
import ReelGridThumb from '@/components/profile/ReelGridThumb';
import { isAccountRestricted } from "@/lib/accountStatus";
import { subscribeToUploads, type UploadJob } from "@/services/uploadManager";
import { ProfileCoverHeader } from "@/components/profile/ProfileCoverHeader";
import { getProfileCoverUrl, uploadProfileCover } from "@/services/profileCover";
import { proDashboardEnabled, summarizeProfessionalStats } from "@/lib/profile/professionalStats";
import { previewShareUrl } from "@/lib/shareLinks";
import { useStatusBarOverlay } from "@/lib/statusBarOverlay";
import AccountLockedUnlockModal from '@/components/auth/AccountLockedUnlockModal';
import { ArrowLeft, BadgeCheck, Camera, ChevronDown, FileText, Film, Flag, Grid3X3, Heart, Link2, Loader2, Lock, MessageCircle, MoreHorizontal, Play, Search, Settings, UserX, Video as VideoIcon, X } from 'lucide-react';
import { readScreenCache, writeScreenCache } from '@/lib/screenCache';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import PostCard from '@/components/common/PostCard';
import PullToRefresh from '@/components/common/PullToRefresh';
import { SmartImage } from '@/components/common/SmartMedia';
import MobileLayout from '@/components/layouts/MobileLayout';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { supabase } from '@/db/supabase';
import useGoBack from '@/hooks/use-go-back';
import { isLegacyMediaUrl } from '@/lib/mediaUrl';
import { withTimeout } from '@/lib/withTimeout';
import type { Reel } from '@/services/api';
import {createNotification, followUser, getFollowersCount, cleanDisplayCaption,
  getFollowingCount, getFollowStatus, 
  getProfile, getUserPosts, getUserReels,unfollowUser, updateProfile, 
  uploadImage 
} from '@/services/api';
import { type AppVideo, deleteVideo, formatDuration, formatVideoViews, getUserVideos, updateVideoDetails, uploadVideoThumbnail } from '@/services/videos';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { Post, Profile } from '@/types/types';
import { FacebookProfileBottomSheet } from '@/components/profile/FacebookProfileBottomSheet';
import { resolveFacebookIdToUserId } from '@/lib/facebookProfileUrl';
import { isBlocked, unblockUser } from '@/services/api';
import GlassSearch from '@/components/common/GlassSearch';


// username से unique gradient ring color
function userGradient(username: string) {
  let h = 0;
  for (let i = 0; i < username.length; i++) h = (h * 31 + username.charCodeAt(i)) & 0xffffff;
  const hue1 = h % 360;
  const hue2 = (hue1 + 50) % 360;
  const hue3 = (hue1 + 90) % 360;
  return `linear-gradient(135deg, hsl(${hue1},80%,55%), hsl(${hue2},70%,50%), hsl(${hue3},75%,45%))`;
}

const ProfilePage: React.FC = () => {
  const { userId } = useParams<{ userId: string }>();
  const [searchParams] = useSearchParams();
  const queryId = searchParams.get('id');

  const { user, profile: myProfile } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const goBack = useGoBack("/home");

  const [resolvedUserId, setResolvedUserId] = useState<string | null>(null);
  const [resolvingQuery, setResolvingQuery] = useState<boolean>(!!queryId);
  const [bottomSheetOpen, setBottomSheetOpen] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isUserBlocked, setIsUserBlocked] = useState(false);
  const [bioLinksOpen, setBioLinksOpen] = useState(false);
  const [loadError, setLoadError] = useState(false);
  // Cover photo: naya upload turant dikhe isliye version
  const [coverVersion, setCoverVersion] = useState(0);
  const [coverUploading, setCoverUploading] = useState(false);
  // Header cover ke upar transparent, scroll karne par solid
  const [headerSolid, setHeaderSolid] = useState(false);
  useEffect(() => {
    const onScroll = () => setHeaderSolid((window.scrollY || document.documentElement.scrollTop || 0) > 160);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Resolve Facebook-style numeric ID or query param to target user_id
  useEffect(() => {
    if (!queryId) {
      setResolvedUserId(null);
      setResolvingQuery(false);
      return;
    }
    let cancelled = false;
    setResolvingQuery(true);
    withTimeout(resolveFacebookIdToUserId(queryId), 10000)
      .then((uid) => {
        if (cancelled) return;
        if (uid) {
          setResolvedUserId(uid);
        } else {
          setResolvedUserId(null);
          setLoadError(true);
        }
        setResolvingQuery(false);
      })
      .catch(() => {
        if (cancelled) return;
        setResolvedUserId(null);
        setLoadError(true);
        setResolvingQuery(false);
      });
    return () => {
      cancelled = true;
    };
  }, [queryId]);

  const targetUserId = queryId ? (resolvedUserId || undefined) : (userId || user?.id);
  const openVideoEdit = (v: AppVideo) => {
    setEditVideo(v);
    setVideoTitle(v.title || '');
    setVideoDescription(v.description || '');
    setVideoThumbFile(null);
  };

  const saveVideoEdit = async () => {
    if (!editVideo || !user) return;
    setSavingVideo(true);
    try {
      const changes: { title: string; description: string | null; thumbnail_url?: string | null } = {
        title: videoTitle.trim(),
        description: videoDescription.trim() || null,
      };
      if (videoThumbFile) changes.thumbnail_url = await uploadVideoThumbnail(videoThumbFile, user.id);
      await updateVideoDetails(editVideo.id, changes);
      setVideos(list => list.map(x => (x.id === editVideo.id ? { ...x, ...changes } : x)));
      toast.success('Video updated');
      setEditVideo(null);
    } catch {
      toast.error('Video update nahi hua, dobara try karein');
    } finally {
      setSavingVideo(false);
    }
  };

  const handleDeleteVideo = async (v: AppVideo) => {
    if (!window.confirm('Ye video hamesha ke liye delete karni hai?')) return;
    try {
      await deleteVideo(v.id);
      setVideos(list => list.filter(x => x.id !== v.id));
      toast.success('Video deleted');
    } catch {
      toast.error('Video delete nahi hui');
    }
  };

  const isOwnProfile = !userId && !queryId ? true : (targetUserId === user?.id);

  // Sign out करके hard-navigate — async/await ensures signOut completes before redirect
  const signOutTo = async (dest: string) => {
    try { await supabase.auth.signOut(); } catch { /* ignore */ }
    window.location.href = dest;
  };

  const [profile, setProfile] = useState<Profile | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [openPost, setOpenPost] = useState<Post | null>(null);
  const [reels, setReels] = useState<Reel[]>([]);
  const [videos, setVideos] = useState<AppVideo[]>([]);
  const [editVideo, setEditVideo] = useState<AppVideo | null>(null);
  const [videoTitle, setVideoTitle] = useState('');
  const [videoDescription, setVideoDescription] = useState('');
  const [videoThumbFile, setVideoThumbFile] = useState<File | null>(null);
  const [savingVideo, setSavingVideo] = useState(false);
  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [followStatus, setFollowStatus] = useState<'accepted' | 'pending' | null>(null);
  const [loading, setLoading] = useState(true);
  const [followLoading, setFollowLoading] = useState(false);
  // Remember the open tab so coming back from a reel lands on Reels again
  const tabStoreKey = `pg_profile_tab:${queryId || userId || 'me'}`;
  const [activeTab, setActiveTab] = useState<'posts' | 'reels' | 'videos'>(() => {
    try {
      const saved = sessionStorage.getItem(tabStoreKey);
      if (saved === 'posts' || saved === 'reels' || saved === 'videos') return saved;
    } catch {}
    return 'posts';
  });
  useEffect(() => {
    try { sessionStorage.setItem(tabStoreKey, activeTab); } catch {}
  }, [tabStoreKey, activeTab]);
  // YouTube-style upload tracking on Profile
  const [uploadJobs, setUploadJobs] = useState<UploadJob[]>([]);
  useEffect(() => {
    return subscribeToUploads((jobs) => {
      setUploadJobs(jobs);
    });
  }, []);

  const activePostUploads = isOwnProfile ? uploadJobs.filter((j) => j.kind === "post" && j.status === "uploading") : [];
  const activeReelUploads = isOwnProfile ? uploadJobs.filter((j) => j.kind === "reel" && j.status === "uploading") : [];
  const activeVideoUploads = isOwnProfile ? uploadJobs.filter((j) => j.kind === "video" && j.status === "uploading") : [];

  // App me cover photo status bar (time) ke peeche tak jaye — sirf jab profile dikh raha ho
  useStatusBarOverlay(Boolean(profile) && !loading && !resolvingQuery);

  const load = useCallback(async () => {
    if (queryId && resolvingQuery) return;
    if (!targetUserId) {
      if (queryId && !resolvingQuery && !resolvedUserId) {
        setLoadError(true);
        setLoading(false);
      }
      return;
    }
    // Pehle dekha hua profile turant dikhao (bina loading ke), peeche se fresh data aata rahe
    type ProfileSnap = { profile: Profile | null; posts: Post[]; reels: Reel[]; videos: AppVideo[]; fc: number; fgc: number; fs: 'accepted' | 'pending' | null };
    const cacheKey = `profile:${targetUserId}`;
    const snap = readScreenCache<ProfileSnap>(cacheKey);
    if (snap && snap.profile) {
      setProfile(snap.profile); setPosts(snap.posts || []); setReels(snap.reels || []); setVideos(snap.videos || []);
      setFollowersCount(snap.fc || 0); setFollowingCount(snap.fgc || 0); setFollowStatus(snap.fs ?? null);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setLoadError(false);
    const saveSnap = (patch: Partial<ProfileSnap>) => {
      const cur = readScreenCache<ProfileSnap>(cacheKey) || { profile: null, posts: [], reels: [], videos: [], fc: 0, fgc: 0, fs: null };
      const next = { ...cur, ...patch };
      writeScreenCache(cacheKey, next, { ...next, posts: next.posts.slice(0, 24), reels: next.reels.slice(0, 24), videos: next.videos.slice(0, 12) });
    };
    try {
      if (!isOwnProfile && user && targetUserId) {
        isBlocked(user.id, targetUserId).then(setIsUserBlocked).catch(() => setIsUserBlocked(false));
        // Is account ne mujhe block kiya hai — Instagram jaisa "page available nahi" dikhao
        const blockedMe = await withTimeout(isBlocked(targetUserId, user.id), 10000).catch(() => false);
        if (blockedMe) {
          setProfile(null);
          setPosts([]);
          setReels([]);
          setVideos([]);
          return;
        }
      }
      // 5 second ka blind timer hata diya gaya — wo slow network par profile ko
      // galti se "User not found" bana deta tha. Ab asli timeout + retry hai.
      const [p, [fc, fgc]] = await withTimeout(Promise.all([
        getProfile(targetUserId),
        Promise.all([getFollowersCount(targetUserId), getFollowingCount(targetUserId)])
      ]), 20000);
      setProfile(p);
      setFollowersCount(fc);
      setFollowingCount(fgc);
      saveSnap({ profile: p, fc, fgc });

      // Uploaded long-form videos (public sabke liye, private sirf owner ko)
      getUserVideos(targetUserId, user?.id).then((v) => { setVideos(v); saveSnap({ videos: v }); }).catch(() => setVideos([]));

      if (!isOwnProfile && user) {
        const status = await withTimeout(getFollowStatus(user.id, targetUserId), 10000);
        setFollowStatus(status);
        saveSnap({ fs: status });
        if (status === 'accepted') {
          const [userPosts, userReels] = await withTimeout(Promise.all([getUserPosts(targetUserId, user?.id), getUserReels(targetUserId)]), 10000);
          setPosts(userPosts);
          setReels(userReels);
          saveSnap({ posts: userPosts, reels: userReels });
        } else if (p && !p.is_private) {
          const [userPosts, userReels] = await withTimeout(Promise.all([getUserPosts(targetUserId, user?.id), getUserReels(targetUserId)]), 10000);
          setPosts(userPosts);
          setReels(userReels);
          saveSnap({ posts: userPosts, reels: userReels });
        }
      } else {
        const [userPosts, userReels] = await withTimeout(Promise.all([getUserPosts(targetUserId, user?.id), getUserReels(targetUserId)]), 10000);
        setPosts(userPosts);
        setReels(userReels);
        saveSnap({ posts: userPosts, reels: userReels });
      }
    } catch (e) {
      console.error('profile load failed', e);
      if (!snap?.profile) setLoadError(true);
    }
    finally { setLoading(false); }
  }, [targetUserId, isOwnProfile, user, queryId, resolvingQuery, resolvedUserId]);

  useEffect(() => { load(); }, [load]);

  const prevUploadStatusRef = useRef<Record<string, string>>({});
  useEffect(() => {
    let shouldReload = false;
    uploadJobs.forEach((job) => {
      const prev = prevUploadStatusRef.current[job.id];
      if (prev === "uploading" && job.status === "complete") {
        shouldReload = true;
      }
      prevUploadStatusRef.current[job.id] = job.status;
    });
    if (shouldReload) {
      const timer = setTimeout(() => {
        load();
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [uploadJobs, load]);


  const handleFollow = async () => {
    if (!user || !profile) return;
    setFollowLoading(true);
    try {
      if (followStatus === 'accepted' || followStatus === 'pending') {
        await unfollowUser(profile.user_id, user.id);
        setFollowStatus(null);
        setFollowersCount(c => Math.max(0, c - 1));
        toast.success('Unfollowed');
      } else {
        await followUser(profile.user_id, profile.is_private);
        if (profile.is_private) {
          setFollowStatus('pending');
          await createNotification(profile.user_id, 'follow_request', user.id).catch(() => {});
          toast.success('Follow request sent');
        } else {
          setFollowStatus('accepted');
          setFollowersCount(c => c + 1);
          await createNotification(profile.user_id, 'follow', user.id).catch(() => {});
          toast.success('Following ' + profile.username);
          const [userPosts, userReels] = await Promise.all([getUserPosts(profile.user_id, user?.id), getUserReels(profile.user_id)]);
          setPosts(userPosts);
          setReels(userReels);
          saveSnap({ posts: userPosts, reels: userReels });
        }
      }
    } catch {
      toast.error('Follow status update nahi ho paaya');
    } finally {
      setFollowLoading(false);
    }
  };

  const filteredPosts = useMemo(() => {
    if (!searchQuery.trim()) return posts;
    const q = searchQuery.toLowerCase();
    return posts.filter(
      (p) =>
        (p.caption && p.caption.toLowerCase().includes(q)) ||
        (p.location && p.location.toLowerCase().includes(q))
    );
  }, [posts, searchQuery]);

  if (loading || resolvingQuery) {
    return (
      <MobileLayout hideNav>
        <div className="px-4 py-4 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-20 h-20 rounded-full bg-muted animate-pulse shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-4 w-32 bg-muted animate-pulse rounded-full" />
              <div className="h-3 w-24 bg-muted animate-pulse rounded-full" />
              <div className="flex gap-4 mt-2">
                {[0,1,2].map(i => <div key={i} className="h-8 w-12 bg-muted animate-pulse rounded-lg" />)}
              </div>
            </div>
          </div>
          <div className="h-9 w-full bg-muted animate-pulse rounded-xl" />
          <div className="grid grid-cols-3 gap-0.5">
            {Array.from({length:9}).map((_,i) => <div key={i} className="aspect-square bg-muted animate-pulse" />)}
          </div>
        </div>
      </MobileLayout>
    );
  }

  // Network/server problem — account delete nahi hua. Retry dikhao.
  // Apne hi profile par row null aana (network/RLS/trigger race) bhi delete NAHI hai,
  // isliye owner ko bhi "deleted" ki jagah retry screen dikhao.
  if (!profile && (loadError || isOwnProfile)) {
    return (
      <MobileLayout hideNav>
        <div className="flex flex-col items-center justify-center min-h-[70vh] text-center px-6">
          <div className="w-20 h-20 rounded-full border-2 border-border flex items-center justify-center mb-4 bg-muted">
            <Loader2 className="w-8 h-8 text-muted-foreground" />
          </div>
          <h2 className="text-xl font-bold text-foreground mb-2">Connection problem</h2>
          <p className="text-sm text-muted-foreground max-w-xs">
            Profile load nahi ho paaya. Internet check karke dobara try karein.
          </p>
          <Button onClick={() => load()} className="mt-5 rounded-xl font-bold px-8 h-11">
            Retry
          </Button>
        </div>
      </MobileLayout>
    );
  }

  // permanently_disabled accounts → "User Not Found" (Instagram-style) + sign-out option
  if (!profile || profile.account_status === 'permanently_disabled') {
    return (
      <MobileLayout hideNav>
        <div className="flex flex-col items-center justify-center min-h-[70vh] text-center px-6">
          <div className="w-20 h-20 rounded-full border-2 border-border flex items-center justify-center mb-4 bg-muted">
            <Lock className="w-8 h-8 text-muted-foreground" />
          </div>
          <h2 className="text-xl font-bold text-foreground mb-2">यह पेज उपलब्ध नहीं है</h2>
          <p className="text-sm text-muted-foreground text-pretty max-w-xs">
            जो link आपने follow किया वह टूटा हुआ हो सकता है, या यह पेज हटा दिया गया है।
          </p>
          <p className="text-xs text-muted-foreground mt-4 bg-muted px-3 py-1.5 rounded-full">User not found</p>

          {/* account delete हो गया — sign out buttons सिर्फ OWNER को दिखाओ */}
          {user && isOwnProfile && (
            <div className="mt-8 flex flex-col items-center gap-3 w-full max-w-xs">
              <p className="text-sm text-muted-foreground">आपका account हटा दिया गया है।</p>
              <button
                type="button"
                onClick={() => signOutTo('/login')}
                className="w-full flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold text-sm text-white active:opacity-80 transition-opacity"
                style={{ background: 'linear-gradient(135deg, #833ab4, #fd1d1d, #fcb045)' }}
              >
                दूसरे account से Login करें
              </button>
              <button
                type="button"
                onClick={() => signOutTo('/register')}
                className="w-full flex items-center justify-center gap-2 px-6 py-3 rounded-xl font-bold text-sm border border-border text-foreground bg-background active:opacity-80 transition-opacity"
              >
                नया account बनाएं
              </button>
            </div>
          )}
        </div>
      </MobileLayout>
    );
  }

  const canSeePosts = isOwnProfile || followStatus === 'accepted' || !profile.is_private;
  // अपने profile पर suspended/locked/permanently_disabled check (RouteGuard already redirects to /appeal but handle edge case)
  const ownAccountRestricted = isOwnProfile && profile.account_status && profile.account_status !== 'active';
  const isSuspended = !isOwnProfile && (profile.account_status === 'suspended' || profile.account_status === 'locked');
  // Suspended / locked / disabled account: Instagram jaisa content chhupa do.
  // Account restore (active) hote hi sab wapas dikhne lagta hai.
  const restrictedProfile = !isOwnProfile && isAccountRestricted(profile);

  // अपना account restricted है तो Instagram-style suspended page दिखाओ
  if (ownAccountRestricted) {
    if (profile.account_status === 'locked') {
      return (
        <MobileLayout hideNav>
          <AccountLockedUnlockModal
            user={user}
            profile={profile}
            onUnlocked={() => {
              load();
              navigate('/home');
            }}
            onSignOut={() => signOutTo('/login')}
            
          />
        </MobileLayout>
      );
    }
    const statusMap: Record<string, { title: string; msg: string; color: string }> = {
      suspended: { title: 'Account Suspended', msg: 'आपका account अस्थायी रूप से निलंबित किया गया है। आप appeal कर सकते हैं।', color: 'amber' },
      locked: { title: 'Account Locked', msg: 'आपका account समीक्षा के लिए lock किया गया है। आप appeal कर सकते हैं।', color: 'blue' },
      permanently_disabled: { title: 'Account Disabled', msg: 'आपका account स्थायी रूप से बंद कर दिया गया है।', color: 'red' },
    };
    const info = statusMap[profile.account_status as string] || statusMap.suspended;
    return (
      <MobileLayout hideNav>
        <div className="min-h-screen flex flex-col items-center justify-center px-6 text-center bg-background">
          <div className="w-24 h-24 rounded-full border-4 border-border flex items-center justify-center mb-5 bg-muted relative">
            {profile.avatar_url
              ? <img src={profile.avatar_url} alt="" className="w-full h-full rounded-full object-cover opacity-40" />
              : <span className="text-3xl font-black text-muted-foreground">{profile.username?.[0]?.toUpperCase()}</span>}
            <div className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-amber-500 flex items-center justify-center border-2 border-background">
              <Lock className="w-4 h-4 text-white" />
            </div>
          </div>
          <h2 className="text-lg font-bold text-foreground mb-1">{profile.username}</h2>
          <p className="text-sm font-semibold text-amber-600 dark:text-amber-400 mb-2">{info.title}</p>
          <p className="text-sm text-muted-foreground max-w-xs mb-6 text-pretty">{info.msg}</p>
          {/* Appeal button — permanently_disabled owners are already redirected to User Not Found above */}
          <Link to="/appeal">
            <Button className="rounded-xl font-bold px-8 h-11" style={{ background: 'linear-gradient(135deg, hsl(var(--p1)), hsl(var(--p2)))', border: 'none', color: 'white' }}>
              Appeal करें
            </Button>
          </Link>
          <button onClick={() => signOutTo('/login')} className="mt-4 text-sm text-muted-foreground underline underline-offset-2">
            Sign out
          </button>
        </div>
      </MobileLayout>
    );
  }

  return (
    <MobileLayout hideHeader hideNav={bottomSheetOpen}>
      <PullToRefresh onRefresh={load}>
      <div className="page-transition pb-20">
        {/* Suspended/Locked banner for other users' profiles */}
        {isSuspended && (
          <div className="mx-4 mt-2 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/40">
            <Lock className="w-4 h-4 text-amber-600 shrink-0" />
            <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">
              {profile.account_status === 'locked' ? 'यह अकाउंट समीक्षा के लिए lock है।' : 'यह अकाउंट अस्थायी रूप से suspend है।'}
            </p>
          </div>
        )}

        {/* Top bar — cover photo ke upar transparent; scroll par solid (back / search / options pehle jaise) */}
        <div
          style={{ paddingTop: 'var(--pg-status-bar, 0px)', height: 'calc(3rem + var(--pg-status-bar, 0px))' }}
          className={`sticky top-0 z-30 px-3 flex items-center justify-between transition-colors duration-200 ${
            headerSolid ? 'bg-background/95 backdrop-blur-md border-b border-border/40' : 'bg-transparent border-b border-transparent'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={goBack}
              className={`w-9 h-9 -ml-1 rounded-full active:scale-95 flex items-center justify-center transition-all shrink-0 ${headerSolid ? 'hover:bg-muted text-foreground' : 'bg-black/40 text-white backdrop-blur-sm'}`}
              aria-label="Go back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className={`font-bold text-base text-foreground truncate flex items-center gap-1.5 transition-opacity ${headerSolid ? 'opacity-100' : 'opacity-0'}`}>
              {profile.username}
              {profile.is_verified && <BadgeCheck className="w-4 h-4 text-primary shrink-0" />}
              {profile.is_private && <Lock className="w-3.5 h-3.5 text-muted-foreground shrink-0" />}
            </h1>
          </div>
          {/* Search aur 3-dot buttons hata diye gaye (owner ke kehne par) */}
        </div>

        {/* Inline Search Bar */}
        {showSearch && (
          <div style={{ top: 'calc(3rem + var(--pg-status-bar, 0px))' }} className="sticky top-12 z-20 px-4 py-2 bg-background border-b border-border/60 flex items-center gap-2 animate-in slide-in-from-top duration-150">
            <div className="relative flex-1">
              <GlassSearch
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search ${profile.full_name || profile.username}'s posts...`}
                autoFocus
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setShowSearch(false);
                setSearchQuery('');
              }}
              className="text-xs font-semibold text-muted-foreground hover:text-foreground px-1"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Blocked banner if current user blocked this profile */}
        {isUserBlocked && (
          <div className="mx-4 mt-2 p-3 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <UserX className="w-4 h-4 text-red-600 shrink-0" />
              <span className="text-xs text-red-600 font-medium">You have blocked this account</span>
            </div>
            <button
              type="button"
              onClick={async () => {
                if (!user || !targetUserId) return;
                await unblockUser(user.id, targetUserId);
                setIsUserBlocked(false);
                toast.success('Unblocked');
              }}
              className="text-xs font-bold text-red-600 hover:underline"
            >
              Unblock
            </button>
          </div>
        )}

        <div className="pb-3" style={showSearch || isUserBlocked ? undefined : { marginTop: 'calc(-3rem - var(--pg-status-bar, 0px))' }}>
          {/* Naya profile top: cover + profile photo + naam (photo jaisa) */}
          <ProfileCoverHeader
            profile={profile}
            user={user}
            isOwnProfile={isOwnProfile}
            restricted={restrictedProfile}
            postsCount={posts.length}
            followersCount={followersCount}
            followingCount={followingCount}
            followStatus={followStatus}
            followLoading={followLoading}
            onFollow={handleFollow}
            coverUrl={getProfileCoverUrl(profile.user_id, coverVersion || undefined)}
            coverUploading={coverUploading}
            onCoverUpload={async (file: File) => {
              if (!user) return;
              if (file.size > 8 * 1024 * 1024) { toast.error("8MB से बड़ी फाइल नहीं"); return; }
              setCoverUploading(true);
              try {
                await uploadProfileCover(file, user.id);
                setCoverVersion(Date.now());
                toast.success("कवर फोटो अपडेट हुई ✨");
              } catch {
                toast.error("कवर फोटो अपलोड नहीं हुई");
              } finally {
                setCoverUploading(false);
              }
            }}
            onAvatarUpload={async (file: File) => {
              if (!file || !user) return;
              if (file.size > 5 * 1024 * 1024) { toast.error("5MB से बड़ी फाइल नहीं"); return; }
              try {
                const url = await uploadImage("avatars", file, user.id);
                await updateProfile(user.id, { avatar_url: url } as Parameters<typeof updateProfile>[1]);
                await load();
                toast.success("प्रोफाइल फोटो अपडेट हुई ✨");
              } catch {
                toast.error("फोटो अपलोड नहीं हुई");
              }
            }}
            onShareProfile={async () => {
              const name = profile.full_name || profile.username;
              const url = previewShareUrl('profile', profile.user_id);
              if (typeof navigator !== 'undefined' && navigator.share) {
                try {
                  await navigator.share({ title: `${name} on Pixelgram`, text: `Check out ${name}'s profile on Pixelgram!`, url });
                  return;
                } catch (e) {
                  if ((e as Error)?.name === 'AbortError') return;
                }
              }
              // Share na ho sake to purana share menu (WhatsApp / copy link) khol do
              setBottomSheetOpen(true);
            }}
            onOpenLinks={() => setBioLinksOpen(true)}
            onScrollToPosts={() => {
              const el = document.getElementById("posts-tab-section");
              if (el) el.scrollIntoView({ behavior: "smooth" });
            }}
            totalViews={isOwnProfile ? summarizeProfessionalStats({ reels, videos }).totalViews : 0}
            showProDashboard={isOwnProfile && proDashboardEnabled(user?.user_metadata)}
          />

          {/* Bio/links ka button card ke andar @username ke niche hai */}
          <ProfileBioLinksSheet
            open={bioLinksOpen}
            onClose={() => setBioLinksOpen(false)}
            profile={profile}
            user={user}
            isOwnProfile={isOwnProfile}
          />
        </div>
        {/* Posts / Reels tab bar */}
        <div id="posts-tab-section" style={{ top: 'calc(3rem + var(--pg-status-bar, 0px))' }} className="border-t border-border sticky top-12 bg-background/95 backdrop-blur-sm z-10">
          <div className="flex">
            <button
              onClick={() => setActiveTab('posts')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-3 text-sm font-bold transition-all border-b-2 ${
                activeTab === 'posts' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Grid3X3 className="w-4 h-4" />
              {t('posts')}
            </button>
            <button
              onClick={() => setActiveTab('reels')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-3 text-sm font-bold transition-all border-b-2 ${
                activeTab === 'reels' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Film className="w-4 h-4" />
              {t('reels')}
              {!restrictedProfile && reels.length > 0 && (
                <span className="ml-1 text-[10px] font-bold px-1.5 rounded-full text-primary-foreground"
                  style={{ background: 'linear-gradient(135deg, hsl(var(--p1)), hsl(var(--p2)))' }}>
                  {reels.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab('videos')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-3 text-sm font-bold transition-all border-b-2 ${
                activeTab === 'videos' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <VideoIcon className="w-4 h-4" />
              वीडियो
              {!restrictedProfile && videos.length > 0 && (
                <span className="ml-1 text-[10px] font-bold px-1.5 rounded-full text-primary-foreground"
                  style={{ background: 'linear-gradient(135deg, hsl(var(--p1)), hsl(var(--p2)))' }}>
                  {videos.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Tab content */}
        {activeTab === 'posts' && (
          <>
            {restrictedProfile ? (
              <div className="flex flex-col items-center justify-center py-16 text-center px-6">
                <Grid3X3 className="w-12 h-12 text-muted-foreground mb-3" />
                <p className="text-sm text-muted-foreground">{t('noPostsYet')}</p>
              </div>
            ) : !canSeePosts ? (
              <div className="flex flex-col items-center justify-center py-16 text-center px-6">
                <Lock className="w-12 h-12 text-muted-foreground mb-3" />
                <h3 className="font-semibold text-foreground mb-1">This account is private</h3>
                <p className="text-sm text-muted-foreground text-pretty">Follow this account to see their posts.</p>
              </div>
            ) : posts.length === 0 && activePostUploads.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center px-6">
                <Grid3X3 className="w-12 h-12 text-muted-foreground mb-3" />
                <p className="text-sm text-muted-foreground">{t('noPostsYet')}</p>
              </div>
            ) : filteredPosts.length === 0 && activePostUploads.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center px-6">
                <Search className="w-10 h-10 text-muted-foreground/60 mb-2" />
                <p className="text-sm font-semibold text-foreground">No posts found</p>
                <p className="text-xs text-muted-foreground mt-1">No posts matching "{searchQuery}"</p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-[1px]">
                {/* 1. YouTube-style Active Uploading Posts */}
                {activePostUploads.map((job) => {
                  const p = Math.max(0, Math.min(100, Math.round(job.progress)));
                  return (
                    <div
                      key={job.id}
                      className="aspect-square w-full bg-neutral-950 border border-primary/50 relative overflow-hidden flex flex-col items-center justify-center select-none"
                    >
                      {job.thumbnailUrl ? (
                        <img
                          src={job.thumbnailUrl}
                          alt=""
                          className="absolute inset-0 w-full h-full object-cover brightness-[0.38] blur-[0.5px]"
                        />
                      ) : (
                        <div className="absolute inset-0 bg-neutral-900" />
                      )}
                      <div className="relative z-10 flex flex-col items-center justify-center p-2 text-center">
                        <div className="relative w-12 h-12 sm:w-16 sm:h-16 flex items-center justify-center">
                          <svg className="w-full h-full -rotate-90" viewBox="0 0 36 36">
                            <path
                              className="text-white/20"
                              strokeWidth="3.2"
                              stroke="currentColor"
                              fill="none"
                              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                            />
                            <path
                              className="text-primary transition-all duration-200"
                              strokeDasharray={`${p}, 100`}
                              strokeWidth="3.2"
                              strokeLinecap="round"
                              stroke="currentColor"
                              fill="none"
                              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                            />
                          </svg>
                          <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-white border-r-white/50 animate-spin" />
                          <span className="absolute font-black text-[11px] sm:text-xs text-white font-mono drop-shadow">
                            {p}%
                          </span>
                        </div>
                        <span className="mt-1 text-[9px] sm:text-[10px] font-bold text-white drop-shadow tracking-tight">
                          Processing…
                        </span>
                      </div>
                      <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20">
                        <div
                          className="h-full bg-gradient-to-r from-primary to-pink-500 transition-all duration-200"
                          style={{ width: `${p}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                {filteredPosts.map(post => (
                  <button
                    key={post.id}
                    onClick={() => setOpenPost(post)}
                    className="aspect-square w-full bg-background overflow-hidden group relative text-left"
                  >
                    {/\.(mp4|mov|webm|avi|m4v)(\?|$)/i.test(post.image_url || '') ? (
                      <LazyVideoThumb url={post.image_url} className="w-full h-full object-cover transition-transform group-hover:scale-105" />
                    ) : (
                      <SmartImage src={post.image_url} compact className="w-full h-full object-cover transition-transform group-hover:scale-105" />
                    )}
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center gap-4 opacity-0 group-hover:opacity-100">
                      <span className="flex items-center gap-1 text-white text-sm font-semibold">
                        <Heart className="w-4 h-4 fill-white" />{post.likes_count || 0}
                      </span>
                      <span className="flex items-center gap-1 text-white text-sm font-semibold">
                        <MessageCircle className="w-4 h-4 fill-white" />{post.comments_count || 0}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {/* Post detail overlay — like/comment/date/tap-profile, same as Instagram's post view */}
        {openPost && (
          <div className="fixed inset-0 z-[60] bg-black/70 flex items-start justify-center overflow-y-auto py-6 px-3" onClick={() => setOpenPost(null)}>
            <div className="w-full max-w-lg bg-background rounded-2xl overflow-hidden" onClick={e => e.stopPropagation()}>
              <div className="flex justify-end p-2">
                <button onClick={() => setOpenPost(null)} className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-muted transition-colors">
                  <X className="w-5 h-5 text-foreground" />
                </button>
              </div>
              <PostCard
                post={openPost}
                onDelete={isOwnProfile ? (id) => { setPosts(p => p.filter(x => x.id !== id)); setOpenPost(null); } : undefined}
                onCaptionChange={(id, caption) => setPosts(p => p.map(x => (x.id === id ? { ...x, caption } : x)))}
              />
            </div>
          </div>
        )}

        {activeTab === 'reels' && (
          <>
            {restrictedProfile ? (
              <div className="flex flex-col items-center justify-center py-16 text-center px-6">
                <Film className="w-12 h-12 text-muted-foreground mb-3" />
                <p className="text-sm text-muted-foreground">{t('noReelsYet')}</p>
              </div>
            ) : !canSeePosts ? (
              <div className="flex flex-col items-center justify-center py-16 text-center px-6">
                <Lock className="w-12 h-12 text-muted-foreground mb-3" />
                <p className="text-sm text-muted-foreground">Follow this account to see their reels.</p>
              </div>
            ) : reels.length === 0 && activeReelUploads.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center px-6">
                <Film className="w-12 h-12 text-muted-foreground mb-3" />
                <p className="text-sm text-muted-foreground">{t('noReelsYet')}</p>
                {isOwnProfile && (
                  <Button
                    className="mt-4 rounded-full font-bold"
                    style={{ background: 'linear-gradient(135deg, hsl(var(--p1)), hsl(var(--p2)))', border: 'none', color: 'white' }}
                    onClick={() => navigate('/create-reel')}
                  >
                    + {t('newReel')}
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-[2px]">
                {/* 1. YouTube-style Active Uploading Reels */}
                {activeReelUploads.map((job) => {
                  const p = Math.max(0, Math.min(100, Math.round(job.progress)));
                  return (
                    <div
                      key={job.id}
                      className="aspect-[9/16] w-full bg-gradient-to-br from-purple-950/70 to-neutral-950 border-2 border-primary/60 relative overflow-hidden flex flex-col items-center justify-between p-2 select-none shadow-lg"
                    >
                      {job.thumbnailUrl && job.thumbnailType === "video" ? (
                        <video
                          src={job.thumbnailUrl}
                          autoPlay
                          muted
                          loop
                          playsInline
                          className="absolute inset-0 w-full h-full object-cover brightness-[0.32]"
                        />
                      ) : job.thumbnailUrl ? (
                        <img
                          src={job.thumbnailUrl}
                          alt=""
                          className="absolute inset-0 w-full h-full object-cover brightness-[0.32]"
                        />
                      ) : null}
                      <div className="relative z-10 w-full flex justify-between items-center">
                        <span className="text-[9px] font-bold text-white bg-black/60 px-2 py-0.5 rounded-full flex items-center gap-1 border border-white/20">
                          <Film className="w-2.5 h-2.5 text-primary" />
                          Reel
                        </span>
                        <span className="text-[9px] font-bold text-primary-foreground bg-primary px-1.5 py-0.5 rounded-full font-mono shadow-xs">
                          {p}%
                        </span>
                      </div>
                      <div className="relative z-10 flex flex-col items-center justify-center my-auto">
                        <div className="relative w-14 h-14 sm:w-16 sm:h-16 flex items-center justify-center">
                          <svg className="w-full h-full -rotate-90" viewBox="0 0 36 36">
                            <path
                              className="text-white/20"
                              strokeWidth="3.2"
                              stroke="currentColor"
                              fill="none"
                              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                            />
                            <path
                              className="text-primary transition-all duration-200"
                              strokeDasharray={`${p}, 100`}
                              strokeWidth="3.2"
                              strokeLinecap="round"
                              stroke="currentColor"
                              fill="none"
                              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                            />
                          </svg>
                          <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-white border-r-white/50 animate-spin" />
                          <span className="absolute font-black text-xs sm:text-sm text-white font-mono drop-shadow">
                            {p}%
                          </span>
                        </div>
                        <span className="mt-1 text-[10px] font-bold text-white drop-shadow text-center">
                          Uploading…
                        </span>
                      </div>
                      <div className="relative z-10 w-full">
                        <div className="w-full bg-white/20 h-1 rounded-full overflow-hidden mb-1">
                          <div
                            className="h-full bg-gradient-to-r from-primary to-pink-500 transition-all duration-200"
                            style={{ width: `${p}%` }}
                          />
                        </div>
                        <p className="text-[9px] text-white/90 truncate font-medium">
                          {job.label}
                        </p>
                      </div>
                    </div>
                  );
                })}
                {reels.map(reel => (
                  <div key={reel.id} className="aspect-[9/16] w-full bg-gradient-to-br from-[#1a1429] via-[#0f0e17] to-[#1e1022] border border-white/5 overflow-hidden group relative cursor-pointer active:scale-[0.98] transition-all"
                    onClick={() => {
                      try { sessionStorage.setItem(`pg_profile_reels:${reel.user_id}`, JSON.stringify(reels)); } catch {}
                      navigate(`/reels?r=${reel.id}&from=profile&u=${reel.user_id}`);
                    }}>
                    {reel.thumbnail_url ? (
                      <ReelGridThumb reelId={reel.id} thumbnailUrl={reel.thumbnail_url} videoUrl={reel.video_url} ownerId={reel.user_id} canSave={isOwnProfile} className="transition-transform group-hover:scale-105" />
                    ) : (
                      isLegacyMediaUrl(reel.video_url) ? (
                        <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center bg-gradient-to-tr from-purple-900/30 to-pink-900/20">
                          <Film className="w-6 h-6 text-muted-foreground/60 mb-1" />
                          <span className="text-[10px] text-muted-foreground/75 truncate max-w-full">Reel</span>
                        </div>
                      ) : (
                        <div className="relative w-full h-full flex flex-col justify-between p-2 bg-gradient-to-tr from-indigo-950/60 via-zinc-900/80 to-purple-950/50">
                          <ReelGridThumb reelId={reel.id} videoUrl={reel.video_url} ownerId={reel.user_id} canSave={isOwnProfile} className="absolute inset-0 w-full h-full object-cover opacity-85" />
                          <div className="relative z-10 flex justify-end">
                            <span className="text-[9px] font-bold text-white/80 bg-black/45 px-1.5 py-0.5 rounded-full">Reel</span>
                          </div>
                          {reel.caption && (
                            <p className="relative z-10 text-[10px] text-white/90 font-medium line-clamp-2 leading-tight drop-shadow-sm">
                              {cleanDisplayCaption(reel.caption)}
                            </p>
                          )}
                        </div>
                      )
                    )}
                    <div className="absolute inset-0 bg-black/15 group-hover:bg-black/5 transition-colors flex items-center justify-center pointer-events-none">
                      <Play className="w-6 h-6 text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]" fill="white" />
                    </div>
                    <div className="absolute bottom-1 right-1.5 flex items-center gap-1 bg-black/60 rounded-full px-1.5 py-0.5 shadow-sm pointer-events-none">
                      <Play className="w-2.5 h-2.5 text-white" fill="white" />
                      <span className="text-white text-[10px] font-semibold">{reel.views_count || 0}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        {activeTab === 'videos' && (
          <>
            {restrictedProfile ? (
              <div className="flex flex-col items-center justify-center py-16 text-center px-6">
                <VideoIcon className="w-12 h-12 text-muted-foreground mb-3" />
                <p className="text-sm text-muted-foreground">अभी कोई video upload नहीं हुआ</p>
              </div>
            ) : !canSeePosts ? (
              <div className="flex flex-col items-center justify-center py-16 text-center px-6">
                <Lock className="w-12 h-12 text-muted-foreground mb-3" />
                <p className="text-sm text-muted-foreground">Follow this account to see their videos.</p>
              </div>
            ) : videos.length === 0 && activeVideoUploads.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center px-6">
                <VideoIcon className="w-12 h-12 text-muted-foreground mb-3" />
                <p className="text-sm text-muted-foreground">अभी कोई video upload नहीं हुआ</p>
                {isOwnProfile && (
                  <Button
                    className="mt-4 rounded-full font-bold"
                    style={{ background: 'linear-gradient(135deg, hsl(var(--p1)), hsl(var(--p2)))', border: 'none', color: 'white' }}
                    onClick={() => navigate('/upload-video')}
                  >
                    + Add Video Create
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 px-2 py-2">
                {/* 1. YouTube-style Active Uploading Videos */}
                {activeVideoUploads.map((job) => {
                  const p = Math.max(0, Math.min(100, Math.round(job.progress)));
                  return (
                    <div key={job.id} className="text-left w-full">
                      <div
                        className="relative w-full rounded-xl overflow-hidden bg-neutral-900 border-2 border-primary/60 shadow-md flex items-center justify-center"
                        style={{ aspectRatio: "16 / 9" }}
                      >
                        {job.thumbnailUrl ? (
                          <img
                            src={job.thumbnailUrl}
                            alt=""
                            className="absolute inset-0 w-full h-full object-cover brightness-[0.32]"
                          />
                        ) : (
                          <div className="absolute inset-0 bg-neutral-900" />
                        )}
                        <div className="relative z-10 flex flex-col items-center justify-center p-2">
                          <div className="relative w-12 h-12 flex items-center justify-center">
                            <svg className="w-full h-full -rotate-90" viewBox="0 0 36 36">
                              <path
                                className="text-white/20"
                                strokeWidth="3.2"
                                stroke="currentColor"
                                fill="none"
                                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                              />
                              <path
                                className="text-primary transition-all duration-200"
                                strokeDasharray={`${p}, 100`}
                                strokeWidth="3.2"
                                strokeLinecap="round"
                                stroke="currentColor"
                                fill="none"
                                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                              />
                            </svg>
                            <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-white border-r-white/50 animate-spin" />
                            <span className="absolute font-black text-[11px] text-white font-mono drop-shadow">
                              {p}%
                            </span>
                          </div>
                          <span className="mt-1 text-[10px] font-bold text-white drop-shadow">
                            Processing…
                          </span>
                        </div>
                        <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20">
                          <div
                            className="h-full bg-gradient-to-r from-primary to-pink-500 transition-all duration-200"
                            style={{ width: `${p}%` }}
                          />
                        </div>
                      </div>
                      <p className="mt-1.5 text-xs font-semibold text-foreground truncate">{job.label}</p>
                      <p className="text-[10px] text-primary font-medium">Processing • {p}%</p>
                    </div>
                  );
                })}
                {videos.map(v => (
                  <div key={v.id} className="relative">
                  <button
                    type="button"
                    onClick={() => navigate(`/videos/${v.id}`)}
                    className="w-full text-left"
                  >
                    <div className="relative w-full rounded-xl overflow-hidden bg-muted" style={{ aspectRatio: '16 / 9' }}>
                      {v.thumbnail_url ? (
                        <img src={v.thumbnail_url} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
                      ) : (
                        <LazyVideoThumb url={v.video_url} className="absolute inset-0 w-full h-full object-cover" />
                      )}
                      {formatDuration(v.duration_sec) && (
                        <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-white text-[10px] font-semibold">
                          {formatDuration(v.duration_sec)}
                        </span>
                      )}
                      {v.visibility === 'private' && (
                        <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-semibold flex items-center gap-1">
                          <Lock className="w-3 h-3" /> Private
                        </span>
                      )}
                    </div>
                    <p className={`mt-1 text-xs font-semibold text-foreground line-clamp-2 ${user?.id === v.user_id ? 'pr-6' : ''}`}>{v.title}</p>
                    <p className="text-[11px] text-muted-foreground">{formatVideoViews(v.views_count)} views</p>
                  </button>
                  {user?.id === v.user_id && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button type="button" aria-label="Video options" className="absolute right-0 top-[calc(100%-2.6rem)] p-1 rounded-full text-muted-foreground hover:bg-muted">
                          <MoreHorizontal className="w-4 h-4 rotate-90" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => openVideoEdit(v)}>Edit video</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleDeleteVideo(v)} className="text-destructive">Delete video</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      </PullToRefresh>

      <Dialog open={!!editVideo} onOpenChange={(open) => { if (!open) setEditVideo(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Edit video</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground">Title</label>
              <Input value={videoTitle} onChange={e => setVideoTitle(e.target.value)} maxLength={150} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground">Description</label>
              <Textarea value={videoDescription} onChange={e => setVideoDescription(e.target.value)} rows={3} maxLength={5000} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground">Thumbnail</label>
              <div className="relative w-full rounded-lg overflow-hidden bg-muted" style={{ aspectRatio: '16 / 9' }}>
                {(videoThumbFile || editVideo?.thumbnail_url) && (
                  <img src={videoThumbFile ? URL.createObjectURL(videoThumbFile) : editVideo?.thumbnail_url || ''} alt="" className="absolute inset-0 w-full h-full object-cover" />
                )}
              </div>
              <Input type="file" accept="image/*" onChange={e => setVideoThumbFile(e.target.files?.[0] || null)} />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEditVideo(null)}>Cancel</Button>
            <Button onClick={saveVideoEdit} disabled={savingVideo || !videoTitle.trim()}>{savingVideo ? 'Saving...' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Facebook 3-Dot Options Bottom Sheet */}
      {profile && (
        <FacebookProfileBottomSheet
          isOpen={bottomSheetOpen}
          onClose={() => setBottomSheetOpen(false)}
          profile={profile}
          isOwnProfile={isOwnProfile}
          onTriggerSearch={() => setShowSearch(true)}
          onBlockStateChange={(blocked) => setIsUserBlocked(blocked)}
        />
      )}
    </MobileLayout>
  );
};

export default ProfilePage;

