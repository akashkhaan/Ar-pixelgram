/** Browser-only decoration; messaging and calls continue through the existing services. */
export function chatPalette(seed?: string | null): string {
  const s = typeof seed === 'string' && seed.length > 0 ? seed : 'u';
  return `pg-palette-${Array.from(s).reduce((n, c) => n + c.charCodeAt(0), 0) % 6}`;
}
export function chatBurst(element: Element | null): void {
  if (!element || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rect = element.getBoundingClientRect();
  for (let i = 0; i < 18; i++) {
    const particle = document.createElement('i');
    particle.className = `pg-chat-particle pg-palette-${i % 6}`;
    document.body.appendChild(particle);
    const angle = Math.random() * Math.PI * 2, distance = 35 + Math.random() * 90;
    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
    const animation = particle.animate([
      { transform: `translate(${x}px,${y}px) scale(0)`, opacity: 1 },
      { transform: `translate(${x + Math.cos(angle) * distance}px,${y + Math.sin(angle) * distance}px) rotate(180deg)`, opacity: 1, offset: .6 },
      { transform: `translate(${x + Math.cos(angle) * distance}px,${y + Math.sin(angle) * distance + 30}px) scale(0)`, opacity: 0 },
    ], { duration: 900, easing: 'cubic-bezier(.2,.7,.3,1)' });
    animation.onfinish = () => particle.remove();
    animation.oncancel = () => particle.remove();
  }
}
