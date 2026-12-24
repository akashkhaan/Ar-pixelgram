import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Chat khulte hi seedha aakhri message par — WhatsApp jaisa.
 * Paint se pehle hi scroll neeche set hota hai (upar dikha ke phir kudna nahi),
 * aur pehle ~2.5 second tak photo/video ki height aane par bhi neeche hi tika rehta hai,
 * jab tak user khud scroll na kare.
 */
export function useChatBottomPin(
  scrollRef: RefObject<HTMLElement | null>,
  hasContent: boolean,
  chatKey: string | undefined,
  deps: readonly unknown[],
): RefObject<boolean> {
  const pinnedRef = useRef(false);
  const userMovedRef = useRef(false);
  const stopRef = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    // Nayi chat: phir se neeche se shuru
    pinnedRef.current = false;
    userMovedRef.current = false;
    stopRef.current();
  }, [chatKey]);

  useLayoutEffect(() => {
    if (pinnedRef.current || !hasContent) return;
    const el = scrollRef.current;
    if (!el) return;
    pinnedRef.current = true;
    userMovedRef.current = false;
    el.scrollTop = el.scrollHeight;

    const moved = () => { userMovedRef.current = true; };
    el.addEventListener('touchstart', moved, { passive: true });
    el.addEventListener('wheel', moved, { passive: true });
    const until = Date.now() + 2500;
    let raf = 0;
    const tick = () => {
      if (userMovedRef.current || Date.now() > until) { stop(); return; }
      if (el.scrollHeight - el.scrollTop - el.clientHeight > 1) el.scrollTop = el.scrollHeight;
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('touchstart', moved);
      el.removeEventListener('wheel', moved);
      stopRef.current = () => {};
    };
    stopRef.current = stop;
    raf = requestAnimationFrame(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasContent, chatKey, ...deps]);

  useEffect(() => () => stopRef.current(), []);

  return pinnedRef;
}
