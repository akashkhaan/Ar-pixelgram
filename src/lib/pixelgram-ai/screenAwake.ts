// Pixelgram AI khula ho tab phone ki screen jagi rahe. APK: native ScreenAwake plugin;
// website: browser ka Screen Wake Lock (jahan mile).
import { Capacitor, registerPlugin } from "@capacitor/core";

interface ScreenAwakeApi { set(o: { on: boolean }): Promise<void> }
const ScreenAwake = registerPlugin<ScreenAwakeApi>("ScreenAwake");

type Lock = { release(): Promise<void> };
let lock: Lock | null = null;
let wanted = false;

export function keepScreenAwake(on: boolean): void {
  wanted = on;
  if (Capacitor.isNativePlatform()) {
    ScreenAwake.set({ on }).catch(() => {});
    return;
  }
  if (typeof navigator === "undefined") return;
  if (!on) {
    const l = lock; lock = null;
    void l?.release().catch(() => {});
    return;
  }
  const api = (navigator as unknown as { wakeLock?: { request(t: "screen"): Promise<Lock> } }).wakeLock;
  if (!api || lock) return;
  api.request("screen").then((l) => {
    if (wanted && !lock) lock = l; else void l.release().catch(() => {});
  }).catch(() => {});
}
