import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Post } from '@/types/types';
import FeedPostCard from './FeedPostCard';
import './feed.css';

interface PostFeedProps {
  posts: Post[];
}

/**
 * Posts ki list + scroll effects: upar progress line, card ke andar halka
 * parallax, aur agla card pichhle card ke upar chadhta hai (pichhla chhota aur
 * dhundhla hota jata hai). Ise ".pgf" wrapper ke andar rakhna hai.
 */
const PostFeed: React.FC<PostFeedProps> = ({ posts }) => {
  const listRef = useRef<HTMLDivElement>(null);
  const progRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const root = list.closest<HTMLElement>('.pgf');
    let ticking = false;

    const update = () => {
      ticking = false;
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      if (progRef.current) progRef.current.style.width = `${max > 0 ? Math.min(100, (window.scrollY / max) * 100) : 0}%`;

      // Upar wale app header + story bar ki height -> cards usi ke neeche chipakte hain.
      const header = root?.closest('.max-w-lg')?.querySelector<HTMLElement>(':scope > header');
      const hd = header ? header.offsetHeight : 0;
      const bar = root?.querySelector<HTMLElement>('.pgf-stories');
      const st = hd + (bar ? bar.offsetHeight : 0);
      if (root) {
        root.style.setProperty('--pgf-hd', `${hd}px`);
        root.style.setProperty('--pgf-st', `${st}px`);
      }

      const cards = Array.from(list.querySelectorAll<HTMLElement>('.pgf-post'));
      const rects = cards.map(c => c.getBoundingClientRect());
      cards.forEach((c, i) => {
        const r = rects[i];
        const art = c.querySelector<HTMLElement>('.pgf-art');
        if (art) art.style.transform = `translate3d(0,${(r.top + r.height / 2 - window.innerHeight / 2) * -0.06}px,0)`;
        const next = rects[i + 1];
        const p = next ? Math.min(1, Math.max(0, 1 - (next.top - st) / c.offsetHeight)) : 0;
        c.style.transform = p > 0 ? `scale(${1 - 0.14 * p}) translateY(${-18 * p}px)` : '';
        c.style.filter = p > 0 ? `brightness(${1 - 0.6 * p}) blur(${p * 3}px)` : '';
        const covered = p > 0.6 ? '1' : '0';
        if (c.dataset.covered !== covered) {
          c.dataset.covered = covered;
          c.dispatchEvent(new Event('pgf-cover'));
        }
      });
    };

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onScroll) : null;
    if (ro && root) ro.observe(root);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      ro?.disconnect();
    };
  }, [posts.length]);

  return (
    <>
      <div ref={listRef} className="pgf-posts">
        {posts.map(post => (
          <FeedPostCard key={post.id} post={post} />
        ))}
      </div>
      {createPortal(<div className="pgf-layer"><div ref={progRef} className="pgf-prog" /></div>, document.body)}
    </>
  );
};

export default PostFeed;
