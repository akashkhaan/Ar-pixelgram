import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import StoryRing from '@/components/common/StoryRing';
import { SmartImage } from '@/components/common/SmartMedia';
import InstagramShareSheet from '@/components/common/InstagramShareSheet';
import PhotoViewer from '@/components/common/PhotoViewer';
import { useAuth } from '@/contexts/AuthContext';
import { likePost, unlikePost, createNotification, cleanDisplayCaption, deletePost, reportPost, REEL_REPORT_REASONS } from '@/services/api';
import { Flag, Share2, ThumbsDown, ThumbsUp, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { Post } from '@/types/types';
import FeedCommentsSheet from './FeedCommentsSheet';
import FeedIcon from './FeedIcon';
import './feed.css';
import { isLaunchDone, onLaunchDone } from '@/lib/launchGate';

interface FeedPostCardProps {
  post: Post;
}

const POST_REPORT_REASONS = REEL_REPORT_REASONS.map(r => r.replace(/reel/gi, 'post'));
const NOT_INTERESTED_KEY = 'pg_not_interested_posts';
function readNotInterested(): string[] {
  try { return JSON.parse(localStorage.getItem(NOT_INTERESTED_KEY) || '[]'); } catch { return []; }
}

function restart(el: Element | null, ...classes: string[]) {
  if (!el) return;
  el.classList.remove(...classes);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(...classes);
}

/**
 * Posts feed ka naya card. Purane PostCard ka saara kaam yahan bhi hai
 * (like, double-tap like, comment, share, save, music, video, photo full screen,
 * story ring, profile link) — sirf dikhne ka tareeka naya hai.
 */
// Ek time par sirf ek video chale: jo card screen par sabse zyada dikh raha hai (neeche wale card
// se dhaka hua hissa chhod kar), sirf wahi play hoga aur usi ki awaaz aayegi.
const feedCards = new Map<string, { el: HTMLElement; sync: () => void }>();
let activeFeedCard: string | null = null;
let pickTicking = false;
function visiblePx(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  let bottom = Math.min(r.bottom, window.innerHeight);
  const next = el.nextElementSibling as HTMLElement | null;
  if (next && next.classList.contains('pgf-post')) bottom = Math.min(bottom, next.getBoundingClientRect().top);
  return Math.max(0, bottom - Math.max(r.top, 0));
}
function pickActiveFeedCard() {
  pickTicking = false;
  let best: string | null = null;
  let bestPx = 0;
  feedCards.forEach((c, id) => {
    if (c.el.dataset.covered === '1') return;
    const px = visiblePx(c.el);
    if (px > bestPx) { bestPx = px; best = id; }
  });
  if (best !== activeFeedCard) {
    activeFeedCard = best;
    feedCards.forEach(c => c.sync());
  }
}
// Launch animation khatam hote hi jo card dikh raha hai uski video chalu ho
onLaunchDone(() => feedCards.forEach(c => c.sync()));
// Story ki gallery/editor khule ho to peeche feed ki video/awaaz band rahe
let feedSuspended = false;
export function setFeedMediaSuspended(on: boolean) {
  if (feedSuspended === on) return;
  feedSuspended = on;
  feedCards.forEach(c => c.sync());
}
function schedulePick() {
  if (pickTicking) return;
  pickTicking = true;
  requestAnimationFrame(pickActiveFeedCard);
}

const FeedPostCard: React.FC<FeedPostCardProps> = ({ post }) => {
  const { user } = useAuth();
  const [liked, setLiked] = useState(post.is_liked || false);
  const [likesCount, setLikesCount] = useState(post.likes_count || 0);
  const [likeTouched, setLikeTouched] = useState(false);
  const [hidden, setHidden] = useState(() => readNotInterested().includes(post.id));
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reporting, setReporting] = useState(false);
  const isOwner = !!user && user.id === post.user_id;
  const [showComments, setShowComments] = useState(false);
  const [commentsCount, setCommentsCount] = useState(post.comments_count || 0);
  const [showShareSheet, setShowShareSheet] = useState(false);
  const [showPhotoViewer, setShowPhotoViewer] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(false);
  const [seen, setSeen] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const likeBtnRef = useRef<HTMLButtonElement>(null);
  const bigHeartRef = useRef<HTMLDivElement>(null);
  const lastTapRef = useRef(0);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playingRef = useRef(false);
  playingRef.current = isPlayingAudio;

  const hasMusic = Boolean(post.music_preview_url || post.music_title);
  const isVideo = Boolean(post.image_url?.match(/\.(mp4|mov|webm|avi|m4v)(\?|$)/i));
  const authorProfile = post.profile;
  const avatarUrl = authorProfile?.avatar_url;
  const username = authorProfile?.username || 'user';
  const caption = cleanDisplayCaption(post.caption);

  const toggleAudio = (e?: React.SyntheticEvent) => {
    if (e) e.stopPropagation();
    const audio = audioRef.current;
    if (!audio || !post.music_preview_url) return;
    if (isPlayingAudio) {
      audio.pause();
      setIsPlayingAudio(false);
    } else {
      if (post.music_start_ms && Math.abs(audio.currentTime - (post.music_start_ms / 1000)) > 3) {
        audio.currentTime = post.music_start_ms / 1000;
      }
      audio.play().then(() => {
        setIsPlayingAudio(true);
        window.dispatchEvent(new CustomEvent('pixelgram_play_audio', { detail: { postId: post.id } }));
      }).catch(() => {});
    }
  };

  // Ek time par sirf ek post ka audio
  useEffect(() => {
    const handleOtherPlay = (e: Event) => {
      const detail = (e as CustomEvent<{ postId: string }>).detail;
      if (detail?.postId !== post.id && playingRef.current) {
        audioRef.current?.pause();
        setIsPlayingAudio(false);
      }
    };
    window.addEventListener('pixelgram_play_audio', handleOtherPlay);
    return () => window.removeEventListener('pixelgram_play_audio', handleOtherPlay);
  }, [post.id]);

  // Screen se bahar jaye ya agle card ke neeche dab jaye to audio/video roko.
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    let visible = false;
    const sync = () => {
      const active = !feedSuspended && isLaunchDone() && visible && el.dataset.covered !== '1' && (!isVideo || activeFeedCard === post.id);
      if (!active) {
        if (playingRef.current) {
          audioRef.current?.pause();
          setIsPlayingAudio(false);
        }
        if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
      } else if (videoRef.current && isVideo && videoRef.current.paused) {
        const v = videoRef.current;
        v.play().catch(() => {
          // Browser ne awaaz ke saath autoplay roka: muted chalao, pehle touch par awaaz on
          if (hasMusic) return;
          setIsVideoMuted(true);
          v.muted = true;
          v.play().catch(() => {});
          const unmute = () => setIsVideoMuted(false);
          window.addEventListener('pointerdown', unmute, { once: true });
        });
      }
    };
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        visible = entry.isIntersecting;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.12) setSeen(true);
        sync();
      });
      schedulePick();
    }, { threshold: [0, 0.12, 0.25] });
    observer.observe(el);
    const onCover = () => { sync(); schedulePick(); };
    el.addEventListener('pgf-cover', onCover);
    feedCards.set(post.id, { el, sync });
    if (feedCards.size === 1) window.addEventListener('scroll', schedulePick, { passive: true });
    schedulePick();
    return () => {
      observer.disconnect();
      el.removeEventListener('pgf-cover', onCover);
      feedCards.delete(post.id);
      if (activeFeedCard === post.id) activeFeedCard = null;
      if (feedCards.size === 0) window.removeEventListener('scroll', schedulePick);
      else schedulePick();
    };
  }, [isVideo, post.id]);

  useEffect(() => () => {
    if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
  }, []);

  const playLikeFx = () => {
    const b = likeBtnRef.current;
    if (!b) return;
    const w = document.createElement('div');
    w.className = 'pgf-burst';
    for (let k = 0; k < 8; k++) {
      const s = document.createElement('b');
      s.style.cssText = `--a:${k * 45}deg;--c:${k % 2 ? '#ec4899' : '#ff3b5c'}`;
      w.appendChild(s);
    }
    b.appendChild(w);
    setTimeout(() => w.remove(), 700);
    const r = b.getBoundingClientRect();
    for (let k = 0; k < 7; k++) {
      const s = document.createElement('div');
      s.className = 'pgf-fh';
      s.style.cssText = `left:${r.left + r.width / 2 - 9}px;top:${r.top + r.height / 2 - 9}px;--dx:${(Math.random() - 0.5) * 110}px;--r:${(Math.random() - 0.5) * 50}deg;animation-delay:${k * 70}ms;color:${k % 2 ? '#ec4899' : '#ff3b5c'}`;
      s.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21.2l7.8-7.7 1-1.1a5.5 5.5 0 0 0 0-7.8z"/></svg>';
      document.body.appendChild(s);
      setTimeout(() => s.remove(), 1500);
    }
    restart(b, 'pop', 'rg');
    restart(bigHeartRef.current, 'go');
  };

  const handleLike = async () => {
    if (!user) return;
    setLikeTouched(true);
    if (liked) {
      setLiked(false);
      setLikesCount(c => c - 1);
      await unlikePost(post.id, user.id);
    } else {
      setLiked(true);
      setLikesCount(c => c + 1);
      playLikeFx();
      await likePost(post.id);
      if (post.user_id !== user.id) {
        await createNotification(post.user_id, 'like', user.id, post.id);
      }
    }
  };

  const handleInterested = () => {
    toast.success('Theek hai, aapko aisi aur posts dikhayenge');
  };

  const handleNotInterested = () => {
    const list = readNotInterested();
    if (!list.includes(post.id)) localStorage.setItem(NOT_INTERESTED_KEY, JSON.stringify([...list, post.id].slice(-500)));
    setHidden(true);
    toast.success('Ye post ab nahi dikhegi');
  };

  const submitReport = async () => {
    if (!reportReason) return;
    setReporting(true);
    try {
      await reportPost(post, reportReason);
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
    if (!window.confirm('Ye post hamesha ke liye delete karni hai?')) return;
    try {
      await deletePost(post.id);
      setHidden(true);
      toast.success('Post deleted');
    } catch {
      setHidden(true);
      toast.error('Post delete nahi ho saki');
    }
  };

  const handleCardClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('.pgf-ptop,.pgf-pbot')) return;
    const now = Date.now();
    if (now - lastTapRef.current < 350) {
      // Double tap -> like
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      if (!liked) void handleLike();
      else restart(bigHeartRef.current, 'go');
      lastTapRef.current = 0;
      return;
    }
    lastTapRef.current = now;
    if (!isVideo && post.image_url) {
      // Photo: single tap -> full screen. Thoda ruk ke taaki double tap se na takraye.
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = setTimeout(() => {
        singleTapTimerRef.current = null;
        setShowPhotoViewer(true);
      }, 350);
      return;
    }
    // Video: single tap -> music on/off (video ki awaaz hamesha on)
    if (hasMusic) toggleAudio(e);
  };

  if (hidden) return null;

  return (
    <>
      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Report post</DialogTitle>
          </DialogHeader>
          <div className="grid gap-2">
            {POST_REPORT_REASONS.map(reason => (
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
          <DialogFooter>
            <Button variant="outline" onClick={() => setReportOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={submitReport} disabled={!reportReason || reporting}>{reporting ? 'Sending...' : 'Report'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <div
        ref={cardRef}
        className={`pgf-post${seen ? ' in' : ''}`}
        onClick={handleCardClick}
      >
        <div className="pgf-art">
          {isVideo ? (
            <video
              ref={videoRef}
              src={post.image_url}
              loop
              playsInline
              preload="metadata"
              muted={hasMusic ? true : isVideoMuted}
            />
          ) : (
            <SmartImage src={post.image_url} alt={post.caption || 'Post'} />
          )}
        </div>

        <div ref={bigHeartRef} className="pgf-hh">
          <FeedIcon name="heart" size={96} strokeWidth={1} filled />
        </div>

        {post.music_preview_url && (
          <audio
            ref={audioRef}
            src={post.music_preview_url}
            loop
            preload="metadata"
            playsInline
            onEnded={() => setIsPlayingAudio(false)}
            onPause={() => setIsPlayingAudio(false)}
            onPlay={() => setIsPlayingAudio(true)}
            onLoadedMetadata={(e) => {
              if (post.music_start_ms) {
                try {
                  e.currentTarget.currentTime = post.music_start_ms / 1000;
                } catch {}
              }
            }}
          />
        )}

        <div className="pgf-ptop">
          <StoryRing userId={post.user_id}>
            <Link to={`/profile/${post.user_id}`} className="pgf-av">
              {avatarUrl ? <img src={avatarUrl} alt={username} /> : username.slice(0, 2).toUpperCase()}
            </Link>
          </StoryRing>
          <div className="pgf-who">
            <Link to={`/profile/${post.user_id}`} className="pgf-pn">
              <span>{username}</span>
              {authorProfile?.is_verified && <span className="pgf-ver"><FeedIcon name="ver" size={17} /></span>}
            </Link>
            <div className="pgf-pd">
              <span>{new Date(post.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span>
              {isVideo && <FeedIcon name="film" size={13} />}
              {hasMusic && (
                <button
                  type="button"
                  className={`pgf-mus${isPlayingAudio ? ' on' : ''}`}
                  onClick={toggleAudio}
                  title={isPlayingAudio ? 'Mute audio' : 'Play audio'}
                >
                  <span className="pgf-eq"><i /><i /><i /></span>
                  <span>{post.music_title || 'Original audio'}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="pgf-pbot">
          <div className="pgf-acts">
            <button
              ref={likeBtnRef}
              type="button"
              className={`pgf-ab lk${liked ? ' on' : ''}`}
              onClick={() => void handleLike()}
              aria-label={liked ? 'Unlike' : 'Like'}
            >
              <FeedIcon name="heart" size={16} />
            </button>
            <span className="pgf-sp" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="pgf-ab" aria-label="More post options">
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                <DropdownMenuItem onClick={() => setShowShareSheet(true)} className="gap-2">
                  <Share2 className="w-4 h-4" /> Share post
                </DropdownMenuItem>
                {!isOwner && (
                  <>
                    <DropdownMenuItem onClick={handleInterested} className="gap-2">
                      <ThumbsUp className="w-4 h-4" /> Interested
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={handleNotInterested} className="gap-2">
                      <ThumbsDown className="w-4 h-4" /> Not interested
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => setReportOpen(true)} className="text-destructive gap-2">
                      <Flag className="w-4 h-4" /> Report post
                    </DropdownMenuItem>
                  </>
                )}
                {isOwner && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => void handleDelete()} className="text-destructive gap-2">
                      <Trash2 className="w-4 h-4" /> Delete post
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="pgf-meta">
            {likesCount > 0 && (
              <div className="pgf-lc">
                <span key={likesCount} className={likeTouched ? 'pgf-roll' : undefined}>{likesCount.toLocaleString()}</span>{' '}
                {likesCount === 1 ? 'like' : 'likes'}
              </div>
            )}
            {caption && (
              <p className="pgf-cap">
                <Link to={`/profile/${post.user_id}`}>{username}</Link>
                {caption}
              </p>
            )}
            <button
              type="button"
              className={`pgf-vc${commentsCount > 0 ? '' : ' z'}`}
              onClick={() => setShowComments(true)}
            >
              {commentsCount > 0
                ? commentsCount === 1 ? 'View 1 comment' : `View all ${commentsCount.toLocaleString()} comments`
                : 'Add a comment'}
            </button>
          </div>
        </div>
        <div className="pgf-ln" />
      </div>

      {showComments && (
        <FeedCommentsSheet
          postId={post.id}
          postOwnerId={post.user_id}
          onClose={() => setShowComments(false)}
          onCountChange={setCommentsCount}
        />
      )}

      {!isVideo && post.image_url && (
        <PhotoViewer
          open={showPhotoViewer}
          src={post.image_url}
          alt={post.caption || 'Post'}
          onClose={() => setShowPhotoViewer(false)}
        />
      )}

      <InstagramShareSheet
        open={showShareSheet}
        onClose={() => setShowShareSheet(false)}
        url={`${window.location.origin}/post/${post.id}`}
        title={`Post by @${username} on Pixelgram`}
        mediaType="post"
        thumbnailUrl={post.image_url}
        contentId={post.id}
        ownerId={post.user_id}
        creatorUsername={username}
        creatorAvatarUrl={post.profile?.avatar_url || undefined}
        musicTitle={post.music_title || null}
        musicArtist={post.music_artist || null}
        musicArtworkUrl={post.music_artwork_url || null}
        musicPreviewUrl={post.music_preview_url || null}
        musicTrackId={post.music_track_id || null}
        musicStartMs={post.music_start_ms || 0}
        snippet={cleanDisplayCaption(post.caption) || null}
      />
    </>
  );
};

export default FeedPostCard;
