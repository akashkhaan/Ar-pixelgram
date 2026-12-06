import { useEffect } from 'react';

// Android app (APK) me page ko status bar (time wali patti) ke peeche tak
// dikhata hai. Status bar ki height CSS var `--pg-status-bar` me milti hai,
// taaki buttons time ke niche rahein. Website (browser) par kuch nahi badalta.
type StatusBarBridge = { setOverlay?: (on: boolean) => void; getHeightDp?: () => number };

const VAR = '--pg-status-bar';
// Ek saath kai jagah (page + story viewer) overlay maang sakti hain — ginti rakho,
// taaki ek ke band hone se doosre ka full screen na toote.
let users = 0;

function bridge(): StatusBarBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { AndroidStatusBar?: StatusBarBridge }).AndroidStatusBar;
}

export function useStatusBarOverlay(enabled: boolean): void {
  useEffect(() => {
    const b = bridge();
    if (!enabled || !b?.setOverlay) return;
    let height = 24;
    try {
      const h = Number(b.getHeightDp?.());
      if (Number.isFinite(h) && h > 0) height = h;
    } catch {
      /* default height */
    }
    const root = document.documentElement;
    root.style.setProperty(VAR, `${height}px`);
    try {
      b.setOverlay(true);
    } catch {
      if (users === 0) root.style.removeProperty(VAR);
      return;
    }
    users += 1;
    return () => {
      users = Math.max(0, users - 1);
      if (users > 0) return;
      root.style.removeProperty(VAR);
      try {
        b.setOverlay?.(false);
      } catch {
        /* ignore */
      }
    };
  }, [enabled]);
}
