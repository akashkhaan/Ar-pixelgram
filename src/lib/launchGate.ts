import { useEffect, useState } from 'react';

// App khulte waqt launch animation chal rahi ho to video/reel ki awaaz nahi aani chahiye.
// index.html animation khatam hone par window.__pgLaunchDone = true karke 'pg-launch-done' bhejta hai.
export function isLaunchDone(): boolean {
  if (typeof window === 'undefined') return true;
  return (window as any).__pgLaunchDone !== false;
}

export function onLaunchDone(cb: () => void): () => void {
  if (isLaunchDone()) { cb(); return () => {}; }
  const h = () => cb();
  window.addEventListener('pg-launch-done', h, { once: true });
  return () => window.removeEventListener('pg-launch-done', h);
}

export function useLaunchDone(): boolean {
  const [done, setDone] = useState(isLaunchDone);
  useEffect(() => {
    if (done) return;
    return onLaunchDone(() => setDone(true));
  }, [done]);
  return done;
}
