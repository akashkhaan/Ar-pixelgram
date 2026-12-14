import { Capacitor, registerPlugin } from '@capacitor/core';
import { faststartMp4 } from './mp4Faststart';

// WhatsApp jaisa: story video upload se pehle phone par hi H.264 720p me chhota ho jata hai,
// taaki dekhne wale ke phone par tap karte hi turant chale (black screen nahi).
interface StoryVideoPlugin {
  begin(): Promise<{ id: string }>;
  appendChunk(data: { id: string; data: string }): Promise<void>;
  compress(data: { id: string }): Promise<{ path?: string; size?: number; skipped?: boolean }>;
  cleanup(data: { id: string }): Promise<void>;
  addListener(event: 'progress', cb: (e: { id: string; progress: number }) => void): Promise<{ remove: () => Promise<void> }>;
}

const StoryVideo = registerPlugin<StoryVideoPlugin>('StoryVideo');

export function supportsStoryVideoCompress(): boolean {
  return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('StoryVideo');
}

/**
 * Video ko chhota karke naya File deta hai. Kuch bhi fail ho to original file hi lautata hai
 * (pehle jaisa upload chalta rahe). onProgress 0-100.
 */
export async function compressStoryVideo(file: File, onProgress?: (p: number) => void): Promise<File> {
  if (!supportsStoryVideoCompress()) return file;
  let id = '';
  let listener: { remove: () => Promise<void> } | undefined;
  try {
    ({ id } = await StoryVideo.begin());
    // File phone ke native side par copy (0-30%)
    const chunkBytes = 2 * 1024 * 1024;
    for (let offset = 0; offset < file.size; offset += chunkBytes) {
      const bytes = new Uint8Array(await file.slice(offset, offset + chunkBytes).arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      await StoryVideo.appendChunk({ id, data: btoa(binary) });
      onProgress?.(Math.min(30, ((offset + bytes.length) / file.size) * 30));
    }
    // Convert (30-100%)
    listener = await StoryVideo.addListener('progress', e => {
      if (e.id === id) onProgress?.(30 + Math.min(100, Math.max(0, e.progress)) * 0.7);
    });
    const res = await StoryVideo.compress({ id });
    if (res.skipped || !res.path) return /\.mp4$/i.test(file.name) || file.type === 'video/mp4' ? await faststartMp4(file) : file;
    const blob = await (await fetch(Capacitor.convertFileSrc(res.path))).blob();
    if (!blob.size) return file;
    const name = (file.name.replace(/\.[^.]+$/, '') || 'story') + '.mp4';
    onProgress?.(100);
    return await faststartMp4(new File([blob], name, { type: 'video/mp4' }));
  } catch {
    return file;
  } finally {
    void listener?.remove();
    if (id) void StoryVideo.cleanup({ id }).catch(() => {});
  }
}
