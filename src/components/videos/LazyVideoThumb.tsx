import React, { useEffect, useRef, useState } from 'react';
import { getCachedPoster, posterFromUrl } from '@/lib/videoPoster';
import { firstFrameSrc } from '@/lib/mediaUrl';

/**
 * Halka video thumbnail: list/grid me har tile par <video> chalane se phone atakta tha.
 * Ab screen ke paas aane par ek baar frame nikaal kar <img> me dikhate hain (cache ke saath).
 * Frame na nikle to hi purana <video preload="metadata"> use hota hai.
 */
let running = 0;
const queue: Array<() => void> = [];
const MAX_PARALLEL = 2;

function schedule<T>(job: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      running += 1;
      job()
        .then(resolve, reject)
        .finally(() => {
          running -= 1;
          queue.shift()?.();
        });
    };
    if (running < MAX_PARALLEL) run();
    else queue.push(run);
  });
}

interface Props {
  url: string;
  className?: string;
  alt?: string;
}

const LazyVideoThumb: React.FC<Props> = ({ url, className, alt = '' }) => {
  const [poster, setPoster] = useState<string | null>(() => getCachedPoster(url));
  const [failed, setFailed] = useState(false);
  const holder = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const cached = getCachedPoster(url);
    setPoster(cached);
    setFailed(false);
    if (cached) return;
    const el = holder.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setFailed(true);
      return;
    }
    let cancelled = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        void schedule(() => posterFromUrl(url)).then((p) => {
          if (cancelled) return;
          if (p) setPoster(p);
          else setFailed(true);
        });
      },
      { rootMargin: '400px 0px' },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [url]);

  if (poster) return <img src={poster} alt={alt} className={className} decoding="async" />;
  if (failed)
    return <video src={firstFrameSrc(url)} className={`pointer-events-none ${className || ''}`} muted playsInline preload="metadata" />;
  return <span ref={holder} className={className} style={{ display: 'block' }} aria-hidden="true" />;
};

export default LazyVideoThumb;
