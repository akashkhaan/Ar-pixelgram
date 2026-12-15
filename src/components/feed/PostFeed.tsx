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

    // Header/story bar ki height sirf resize par naapo (har scroll frame par layout padhna lag deta tha).
    let hd = 0;
    let st = 0;
    const measure = () => {
      const header = root?.closest('.max-w-lg')?.querySelector<HTMLElement>(':scope > header');
      hd = header ? header.offsetHeight : 0;
      const bar = root?.querySelector<HTMLElement>('.pgf-stories');
      st = hd + (bar ? bar.offsetHeight : 0);
      if (root) {
        root.style.setProperty('--pgf-hd', `${hd}px`);
        root.style.setProperty('--pgf-st', `${st}px`);
      }
    };

    const update = () => {
      ticking = false;
      const vh = window.innerHeight;
      const doc = document.documentElement;
      const max = doc.scrollHeight - vh;
      if (progRef.current) progRef.current.style.width = `${max > 0 ? Math.min(100, (window.scrollY / max) * 100) : 0}%`;

      // Pehle saare reads (rect/height), phir saare writes — layout baar-baar nahi banta.
      const cards = Array.from(list.querySelectorAll<HTMLElement>('.pgf-post'));
      const rects = cards.map(c => c.getBoundingClientRect());
      const heights = cards.map(c => c.offsetHeight);
      cards.forEach((c, i) => {
        const r = rects[i];
        // Screen se bahut door wale cards ko chhodo.
        if (r.bottom < -vh || r.top > vh * 2) return;
        const art = c.querySelector<HTMLElement>('.pgf-art');
        if (art && !art.classList.contains('pgf-art-video')) art.style.transform = `translate3d(0,${(r.top + r.height / 2 - vh / 2) * -0.06}px,0)`;
        const next = rects[i + 1];
        const p = next ? Math.min(1, Math.max(0, 1 - (next.top - st) / (heights[i] || 1))) : 0;
        const tf = p > 0 ? `translate3d(0,${-18 * p}px,0) scale(${1 - 0.14 * p})` : '';
        if (c.style.transform !== tf) c.style.transform = tf;
        // Blur filter har frame bahut bhaari tha — sirf halka andhera (brightness) rakha.
        const fl = p > 0 ? `brightness(${(1 - 0.6 * p).toFixed(3)})` : '';
        if (c.style.filter !== fl) c.style.filter = fl;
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

    const onResize = () => {
      measure();
      onScroll();
    };
    measure();
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    if (ro && root) ro.observe(root);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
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
