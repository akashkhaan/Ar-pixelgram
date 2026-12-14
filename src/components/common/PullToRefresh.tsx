import React, { useEffect, useRef, useState } from 'react';

interface PullToRefreshProps {
  onRefresh: () => Promise<unknown> | void;
  children: React.ReactNode;
  /** Jis element ka scroll dekhna hai — default: touch wali jagah ke saare scroll parents + window */
  scrollRef?: React.RefObject<HTMLElement | null>;
  disabled?: boolean;
  className?: string;
}

const THRESHOLD = 72; // itna kheenchne par refresh hoga
const MAX_PULL = 130; // isse zyada indicator neeche nahi aayega
const HOLD = 64; // refresh ke time indicator yahan rukta hai
const MAX_WAIT = 12000; // refresh kabhi atke nahi — 12s baad apne aap band
const MIN_SPIN = 450; // spinner kam se kam itna dikhe, flash na ho

/** Kheenchne par halka "rubber" jaisa resistance — smooth feel */
const rubber = (dy: number) => MAX_PULL * (1 - Math.exp(-dy / (MAX_PULL * 1.6)));

/** Touch wali jagah se upar tak koi bhi scroll hone wala box top par nahi hai to pull mat karo */
const isAtTop = (target: EventTarget | null, scrollEl?: HTMLElement | null) => {
  if (scrollEl) return scrollEl.scrollTop <= 0;
  if ((window.scrollY || document.documentElement.scrollTop || 0) > 0) return false;
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el instanceof HTMLElement && el.scrollTop > 0) {
      const oy = getComputedStyle(el).overflowY;
      if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') return false;
    }
    el = el.parentElement;
  }
  return true;
};

/**
 * Naya smooth pull-to-refresh (Instagram / Android jaisa).
 * - Kheenchte waqt page re-render nahi hota — sirf indicator GPU se move hota hai, isliye atakta nahi.
 * - Side swipe (stories row, tabs) par refresh nahi chalta.
 * - Refresh 12s se zyada atke to apne aap band ho jata hai.
 */
