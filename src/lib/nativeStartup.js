// Two animation frames let the resolved React route paint before native splash removal.
export function signalAfterPaint(signal, requestFrame, cancelFrame) {
  let second = 0;
  let cancelled = false;
  const first = requestFrame(() => {
    if (cancelled) return;
    second = requestFrame(() => { if (!cancelled) signal(); });
  });
  return () => {
    cancelled = true;
    cancelFrame(first);
    if (second) cancelFrame(second);
  };
}
