// Wake-listener ke "tick" beep ko chup rakhta hai (sirf APK me; website par kuch nahi karta).
// Native QuietMic plugin beep wali streams ko tab tak band rakhta hai jab tak app me koi
// awaaz nahi chal rahi; koi reel/gaana/call bajte hi awaaz turant wapas khul jaati hai.
import { Capacitor, registerPlugin } from "@capacitor/core";

interface QuietMicApi {
  quiet(): Promise<void>;
  restore(): Promise<void>;
  isMediaPlaying(): Promise<{ playing: boolean }>;
}
const QuietMic = registerPlugin<QuietMicApi>("QuietMic");
const native = () => Capacitor.isNativePlatform();

// quiet/restore hamesha isi kram me chalein jis kram me maange gaye
let chain: Promise<void> = Promise.resolve();
const queue = (fn: () => Promise<void>) => (chain = chain.then(fn).catch(() => {}));

// Ab AI ka mic offline engine par lagatar khula rehta hai (koi tick nahi), isliye phone ki
// awaaz chup karne ki zaroorat nahi — notification/gaana sab normal rehte hain.
export function quietSound(): Promise<void> {
  return Promise.resolve();
}
export function restoreSound(): Promise<void> {
  return native() ? queue(() => QuietMic.restore()) : Promise.resolve();
}

/** Page par koi video/audio awaaz ke saath chal raha hai? */
export function domMediaPlaying(): boolean {
  if (typeof document === "undefined") return false;
  const els = document.querySelectorAll<HTMLMediaElement>("video, audio");
  for (const el of Array.from(els)) {
    if (!el.paused && !el.ended && !el.muted && el.volume > 0) return true;
  }
  return false;
}

/** Phone par koi awaaz baj rahi hai? (page ke bahar bana audio bhi pakadta hai) */
export async function nativeMediaPlaying(): Promise<boolean> {
  if (!native()) return false;
  try { return (await QuietMic.isMediaPlaying()).playing; } catch { return false; }
}
