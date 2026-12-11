import { Capacitor, registerPlugin } from '@capacitor/core';

/** Phone gallery ki ek photo ya video (MediaStore) */
export interface GalleryItem {
  id: string;
  uri: string;
  type: 'image' | 'video';
  mimeType: string;
  fileName: string;
  size: number;
  durationMs: number;
}

interface DeviceGalleryPluginApi {
  hasAccess(): Promise<{ granted: boolean }>;
  listMedia(options: { limit?: number; type?: 'all' | 'image' | 'video' }): Promise<{ items: GalleryItem[] }>;
  thumbnail(options: { uri: string; video: boolean; size?: number }): Promise<{ data: string }>;
  saveImage(options: { data: string; fileName?: string }): Promise<{ uri: string }>;
}

const DeviceGallery = registerPlugin<DeviceGalleryPluginApi>('DeviceGallery');

export function canUseInAppGallery(): boolean {
  return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('DeviceGallery');
}

let cachedItems: GalleryItem[] | null = null;
let loading: Promise<GalleryItem[]> | null = null;
const thumbCache = new Map<string, string>();
const thumbLoading = new Map<string, Promise<string>>();

export function getCachedGallery(): GalleryItem[] | null {
  return cachedItems;
}

export async function hasGalleryAccess(): Promise<boolean> {
  if (!canUseInAppGallery()) return false;
  try {
    return (await DeviceGallery.hasAccess()).granted;
  } catch {
    return false;
  }
}

/** Gallery list (cache ke saath, taaki dobara turant khule) */
export function loadGallery(force = false): Promise<GalleryItem[]> {
  if (!force && cachedItems) return Promise.resolve(cachedItems);
  if (loading) return loading;
  loading = DeviceGallery.listMedia({ limit: 600, type: 'all' })
    .then(({ items }) => {
      cachedItems = (items || []).filter((item) => item?.uri);
      return cachedItems;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

export function getCachedThumb(item: GalleryItem): string | undefined {
  return thumbCache.get(item.uri);
}

export function loadThumb(item: GalleryItem): Promise<string> {
  const cached = thumbCache.get(item.uri);
  if (cached) return Promise.resolve(cached);
  const pending = thumbLoading.get(item.uri);
  if (pending) return pending;
  const p = DeviceGallery.thumbnail({ uri: item.uri, video: item.type === 'video', size: 256 })
    .then(({ data }) => {
      thumbCache.set(item.uri, data);
      return data;
    })
    .finally(() => thumbLoading.delete(item.uri));
  thumbLoading.set(item.uri, p);
  return p;
}

/** Gallery item ko File me badlo (WebView local server se content:// padhta hai) */
export async function galleryItemToFile(item: GalleryItem): Promise<File> {
  const response = await fetch(Capacitor.convertFileSrc(item.uri));
  if (!response.ok) throw new Error(`Media read failed (${response.status})`);
  const blob = await response.blob();
  if (!blob.size) throw new Error('Empty media');
  const fallbackType = item.type === 'video' ? 'video/mp4' : 'image/jpeg';
  return new File([blob], item.fileName || `${item.type}_${item.id}`, { type: item.mimeType || blob.type || fallbackType });
}

/** Photo (data: URL ya https URL) ko phone ki gallery me save karo. Android par native, baaki jagah download. */
export async function savePhotoToGallery(src: string): Promise<boolean> {
  let data = src;
  if (!src.startsWith('data:')) {
    const blob = await (await fetch(src)).blob();
    data = await new Promise<string>((ok, fail) => {
      const reader = new FileReader();
      reader.onload = () => ok(String(reader.result));
      reader.onerror = () => fail(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  const fileName = `pixelgram_ai_${Date.now()}`;
  if (Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('DeviceGallery')) {
    await DeviceGallery.saveImage({ data, fileName });
    cachedItems = null; // gallery dobara khule to nayi photo dikhe
    return true;
  }
  const a = document.createElement('a');
  a.href = data;
  a.download = `${fileName}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}
