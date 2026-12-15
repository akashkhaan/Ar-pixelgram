import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import StoryRing from '@/components/common/StoryRing';
import { SmartImage } from '@/components/common/SmartMedia';
import InstagramShareSheet from '@/components/common/InstagramShareSheet';
import PhotoViewer from '@/components/common/PhotoViewer';
import { useAuth } from '@/contexts/AuthContext';
import { likePost, unlikePost, savePost, unsavePost, createNotification, cleanDisplayCaption } from '@/services/api';
import type { Post } from '@/types/types';
import FeedCommentsSheet from './FeedCommentsSheet';
import FeedIcon from './FeedIcon';
import './feed.css';

interface FeedPostCardProps {
  post: Post;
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
const FeedPostCard: React.FC<FeedPostCardProps> = ({ post }) => {
  const { user } = useAuth();
  const [liked, setLiked] = useState(post.is_liked || false);
  const [likesCount, setLikesCount] = useState(post.likes_count || 0);
  const [likeTouched, setLikeTouched] = useState(false);
  const [saved, setSaved] = useState(post.is_saved || false);
  const [showComments, setShowComments] = useState(false);
  const [commentsCount, setCommentsCount] = useState(post.comments_count || 0);
  const [showShareSheet, setShowShareSheet] = useState(false);
  const [showPhotoViewer, setShowPhotoViewer] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(true);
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
      const active = visible && el.dataset.covered !== '1';
      if (!active) {
        if (playingRef.current) {
          audioRef.current?.pause();
          setIsPlayingAudio(false);
        }
        if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
      } else if (videoRef.current && isVideo && videoRef.current.paused) {
        videoRef.current.play().catch(() => {});
      }
    };
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        visible = entry.isIntersecting;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.12) setSeen(true);
        sync();
      });
    }, { threshold: [0, 0.12, 0.25] });
    observer.observe(el);
    el.addEventListener('pgf-cover', sync);
    return () => {
      observer.disconnect();
      el.removeEventListener('pgf-cover', sync);
    };
  }, [isVideo]);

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

  const handleSave = async () => {
    if (!user) return;
    if (saved) {
      setSaved(false);
      await unsavePost(post.id, user.id);
      toast.success('Removed from saved');
    } else {
      setSaved(true);
      await savePost(post.id);
      toast.success('Post saved!');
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
    // Video: single tap -> music ya awaaz on/off
    if (hasMusic) toggleAudio(e);
    else if (isVideo) setIsVideoMuted(m => !m);
  };

  const soundOn = post.music_preview_url ? isPlayingAudio : !isVideoMuted;

  return (
    <>
      <div
        ref={cardRef}
        className={`pgf-post${seen ? ' in' : ''}`}
        onClick={handleCardClick}
      >
        <div className={`pgf-art${isVideo ? ' pgf-art-video' : ''}`}>
          {isVideo ? (
            <video
              ref={videoRef}
              src={post.image_url}
              loop
              playsInline
              autoPlay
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
            <button
              type="button"
              className="pgf-ab"
              onClick={(e) => { restart(e.currentTarget, 'pop'); setShowComments(true); }}
              aria-label="Comments"
            >
              <FeedIcon name="chat" size={16} />
              {commentsCount > 0 && <span>{commentsCount.toLocaleString()}</span>}
            </button>
            <button type="button" className="pgf-ab" onClick={() => setShowShareSheet(true)} aria-label="Share">
              <FeedIcon name="share" size={16} />
            </button>
            <span className="pgf-sp" />
            {(post.music_preview_url || isVideo) && (
              <button
                type="button"
                className="pgf-ab"
                onClick={(e) => {
                  if (post.music_preview_url) toggleAudio(e);
                  else setIsVideoMuted(m => !m);
                }}
                aria-label={soundOn ? 'Mute' : 'Unmute'}
              >
                <FeedIcon name={soundOn ? 'vol' : 'mute'} size={16} />
              </button>
            )}
            <button
              type="button"
              className={`pgf-ab bm${saved ? ' on' : ''}`}
              onClick={(e) => { restart(e.currentTarget, 'pop'); void handleSave(); }}
              aria-label={saved ? 'Remove from saved' : 'Save post'}
            >
              <FeedIcon name="bm" size={16} />
            </button>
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
