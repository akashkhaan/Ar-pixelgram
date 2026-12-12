/** Navigation for taps on story media, relative to the viewer itself. */
export function getStoryTapDirection(clientX: number, left: number, width: number): 'previous' | 'next' {
  return clientX - left < width / 2 ? 'previous' : 'next';
}


interface StoryLocation {
  pathname: string;
  search: string;
  hash?: string;
}

export function readStoryViewerLocation(search: string): { userId: string | null; index: number } {
  const params = new URLSearchParams(search);
  const rawIndex = Number(params.get('story'));
  return {
    userId: params.get('u') || null,
    index: Number.isSafeInteger(rawIndex) && rawIndex >= 0 ? rawIndex : 0,
  };
}

export function getStoryViewerLocation(location: StoryLocation, userId: string, index: number): string {
  const params = new URLSearchParams(location.search);
  params.set('u', userId);
  params.set('story', String(index));
  return `${location.pathname}?${params}${location.hash || ''}`;
}

export function getStoryCloseTarget(location: StoryLocation, historyIndex: number): -1 | string {
  if (historyIndex > 0) return -1;
  // A direct link has no in-app predecessor: close into the stories feed.
  const params = new URLSearchParams(location.search);
  params.delete('u');
  params.delete('story');
  const search = params.toString();
  return `${location.pathname}${search ? `?${search}` : ''}${location.hash || ''}`;
}
