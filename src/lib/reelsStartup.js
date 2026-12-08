// Render playable rows before optional account decoration finishes.
export async function publishReelsFirst(rows, publish, decorate) {
  publish?.(rows);
  return decorate(rows);
}

export function reelPreload(active, next) {
  return active || next ? 'auto' : 'metadata';
}
