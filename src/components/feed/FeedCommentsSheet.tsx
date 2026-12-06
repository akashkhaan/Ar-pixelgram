import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { getComments, addComment, createNotification } from '@/services/api';
import { getCommentLikeStates, toggleCommentLike, type CommentLikeState } from '@/services/commentLikes';
import { notifyMentions } from '@/lib/mentions';
import { CommentText } from '@/components/common/CommentText';
import type { Comment } from '@/types/types';
import FeedIcon from './FeedIcon';
import './feed.css';

interface FeedCommentsSheetProps {
  postId: string;
  postOwnerId: string;
  /** Sheet band hone ka animation khatam hone ke baad chalta hai. */
  onClose: () => void;
  onCountChange?: (count: number) => void;
}

const CLOSE_MS = 480;

/**
 * Posts feed ka naya comments sheet. Kaam wahi purana hai (comment load/add,
 * comment like, mention + notification, keyboard ke uper input) — sirf design
 * aur animation naye hain.
 */
const FeedCommentsSheet: React.FC<FeedCommentsSheetProps> = ({ postId, postOwnerId, onClose, onCountChange }) => {
  const { user } = useAuth();
  const [comments, setComments] = useState<Comment[]>([]);
  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [shown, setShown] = useState(false);
  const [settled, setSettled] = useState(false); // pehli baar ke baad stagger animation dobara na chale
  const [newId, setNewId] = useState<string | null>(null);
  const [toastOn, setToastOn] = useState(false);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [likes, setLikes] = useState<Record<string, CommentLikeState>>({});
  const [likeBusy, setLikeBusy] = useState<Record<string, boolean>>({});
  const [popId, setPopId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCountRef = useRef(onCountChange);
  onCountRef.current = onCountChange;

  // Khulne ka animation: pehle neeche mount, agle frame me upar slide.
  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    return () => {
      cancelAnimationFrame(id);
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (closeTimer.current) clearTimeout(closeTimer.current);
    };
  }, []);

  useEffect(() => {
    let live = true;
    getComments(postId)
      .then(list => {
        if (!live) return;
        setComments(list);
        onCountRef.current?.(list.length);
      })
      .catch(() => {});
    return () => { live = false; };
  }, [postId]);

  // Comment like count + "maine like kiya"
  useEffect(() => {
    let live = true;
    getCommentLikeStates('post', comments.map(c => c.id), user?.id)
      .then(map => { if (live) setLikes(map); })
      .catch(() => {});
    return () => { live = false; };
  }, [comments, user?.id]);

  // Keyboard height track karo taaki input hamesha keyboard ke uper rahe.
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const update = () => setKeyboardInset(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);

  const close = () => {
    if (closeTimer.current) return;
    setShown(false);
    inputRef.current?.blur();
    closeTimer.current = setTimeout(onClose, CLOSE_MS);
  };

  const handleLikeComment = async (comment: Comment) => {
    if (!user) return;
    setLikeBusy(prev => ({ ...prev, [comment.id]: true }));
    try {
      const { liked } = await toggleCommentLike('post', comment.id, comment.user_id, {
        contentId: postId,
        actorId: user.id,
        commentPreview: comment.content,
      });
      setLikes(prev => {
        const cur = prev[comment.id] || { count: 0, mine: false };
        return { ...prev, [comment.id]: { count: Math.max(0, cur.count + (liked ? 1 : -1)), mine: liked } };
      });
      setPopId(comment.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Like nahi hua');
    } finally {
      setLikeBusy(prev => ({ ...prev, [comment.id]: false }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = content.trim();
    if (!text || !user || loading) return;
    setLoading(true);
    try {
      await addComment(postId, text);
      setContent('');
      if (postOwnerId !== user.id) {
        createNotification(postOwnerId, 'comment', user.id, postId).catch(() => {});
      }
      void notifyMentions({
        text,
        actorId: user.id,
        kind: 'post',
        contentId: postId,
        skipUserIds: [postOwnerId],
      });
      const known = new Set(comments.map(c => c.id));
      const updated = await getComments(postId);
      const added = [...updated].reverse().find(c => !known.has(c.id));
      setSettled(true);
      setNewId(added?.id ?? null);
      setComments(updated);
      onCountRef.current?.(updated.length);
      requestAnimationFrame(() => {
        const el = listRef.current;
        if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      });
      setToastOn(true);
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToastOn(false), 2200);
      // Keyboard khula rakho taki user lagataar comment kar sake.
      inputRef.current?.focus();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Comment save nahi hua');
    } finally {
      setLoading(false);
    }
  };

  const n = comments.length;

  return createPortal(
    <div className="pgf-layer">
      <div className={`pgf-scrim${shown ? ' show' : ''}`} onClick={close} />
      <div
        className={`pgf-sheet${shown ? ' show' : ''}`}
        style={keyboardInset > 0 ? { bottom: keyboardInset, height: `calc(72vh - ${keyboardInset}px)`, minHeight: 240 } : undefined}
      >
        <div className="pgf-hd" />
        <div className="pgf-sh">
          <h3>{n > 0 ? `${n.toLocaleString()} ${n === 1 ? 'comment' : 'comments'}` : 'Comments'}</h3>
          <button type="button" className="pgf-x" onClick={close} aria-label="Close comments">
            <FeedIcon name="x" size={20} />
          </button>
        </div>

        <div ref={listRef} className={`pgf-cl${settled ? ' st0' : ''}`}>
          {n === 0 ? (
            <div className="pgf-empty">
              <div>
                <FeedIcon name="chat" size={44} strokeWidth={1.6} />
                <p>No comments yet. Be the first!</p>
              </div>
            </div>
          ) : (
            comments.map((comment, i) => {
              const like = likes[comment.id];
              const name = comment.profile?.username || 'user';
              return (
                <div
                  key={comment.id}
                  className={`pgf-cm${comment.id === newId ? ' new' : ''}`}
                  style={{ '--i': Math.min(i, 8) } as React.CSSProperties}
                >
                  <div className="pgf-av s">
                    {comment.profile?.avatar_url
                      ? <img src={comment.profile.avatar_url} alt="" />
                      : name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="pgf-cb">
                    <div className="pgf-cu">
                      {name}
                      {comment.profile?.is_verified && <span className="pgf-ver"><FeedIcon name="ver" size={14} /></span>}
                      <time>{new Date(comment.created_at).toLocaleDateString('en-GB')}</time>
                    </div>
                    <div className="pgf-cx"><CommentText text={comment.content} /></div>
                    <button
                      type="button"
                      className={`pgf-ch${like?.mine ? ' on' : ''}${popId === comment.id ? ' pop' : ''}`}
                      disabled={!!likeBusy[comment.id]}
                      onClick={() => void handleLikeComment(comment)}
                      onAnimationEnd={() => setPopId(null)}
                      aria-label={like?.mine ? 'Comment like hatayein' : 'Comment like karein'}
                    >
                      <FeedIcon name="heart" size={18} />
                      {!!like?.count && <span>{like.count}</span>}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <form className="pgf-bot" onSubmit={handleSubmit}>
          <input
            ref={inputRef}
            placeholder="Add a comment…"
            autoComplete="off"
            value={content}
            maxLength={200}
            onChange={e => setContent(e.target.value)}
          />
          <button
            type="submit"
            className={`pgf-send${content.trim() ? ' on' : ''}`}
            disabled={!content.trim() || loading}
            aria-label="Send comment"
          >
            <FeedIcon name="send" size={20} />
          </button>
        </form>
      </div>
      <div className={`pgf-toast${toastOn ? ' show' : ''}`} role="status">
        <i><FeedIcon name="ck" size={14} strokeWidth={3} /></i>
        <span>Comment added</span>
      </div>
    </div>,
    document.body,
  );
};

export default FeedCommentsSheet;
