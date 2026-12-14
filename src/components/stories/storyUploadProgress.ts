/** Animate only towards reported progress; publishing must finish before 100. */
export function nextStoryUploadPercent(current: number, reported: number, status: string): number {
  if (status === 'error') return current;
  const target = status === 'complete' ? 100 : Math.min(99, Math.max(1, Math.round(reported) || 1));
  return current < target ? current + 1 : current;
}
