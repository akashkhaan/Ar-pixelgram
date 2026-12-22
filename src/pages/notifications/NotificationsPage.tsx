import { readScreenCache, writeScreenCache } from '@/lib/screenCache';
import React, { useCallback, useEffect, useState, useMemo } from 'react';
import { useStoryUsers } from '@/hooks/useStoryUsers';
import { ArrowLeft, Bell, CheckCheck, Loader2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import PullToRefresh from '@/components/common/PullToRefresh';
import MobileLayout from '@/components/layouts/MobileLayout';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/db/supabase';
import useGoBack from '@/hooks/use-go-back';
import { useBrowserNotifications } from '@/hooks/useBrowserNotifications';
import { cn } from '@/lib/utils';
import { withTimeout } from '@/lib/withTimeout';
import {
  acceptFollowRequest,
  createNotification,
  followUser,
  getNotifications,
  getPendingFollowRequests,
  markNotificationsRead,
  rejectFollowRequest,
  unfollowUser,
} from '@/services/api';
import type { Notification, Profile } from '@/types/types';

const AV = [
  ['#FF8A00', '#E8175D'],
  ['#7C5CFF', '#2F8BFF'],
  ['#00B894', '#2F8BFF'],
  ['#D946EF', '#FF3D7F'],
  ['#F59E0B', '#EF4444'],
  ['#06B6D4', '#7C5CFF'],
];

// Video frame preview for reels / videos
const VideoThumbnail: React.FC<{ videoUrl: string }> = ({ videoUrl }) => {
  const [posterUrl, setPosterUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!videoUrl) return;
    let active = true;
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous';
    v.muted = true;
    v.playsInline = true;
    v.preload = 'metadata';
    v.src = videoUrl.includes('#') ? videoUrl : `${videoUrl}#t=0.001`;

    const handleCapture = () => {
      try {
        if (!active) return;
        if (v.videoWidth > 0 && v.videoHeight > 0) {
          const canvas = document.createElement('canvas');
          canvas.width = Math.min(v.videoWidth, 240);
          canvas.height = Math.min(v.videoHeight, 320);
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const data = canvas.toDataURL('image/jpeg', 0.85);
            if (data && data.length > 80) {
              setPosterUrl(data);
              return;
            }
          }
        }
      } catch {
        // Fallback to video element below if canvas is blocked
      }
    };

    v.addEventListener('loadeddata', handleCapture, { once: true });
    v.addEventListener('seeked', handleCapture, { once: true });
    v.load();

    return () => {
      active = false;
      v.removeEventListener('loadeddata', handleCapture);
      v.removeEventListener('seeked', handleCapture);
      v.src = '';
    };
  }, [videoUrl]);

  if (posterUrl) {
    return <img src={posterUrl} alt="Reel frame" className="w-full h-full object-cover" />;
  }

  return (
    <video
      src={videoUrl.includes('#') ? videoUrl : `${videoUrl}#t=0.001`}
      preload="metadata"
      muted
      playsInline
      className="w-full h-full object-cover pointer-events-none"
    />
  );
};