const PullToRefresh: React.FC<PullToRefreshProps> = ({ onRefresh, children, scrollRef, disabled, className }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const indRef = useRef<HTMLDivElement>(null);
  const arcRef = useRef<SVGCircleElement>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Latest props refs me — listeners dobara attach na karne pade
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const refreshingRef = useRef(false);

  useEffect(() => {
    const root = rootRef.current;
    const ind = indRef.current;
    if (!root || !ind) return;

    let startX = 0;
    let startY = 0;
    let tracking = false; // touch top par shuru hua
    let pulling = false; // vertical pull lock ho gaya
    let dist = 0;
    let frame = 0;

    const paint = (d: number, animate: boolean) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        ind.style.transition = animate ? 'transform .32s cubic-bezier(.2,.9,.3,1), opacity .25s ease' : 'none';
        const p = Math.min(1, d / THRESHOLD);
        ind.style.opacity = d > 4 ? '1' : '0';
        ind.style.transform = `translate3d(-50%, ${d - 56}px, 0) scale(${0.6 + 0.4 * p}) rotate(${d * 2.6}deg)`;
        if (arcRef.current && !refreshingRef.current) {
          // 0 → 80% gol bharta hai jaise-jaise kheencho
          arcRef.current.style.strokeDashoffset = String(62.8 * (1 - 0.8 * p));
        }
        ind.dataset.ready = d >= THRESHOLD ? '1' : '0';
      });
    };

    const reset = () => {
      tracking = false;
      pulling = false;
      dist = 0;
    };

    const onStart = (e: TouchEvent) => {
      if (disabledRef.current || refreshingRef.current || e.touches.length !== 1) return reset();
      if (!isAtTop(e.target, scrollRef?.current)) return reset();
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
      pulling = false;
      dist = 0;
    };

    const onMove = (e: TouchEvent) => {
      if (!tracking || refreshingRef.current) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      if (!pulling) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        // Side swipe ya upar scroll — pull nahi
        if (Math.abs(dx) > Math.abs(dy) || dy < 0) return reset();
        if (!isAtTop(e.target, scrollRef?.current)) return reset();
        pulling = true;
        startY = e.touches[0].clientY; // jump na ho
      }
      const raw = e.touches[0].clientY - startY;
      if (raw <= 0) {
        dist = 0;
        paint(0, false);
        return;
      }
      if (e.cancelable) e.preventDefault(); // browser ka apna overscroll/scroll roko
      dist = rubber(raw);
      paint(dist, false);
    };

    const onEnd = async () => {
      if (!tracking) return;
      const wasPulling = pulling;
      const d = dist;
      reset();
      if (!wasPulling) return;
      if (d < THRESHOLD) {
        paint(0, true);
        return;
      }
      refreshingRef.current = true;
      setRefreshing(true);
      paint(HOLD, true);
      const started = Date.now();
      try {
        await Promise.race([
          Promise.resolve().then(() => onRefreshRef.current()),
          new Promise(resolve => setTimeout(resolve, MAX_WAIT)),
        ]);
      } catch {
        /* ignore — indicator phir bhi band hoga */
      }
      const left = MIN_SPIN - (Date.now() - started);
      if (left > 0) await new Promise(resolve => setTimeout(resolve, left));
      refreshingRef.current = false;
      setRefreshing(false);
      paint(0, true);
    };

    root.addEventListener('touchstart', onStart, { passive: true });
    root.addEventListener('touchmove', onMove, { passive: false });
    root.addEventListener('touchend', onEnd, { passive: true });
    root.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener('touchstart', onStart);
      root.removeEventListener('touchmove', onMove);
      root.removeEventListener('touchend', onEnd);
      root.removeEventListener('touchcancel', onEnd);
    };
  }, [scrollRef]);

  return (
    <div ref={rootRef} className={className}>
      <style>{`
        .pg-ptr{position:fixed;left:50%;top:calc(var(--pg-status-bar, 0px) + 10px);z-index:70;width:42px;height:42px;border-radius:50%;
          display:flex;align-items:center;justify-content:center;pointer-events:none;opacity:0;will-change:transform,opacity;
          transform:translate3d(-50%,-56px,0) scale(.6);background:hsl(var(--background));
          box-shadow:0 6px 20px -6px rgba(40,20,90,.35),0 0 0 1px hsl(var(--border) / .6)}
        .pg-ptr svg{width:24px;height:24px;overflow:visible}
        .pg-ptr circle{fill:none;stroke:hsl(var(--primary));stroke-width:2.6;stroke-linecap:round;stroke-dasharray:62.8;transition:stroke .2s}
        .pg-ptr[data-ready="1"] circle{stroke-width:3}
        .pg-ptr.is-spin svg{animation:pg-ptr-rot .8s linear infinite}
        .pg-ptr.is-spin circle{animation:pg-ptr-dash 1.3s ease-in-out infinite}
        @keyframes pg-ptr-rot{to{transform:rotate(360deg)}}
        @keyframes pg-ptr-dash{0%{stroke-dashoffset:56}50%{stroke-dashoffset:16}100%{stroke-dashoffset:56}}
        @media (prefers-reduced-motion: reduce){.pg-ptr.is-spin svg,.pg-ptr.is-spin circle{animation-duration:2.4s}}
      `}</style>
      <div ref={indRef} className={`pg-ptr${refreshing ? ' is-spin' : ''}`} aria-hidden={!refreshing} role="status" aria-label={refreshing ? 'Refreshing' : undefined}>
        <svg viewBox="0 0 24 24">
          <circle ref={arcRef} cx="12" cy="12" r="10" transform="rotate(-90 12 12)" style={{ strokeDashoffset: 62.8 }} />
        </svg>
      </div>
      {children}
    </div>
  );
};

export default PullToRefresh;