// Media thumbnail on the right side of notifications (Reel, Story, Post)
const MediaThumbnail: React.FC<{
  notif: Notification;
  onOpenReel: (notif: Notification, e: React.MouseEvent) => void;
  onOpenPost: (notif: Notification, e: React.MouseEvent) => void;
  onOpenStory: (notif: Notification, e: React.MouseEvent) => void;
  onOpenVideo: (notif: Notification, e: React.MouseEvent) => void;
}> = ({ notif, onOpenReel, onOpenPost, onOpenStory, onOpenVideo }) => {
  const [imgError, setImgError] = useState(false);

  const isLongVideo = notif.media_item?.kind === 'video';
  const isReel = !isLongVideo && (
    notif.type === 'reel_like' ||
    notif.type === 'reel_comment_like' ||
    notif.type === 'reel_mention' ||
    notif.type === 'reel_comment' ||
    notif.type === 'new_reel' ||
    notif.media_item?.kind === 'reel' ||
    (notif.type === 'like' && notif.media_item?.media_type === 'video') ||
    (notif.type === 'comment' && notif.media_item?.media_type === 'video'));

  const isStory =
    notif.type === 'story_like' ||
    notif.type === 'story_reply' ||
    notif.type === 'new_story' ||
    notif.media_item?.kind === 'story';

  // Video post/story ka image_url asal me .mp4 hota hai — use <img> me nahi, video frame se photo banao
  const looksVideo = (u?: string | null) => !!u && /\.(mp4|mov|m4v|webm|3gp)(\?|#|$)/i.test(u);
  const rawImage =
    notif.media_item?.thumbnail_url ||
    notif.media_item?.image_url ||
    notif.post?.image_url ||
    null;
  const imageUrl = !imgError && rawImage && !looksVideo(rawImage) ? rawImage : null;

  const videoUrl =
    notif.media_item?.video_url ||
    [notif.media_item?.image_url, notif.post?.image_url, notif.media_item?.thumbnail_url].find(looksVideo) ||
    null;

  // Pehle jaisa: jis notification ka post/story/reel hai uska dabba hamesha dikhe
  const hasAnyMedia = !!(imageUrl || videoUrl || notif.post_id || notif.media_item || notif.post);
  if (!hasAnyMedia) return null;

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isLongVideo) {
      onOpenVideo(notif, e);
    } else if (isReel) {
      onOpenReel(notif, e);
    } else if (isStory) {
      onOpenStory(notif, e);
    } else {
      onOpenPost(notif, e);
    }
  };

  if (isReel) {
    return (
      <div
        onClick={handleClick}
        title="Watch reel"
        className="reel cursor-pointer active:scale-95 transition-transform"
      >
        {imageUrl ? (
          <img
            src={imageUrl}
            alt="Reel"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover"
          />
        ) : videoUrl ? (
          <VideoThumbnail videoUrl={videoUrl} />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-[#1B1334]">
            <svg viewBox="0 0 24 24" className="w-5 h-5 fill-white/40">
              <path d="M6 4l14 8-14 8z" />
            </svg>
          </div>
        )}
        <svg viewBox="0 0 24 24">
          <path d="M6 4l14 8-14 8z" />
        </svg>
      </div>
    );
  }

  if (isStory) {
    return (
      <div
        onClick={handleClick}
        title="View story"
        className="reel cursor-pointer active:scale-95 transition-transform"
      >
        {imageUrl ? (
          <img
            src={imageUrl}
            alt="Story"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover"
          />
        ) : videoUrl ? (
          <VideoThumbnail videoUrl={videoUrl} />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-[#1B1334]">
            <div className="w-5 h-5 rounded-full border-2 border-white/40" />
          </div>
        )}
      </div>
    );
  }

  // Regular post thumbnail (square)
  return (
    <div
      onClick={handleClick}
      title="View post"
      className="post-thumb shrink-0 w-[44px] h-[44px] rounded-[10px] overflow-hidden bg-[#1B1334] shadow-[0_0_0_1px_rgba(255,255,255,0.14)] cursor-pointer active:scale-95 transition-transform"
    >
      {imageUrl ? (
        <img
          src={imageUrl}
          alt="Post"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover"
        />
      ) : videoUrl ? (
        <VideoThumbnail videoUrl={videoUrl} />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-[#1B1334]">
          <svg viewBox="0 0 24 24" className="w-4 h-4 stroke-white/40 stroke-2 fill-none">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <polyline points="21 15 16 10 5 21" />
          </svg>
        </div>
      )}
    </div>
  );
};

function hashUser(u: string): number {
  let h = 0;
  for (let i = 0; i < u.length; i++) {
    h += u.charCodeAt(i);
  }
  return Math.abs(h);
}

function formatTimeAgo(dateStr: string): string {
  try {
    const diff = Math.max(0, Date.now() - new Date(dateStr).getTime());
    const sec = Math.floor(diff / 1000);
    if (sec < 60) return 'now';
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m`;
    const hrs = Math.floor(min / 60);
    if (hrs < 24) return `${hrs}h`;
    const days = Math.floor(hrs / 24);
    if (days < 7) return `${days}d`;
    const weeks = Math.floor(days / 7);
    if (weeks < 5) return `${weeks}w`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo`;
    return `${Math.floor(days / 365)}y`;
  } catch {
    return '1d';
  }
}

// Notification tag badge on avatar bottom-right corner
const TagIcon: React.FC<{ type: Notification['type'] }> = ({ type }) => {
  if (type === 'like' || type === 'reel_like' || type === 'story_like' || type === 'comment_like' || type === 'reel_comment_like' || type === 'video_comment_like' || type === 'video_like') {
    return (
      <span className="tag like" title="Like">
        <svg viewBox="0 0 24 24" className="w-[11px] h-[11px]">
          <path d="M12 21s-7-4.6-9.3-9.2C1 8.3 3 4.5 6.6 4.5c2 0 3.6 1.1 5.4 3 1.8-1.9 3.4-3 5.4-3C21 4.5 23 8.3 21.3 11.8 19 16.4 12 21 12 21z" fill="#fff" />
        </svg>
      </span>
    );
  }

  if (type === 'comment' || type === 'reel_comment' || type === 'comment_reply') {
    return (
      <span className="tag comment" title="Comment">
        <svg viewBox="0 0 24 24" className="w-[11px] h-[11px]">
          <path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-5.4A8 8 0 1 1 21 12z" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }

  if (type === 'mention' || type === 'group_mention' || type === 'reel_mention' || type === 'video_mention') {
    return (
      <span className="tag mention" title="Mention">
        <svg viewBox="0 0 24 24" className="w-[11px] h-[11px]">
          <circle cx="12" cy="12" r="3.5" stroke="#fff" strokeWidth="2.5" fill="none" />
          <path d="M15.5 12v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.4 6.8" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        </svg>
      </span>
    );
  }

  if (type === 'follow' || type === 'follow_request' || type === 'follow_accepted') {
    return (
      <span className="tag follow" title="Follow">
        <svg viewBox="0 0 24 24" className="w-[11px] h-[11px]">
          <path d="M12 5v14M5 12h14" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }

  if (type === 'message' || type === 'group_message') {
    return (
      <span className="tag" style={{ background: '#38BDF8' }} title="Message">
        <svg viewBox="0 0 24 24" className="w-[11px] h-[11px]">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }
  if (type === 'new_reel' || type === 'new_post' || type === 'new_story' || type === 'new_video') {
    return (
      <span className="tag" style={{ background: '#F59E0B' }} title="New">
        <svg viewBox="0 0 24 24" className="w-[11px] h-[11px]">
          <polygon points="5 3 19 12 5 21 5 3" fill="#fff" />
        </svg>
      </span>
    );
  }
  // fallback/system/default
  return (
    <span className="tag" style={{ background: '#6366F1' }} title="Alert">
      <svg viewBox="0 0 24 24" className="w-[11px] h-[11px]">
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
};

const NotificationsPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const storyUsers = useStoryUsers();
  const goBack = useGoBack('/home');

  // Pichhli baar ki notifications turant dikhao; nayi peeche se aakar badal deti hain.
  const [cachedNotifs] = useState(() => readScreenCache<Notification[]>(user ? `notifs:${user.id}` : null));
  const [notifications, setNotifications] = useState<Notification[]>(cachedNotifs ?? []);
  const [loading, setLoading] = useState(!cachedNotifs);
  const [followMap, setFollowMap] = useState<Record<string, 'accepted' | 'pending' | null>>({});
  const [followLoading, setFollowLoading] = useState<Record<string, boolean>>({});

  // Browser system push notification hook
  useBrowserNotifications(user?.id);

  // Load notifications and follow statuses
  const load = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    try {
      const notifs = await withTimeout(getNotifications(user.id), 20000);
      setNotifications(notifs);
      writeScreenCache(`notifs:${user.id}`, notifs);
      setLoading(false);

      // Fetch follow status for all actors in the notifications list
      const actorIds = Array.from(
        new Set(notifs.map(n => n.actor_id).filter(Boolean))
      ) as string[];

      if (actorIds.length > 0) {
        const { data: followRows } = await withTimeout(Promise.resolve(supabase
          .from('follows')
          .select('following_id, status')
          .eq('follower_id', user.id)
          .in('following_id', actorIds)), 10000);

        const map: Record<string, 'accepted' | 'pending' | null> = {};
        (followRows || []).forEach((row: { following_id: string; status: 'accepted' | 'pending' }) => {
          map[row.following_id] = row.status;
        });
        setFollowMap(map);
      }

      // Mark unread notifications as read in background after viewing
      void markNotificationsRead(user.id).catch(() => {});
    } catch (e) {
      console.error('notifications load failed', e);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  // Realtime subscription for incoming notifications
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel(`notifs-page-${user.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
        () => {
          void load();
        }
      )
      .subscribe();
    return () => {
      void channel.unsubscribe();
    };
  }, [user, load]);

  // Calculate unread count
  const unreadCount = useMemo(() => {
    return notifications.filter(n => !n.is_read).length;
  }, [notifications]);

  // Follow back / toggle follow handler
  const handleToggleFollow = async (actor: Profile | undefined, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user || !actor?.user_id) return;

    const actorId = actor.user_id;
    const currentStatus = followMap[actorId];
    setFollowLoading(prev => ({ ...prev, [actorId]: true }));

    try {
      if (currentStatus === 'accepted' || currentStatus === 'pending') {
        await unfollowUser(actorId, user.id);
        setFollowMap(prev => ({ ...prev, [actorId]: null }));
        toast.success(`Unfollowed @${actor.username || 'user'}`);
      } else {
        await followUser(actorId, !!actor.is_private);
        if (actor.is_private) {
          setFollowMap(prev => ({ ...prev, [actorId]: 'pending' }));
          await createNotification(actorId, 'follow_request', user.id).catch(() => {});
          toast.success(`Follow request sent to @${actor.username || 'user'}`);
        } else {
          setFollowMap(prev => ({ ...prev, [actorId]: 'accepted' }));
          await createNotification(actorId, 'follow', user.id).catch(() => {});
          toast.success(`Started following @${actor.username || 'user'}`);
        }
      }
    } catch (err) {
      console.error('Follow action failed:', err);
      toast.error('Could not update follow status');
    } finally {
      setFollowLoading(prev => ({ ...prev, [actorId]: false }));
    }
  };

  // Follow request Accept
  const handleAcceptFollow = async (notif: Notification, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!notif.actor_id || !user) return;
    try {
      const requests = await getPendingFollowRequests(user.id);
      const req = requests.find(r => r.follower_id === notif.actor_id);
      if (req) {
        await acceptFollowRequest(req.id);
        await createNotification(notif.actor_id, 'follow_accepted', user.id).catch(() => {});
        toast.success('Follow request accepted');
        void load();
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to accept follow request');
    }
  };

  // Follow request Decline
  const handleRejectFollow = async (notif: Notification, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!notif.actor_id || !user) return;
    try {
      const requests = await getPendingFollowRequests(user.id);
      const req = requests.find(r => r.follower_id === notif.actor_id);
      if (req) {
        await rejectFollowRequest(req.id);
        toast.success('Follow request deleted');
        void load();
      }
    } catch (err) {
      console.error(err);
      toast.error('Failed to reject follow request');
    }
  };

  // Mark all as read manually
  const handleMarkAllRead = async () => {
    if (!user) return;
    try {
      await markNotificationsRead(user.id);
      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
      toast.success('All notifications marked as read');
    } catch {
      toast.error('Failed to mark all as read');
    }
  };

  // Open notification target (reel, post, profile, story, chat)
  const openNotification = (notif: Notification) => {
    switch (notif.type) {
      case 'reel_like':
        if (notif.post_id) navigate(`/reels?r=${notif.post_id}`);
        else navigate('/reels');
        return;
      case 'reel_comment_like':
      case 'reel_mention':
        if (notif.post_id) navigate(`/reels?r=${notif.post_id}&comments=1${notif.comment_id ? `&c=${notif.comment_id}` : ''}`);
        else navigate('/reels');
        return;
      case 'new_video':
      case 'video_like':
      case 'video_comment':
      case 'video_comment_like':
      case 'video_mention':
        if (notif.post_id) {
          navigate(`/videos/${notif.post_id}${notif.comment_id ? `?comment=${notif.comment_id}` : ''}`);
        } else {
          navigate('/videos');
        }
        return;
      case 'comment_like':
      case 'mention':
        if (notif.post_id) {
          navigate(`/post/${notif.post_id}${notif.comment_id ? `?comment=${notif.comment_id}` : ''}`);
        } else if (notif.actor_id) {
          navigate(`/profile/${notif.actor_id}`);
        }
        return;
      case 'reel_comment':
      case 'comment_reply':
        if (notif.post_id) navigate(`/reels?r=${notif.post_id}&comments=1`);
        else navigate('/reels');
        return;
      case 'story_like':
      case 'story_reply':
        if (notif.message && notif.message.toLowerCase().includes('note')) {
          navigate(`/chat?noteId=${notif.post_id || ''}`);
        } else if (notif.post_id) {
          navigate(`/stories?id=${notif.post_id}`);
        } else if (notif.actor_id) {
          navigate(`/profile/${notif.actor_id}`);
        }
        return;
      case 'message':
        if (notif.actor_id) navigate(`/chat/${notif.actor_id}`);
        return;
      case 'new_story':
        if (notif.actor_id) navigate(`/stories?u=${notif.actor_id}`);
        else navigate('/stories');
        return;
      case 'like':
      case 'comment':
        if (isReelNotification(notif)) {
          if (notif.post_id) {
            navigate(`/reels?r=${notif.post_id}${notif.type === 'comment' ? '&comments=1' : ''}`);
          } else {
            navigate('/reels');
          }
          return;
        }
        if (notif.post_id) navigate(`/post/${notif.post_id}`);
        else if (notif.actor_id) navigate(`/profile/${notif.actor_id}`);
        return;
      case 'new_reel':
        if (notif.post_id) navigate(`/reels?r=${notif.post_id}`);
        else navigate('/reels');
        return;
      case 'new_post':
        if (notif.post_id) navigate(`/post/${notif.post_id}`);
        else if (notif.actor_id) navigate(`/profile/${notif.actor_id}`);
        return;
      case 'follow':
      case 'follow_accepted':
      case 'follow_request':
        if (notif.actor_id) navigate(`/profile/${notif.actor_id}`);
        return;
      default:
        if (notif.post_id) navigate(`/post/${notif.post_id}`);
        else if (notif.actor_id) navigate(`/profile/${notif.actor_id}`);
        return;
    }
  };

  // Open reel directly from the side reel thumbnail
  const openReel = (notif: Notification, e: React.MouseEvent) => {
    e.stopPropagation();
    if (notif.post_id) {
      const withComments = notif.type === 'reel_comment' || notif.type === 'comment_reply';
      navigate(`/reels?r=${notif.post_id}${withComments ? '&comments=1' : ''}`);
    } else {
      navigate('/reels');
    }
  };

  // Group notifications into Today, This week, and Earlier
  const grouped = useMemo(() => {
    const res: { Today: Notification[]; 'This week': Notification[]; Earlier: Notification[] } = {
      Today: [],
      'This week': [],
      Earlier: [],
    };
    notifications.forEach(notif => {
      const diffHours = (Date.now() - new Date(notif.created_at).getTime()) / (1000 * 60 * 60);
      if (diffHours < 24) {
        res.Today.push(notif);
      } else if (diffHours < 24 * 7) {
        res['This week'].push(notif);
      } else {
        res.Earlier.push(notif);
      }
    });
    return res;
  }, [notifications]);

  // Determine whether this notification should show a reel thumbnail
  const isReelNotification = (notif: Notification) => {
    if (notif.media_item?.kind === 'video') return false;
    return (
      notif.type === 'reel_like' ||
      notif.type === 'reel_comment_like' ||
      notif.type === 'reel_mention' ||
      notif.type === 'reel_comment' ||
      notif.type === 'new_reel' ||
      notif.media_item?.kind === 'reel' ||
      (notif.type === 'like' && notif.media_item?.media_type === 'video') ||
      (notif.type === 'comment' && notif.media_item?.media_type === 'video')
    );
  };

  // Determine whether this notification should show a post thumbnail
  const isPostNotification = (notif: Notification) => {
    if (isReelNotification(notif)) return false;
    return !!(notif.post?.image_url || notif.media_item?.image_url || notif.media_item?.thumbnail_url);
  };

  // Render individual notification row
  const renderNotificationRow = (notif: Notification, index: number) => {
    const actor = notif.actor;
    const actorHasStory = !!notif.actor_id && storyUsers.has(notif.actor_id);
    const username = actor?.username || 'user';
    const timeAgo = formatTimeAgo(notif.created_at);
    const isUnread = !notif.is_read;
    const actorHash = hashUser(username);
    const avColors = AV[actorHash % AV.length];
    const isFollowType = notif.type === 'follow' || notif.type === 'follow_accepted';
    const isReqType = notif.type === 'follow_request';
    const hasReel = isReelNotification(notif);
    const hasPost = isPostNotification(notif);

    // Follow status
    const status = notif.actor_id ? followMap[notif.actor_id] : null;
    const isFollowing = status === 'accepted';
    const isPending = status === 'pending';
    const isActionLoading = notif.actor_id ? !!followLoading[notif.actor_id] : false;

    return (
      <div
        key={notif.id}
        onClick={() => openNotification(notif)}
        className={cn('n', isUnread && 'unread')}
        style={{ '--d': Math.min(index, 15) } as React.CSSProperties}
      >
        {/* Avatar with tag badge */}
        <div className={`av ${actorHasStory ? 'rounded-full' : ''}`} style={actorHasStory ? { boxShadow: '0 0 0 3px #ef4444' } : undefined}>
          <div
            onClick={e => {
              e.stopPropagation();
              if (notif.actor_id && actorHasStory) { navigate(`/stories?u=${notif.actor_id}`); return; }
              if (notif.actor_id) navigate(`/profile/${notif.actor_id}`);
            }}
            className="ph cursor-pointer active:scale-95 transition-transform"
          >
            {actor?.avatar_url ? (
              <img src={actor.avatar_url} alt={username} className="w-full h-full object-cover" />
            ) : (
              <svg className="p" viewBox="0 0 56 56">
                <defs>
                  <linearGradient id={`g-${notif.id}`} x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor={avColors[0]} />
                    <stop offset="100%" stopColor={avColors[1]} />
                  </linearGradient>
                </defs>
                <rect width="56" height="56" fill={`url(#g-${notif.id})`} />
                <circle cx="28" cy="22" r="9.5" fill="#fff" fillOpacity="0.92" />
                <path d="M8 56c0-12 8.5-20 20-20s20 8 20 20z" fill="#fff" fillOpacity="0.92" />
              </svg>
            )}
          </div>
          <TagIcon type={notif.type} />
        </div>

        {/* Text body */}
        <div className="body">
          <b
            onClick={e => {
              e.stopPropagation();
              if (notif.actor_id) navigate(`/profile/${notif.actor_id}`);
            }}
            className="cursor-pointer hover:underline"
          >
            {username}
          </b>
          {isReqType && ' requested to follow you.'}
          {notif.type === 'follow' && ' started following you.'}
          {notif.type === 'follow_accepted' && ' accepted your follow request.'}
          {notif.type === 'reel_like' && ' liked your reel.'}
          {notif.type === 'like' && (hasReel ? ' liked your reel.' : ' liked your post.')}
          {notif.type === 'story_like' && ' liked your story.'}
          {notif.type === 'reel_comment' && ' commented on your reel:'}
          {notif.type === 'comment' && (hasReel ? ' commented on your reel:' : ' commented on your post:')}
          {notif.type === 'comment_reply' && ' replied to your comment:'}
          {notif.type === 'story_reply' && ' replied to your story:'}
          {(notif.type === 'mention' || notif.type === 'group_mention') && ' mentioned you in a comment:'}
          {notif.type === 'new_story' && ' added a new story.'}
          {notif.type === 'new_reel' && ' shared a new reel.'}
          {notif.type === 'new_post' && ' shared a new post.'}
          {notif.type === 'new_video' && ' uploaded a new video.'}
          {notif.type === 'video_like' && ' liked your video.'}
          {notif.type === 'video_comment' && ' commented on your video:'}
          {notif.type === 'message' && ' sent you a message:'}
          {notif.type === 'group_message' && ' sent a group message:'}
          {notif.type === 'group_call' && ' started a group call.'}
          {notif.type === 'verified' && ' verified your account.'}
          {notif.type === 'broadcast' && `: ${notif.message || ''}`}
          {!isReqType &&
            notif.type !== 'follow' &&
            notif.type !== 'follow_accepted' &&
            notif.type !== 'reel_like' &&
            notif.type !== 'like' &&
            notif.type !== 'story_like' &&
            notif.type !== 'reel_comment' &&
            notif.type !== 'comment' &&
            notif.type !== 'comment_reply' &&
            notif.type !== 'story_reply' &&
            notif.type !== 'mention' &&
            notif.type !== 'group_mention' &&
            notif.type !== 'new_story' &&
            notif.type !== 'new_reel' &&
            notif.type !== 'new_post' &&
            notif.type !== 'new_video' &&
            notif.type !== 'video_like' &&
            notif.type !== 'video_comment' &&
            notif.type !== 'message' &&
            notif.type !== 'group_message' &&
            notif.type !== 'group_call' &&
            notif.type !== 'verified' &&
            notif.type !== 'broadcast' &&
            (notif.message ? `: ${notif.message}` : ' sent you a notification.')}

          <span className="t"> {timeAgo}</span>

          {/* Comment / message text snippet */}
          {notif.message &&
            (notif.type === 'comment' ||
              notif.type === 'reel_comment' ||
              notif.type === 'comment_reply' ||
              notif.type === 'story_reply' ||
              notif.type === 'mention' ||
              notif.type === 'group_mention' ||
              notif.type === 'message' ||
              notif.type === 'group_message') && <span className="cm">{notif.message}</span>}
        </div>

        {/* Side Actions or Media Thumbnail */}
        {/* 1. Follow Request: Confirm / Delete */}
        {isReqType && (
          <div className="acts">
            <button
              type="button"
              onClick={e => handleAcceptFollow(notif, e)}
              className="btn"
            >
              Confirm
            </button>
            <button
              type="button"
              onClick={e => handleRejectFollow(notif, e)}
              className="btn on"
            >
              Delete
            </button>
          </div>
        )}

        {/* 2. Follow: Follow back button */}
        {!isReqType && isFollowType && actor?.user_id && actor.user_id !== user?.id && (
          <button
            type="button"
            disabled={isActionLoading}
            onClick={e => handleToggleFollow(actor, e)}
            className={cn('btn', (isFollowing || isPending) && 'on')}
          >
            {isActionLoading ? (
              <Loader2 className="w-4 h-4 animate-spin mx-2" />
            ) : isFollowing ? (
              'Following'
            ) : isPending ? (
              'Requested'
            ) : (
              'Follow back'
            )}
          </button>
        )}

        {/* 3. Media Thumbnail (Reel / Post / Story) */}
        {!isReqType && !isFollowType && (
          <MediaThumbnail
            notif={notif}
            onOpenReel={openReel}
            onOpenPost={(n, e) => {
              e.stopPropagation();
              if (n.post_id) navigate(`/post/${n.post_id}`);
            }}
            onOpenStory={(n, e) => {
              e.stopPropagation();
              if (n.post_id) navigate(`/stories?id=${n.post_id}`);
              else if (n.actor_id) navigate(`/stories?u=${n.actor_id}`);
            }}
            onOpenVideo={(n, e) => {
              e.stopPropagation();
              if (n.post_id) navigate(`/videos/${n.post_id}`);
            }}
          />
        )}
      </div>
    );
  };

  const sections: ('Today' | 'This week' | 'Earlier')[] = ['Today', 'This week', 'Earlier'];

  return (
    <MobileLayout hideHeader autoHideNav>
      <style>{`
        .notifs-theme {
          --bg: hsl(var(--background));
          --s1: hsl(var(--card));
          --s2: hsl(var(--secondary));
          --ink: hsl(var(--foreground));
          --mute: hsl(var(--muted-foreground));
          --line: hsl(var(--border));
          --pink: #FF3D7F;
          --blue: #38BDF8;
          background: var(--bg);
          color: var(--ink);
          font-family: "Bricolage Grotesque", system-ui, -apple-system, sans-serif;
          line-height: 1.35;
          min-height: 100vh;
        }
        .notifs-theme .wrap {
          max-width: 580px;
          margin: 0 auto;
          padding-bottom: 0;
        }
        .notifs-theme header {
          position: sticky;
          top: 0;
          z-index: 20;
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 18px 18px 14px;
          background: hsl(var(--background) / 0.88);
          backdrop-filter: blur(14px);
          -webkit-backdrop-filter: blur(14px);
          border-bottom: 1px solid var(--line);
        }
        .notifs-theme h1 {
          font-size: 28px;
          font-weight: 800;
          letter-spacing: -0.035em;
          color: var(--ink);
        }
        .notifs-theme #count {
          min-width: 32px;
          height: 32px;
          padding: 0 10px;
          border-radius: 99px;
          background: var(--pink);
          color: #fff;
          font-weight: 800;
          font-size: 15px;
          display: grid;
          place-items: center;
          box-shadow: 0 0 0 4px rgba(255, 61, 127, 0.2);
        }
        .notifs-theme h2 {
          font-size: 14.5px;
          font-weight: 600;
          color: var(--mute);
          padding: 18px 18px 6px;
        }
        .notifs-theme .list {
          margin: 0 8px;
          display: flex;
          flex-direction: column;
          gap: 5px;
        }
        .notifs-theme .n {
          position: relative;
          display: flex;
          align-items: center;
          gap: 13px;
          padding: 12px 12px 12px 14px;
          border-radius: 20px;
          background: transparent;
          transition: background 0.2s;
          animation: notifIn 0.45s cubic-bezier(0.2, 0.8, 0.2, 1) backwards;
          animation-delay: calc(var(--d, 0) * 40ms);
          cursor: pointer;
        }
        .notifs-theme .n:hover {
          background: var(--s1);
        }
        .notifs-theme .n.unread {
          background: var(--s1);
        }
        .notifs-theme .n.unread::before {
          content: "";
          position: absolute;
          left: 4px;
          top: 50%;
          width: 6px;
          height: 6px;
          margin-top: -3px;
          border-radius: 50%;
          background: var(--pink);
        }
        @keyframes notifIn {
          from { opacity: 0; transform: translateY(12px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .notifs-theme .av {
          flex: none;
          position: relative;
          width: 52px;
          height: 52px;
        }
        .notifs-theme .av .ph {
          width: 52px;
          height: 52px;
          border-radius: 50%;
          overflow: hidden;
          display: block;
          border: 2px solid var(--bg);
        }
        .notifs-theme .av svg.p {
          width: 100%;
          height: 100%;
          display: block;
        }
        .notifs-theme .n.unread .av .ph {
          box-shadow: 0 0 0 2px var(--pink);
        }
        .notifs-theme .tag {
          position: absolute;
          right: -3px;
          bottom: -3px;
          width: 22px;
          height: 22px;
          border-radius: 50%;
          display: grid;
          place-items: center;
          border: 2.5px solid var(--bg);
          color: #fff;
        }
        .notifs-theme .n.unread .tag {
          border-color: var(--s1);
        }
        .notifs-theme .tag.like { background: var(--pink); }
        .notifs-theme .tag.comment { background: var(--blue); }
        .notifs-theme .tag.mention { background: #8B6CFF; }
        .notifs-theme .tag.follow { background: #10B981; }

        .notifs-theme .body {
          flex: 1;
          min-width: 0;
          font-size: 15px;
          color: var(--ink);
        }
        .notifs-theme .body b {
          font-weight: 800;
          color: var(--ink);
        }
        .notifs-theme .body .t {
          color: var(--mute);
          font-size: 13.5px;
          white-space: nowrap;
        }
        .notifs-theme .cm {
          display: block;
          margin-top: 3px;
          color: var(--ink);
          font-size: 14px;
          overflow: hidden;
          text-overflow: ellipsis;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
        }
        .notifs-theme .reel {
          flex: none;
          position: relative;
          width: 44px;
          height: 60px;
          border-radius: 10px;
          overflow: hidden;
          background: var(--s1);
          box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.14);
        }
        .notifs-theme .reel::after {
          content: "";
          position: absolute;
          inset: 0;
          background: linear-gradient(to top, rgba(0, 0, 0, 0.55), transparent 55%);
          pointer-events: none;
        }
        .notifs-theme .reel svg {
          position: absolute;
          z-index: 2;
          left: 5px;
          bottom: 5px;
          width: 12px;
          height: 12px;
          fill: #fff;
          filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.6));
        }
        .notifs-theme .post-thumb {
          flex: none;
          position: relative;
          width: 44px;
          height: 44px;
          border-radius: 10px;
          overflow: hidden;
          background: var(--s1);
          box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.14);
        }
        .notifs-theme .btn {
          flex: none;
          padding: 8px 16px;
          border-radius: 99px;
          background: var(--pink);
          color: #fff;
          font-weight: 800;
          font-size: 13.5px;
          transition: transform 0.15s, opacity 0.15s;
          border: 0;
          cursor: pointer;
        }
        .notifs-theme .btn:active {
          transform: scale(0.94);
        }
        .notifs-theme .btn.on {
          background: var(--s2);
          color: var(--ink);
          font-weight: 600;
        }
        .notifs-theme .acts {
          display: flex;
          gap: 6px;
          flex: none;
        }
        .notifs-theme .acts .btn:last-child {
          background: var(--s2);
          color: var(--ink);
          font-weight: 600;
        }
        .notifs-theme .empty {
          text-align: center;
          padding: 90px 24px;
          color: var(--mute);
        }
        .notifs-theme .empty p {
          font-size: 19px;
          font-weight: 800;
          color: var(--ink);
          margin-bottom: 6px;
        }
        @media (max-width: 400px) {
          .notifs-theme .acts { flex-direction: column; }
          .notifs-theme .body { font-size: 14.5px; }
        }
        @media (prefers-reduced-motion: reduce) {
          .notifs-theme * { animation: none !important; transition: none !important; }
        }
      `}</style>

      <PullToRefresh onRefresh={load}>
        <div className="notifs-theme">
          <div className="wrap">
            {/* Header matching HTML style */}
            <header>
              <button
                type="button"
                onClick={goBack}
                className="w-9 h-9 rounded-full hover:bg-[var(--s1)] active:scale-95 flex items-center justify-center transition-all text-[var(--ink)]"
                aria-label="Back"
              >
                <ArrowLeft className="w-5 h-5 text-[var(--ink)]" />
              </button>
              <h1 className="flex-1">Notifications</h1>
              {unreadCount > 0 && <span id="count">{unreadCount}</span>}
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  title="Mark all as read"
                  className="w-9 h-9 rounded-full hover:bg-[var(--s1)] active:scale-95 flex items-center justify-center transition-all text-[var(--mute)] hover:text-[var(--ink)]"
                >
                  <CheckCheck className="w-5 h-5" />
                </button>
              )}
            </header>

            {/* Content List */}
            {loading ? (
              <div className="list pt-4">
                {Array.from({ length: 7 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3.5 px-3 py-3 rounded-[20px] bg-[var(--s1)]/40 animate-pulse">
                    <div className="w-[52px] h-[52px] rounded-full bg-[var(--s2)] shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 w-44 bg-[var(--s2)] rounded-full" />
                      <div className="h-3 w-24 bg-[var(--s2)]/70 rounded-full" />
                    </div>
                    <div className="w-16 h-8 rounded-full bg-[var(--s2)] shrink-0" />
                  </div>
                ))}
              </div>
            ) : notifications.length === 0 ? (
              <div className="empty">
                <div className="w-16 h-16 rounded-full bg-[var(--s1)] mx-auto mb-4 flex items-center justify-center text-[var(--pink)]">
                  <Bell className="w-8 h-8" />
                </div>
                <p>No notifications yet</p>
                <span>When someone follows you, likes or comments on your reels, you'll see them here.</span>
              </div>
            ) : (
              <main>
                {sections.map(section => {
                  const items = grouped[section];
                  if (!items || items.length === 0) return null;

                  return (
                    <div key={section}>
                      <h2>{section}</h2>
                      <div className="list">
                        {items.map((notif: Notification, index: number) => renderNotificationRow(notif, index))}
                      </div>
                    </div>
                  );
                })}
              </main>
            )}
          </div>
        </div>
      </PullToRefresh>
    </MobileLayout>
  );
};

export default NotificationsPage;
