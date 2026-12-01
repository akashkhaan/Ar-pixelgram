// Mic + voice for Pixelgram AI. APK (Capacitor) uses the phone's own speech engine through
// native plugins; the website uses the browser's Web Speech API. No API key anywhere.
import { Capacitor } from "@capacitor/core";
import { domMediaPlaying, nativeMediaPlaying, quietSound, restoreSound } from "./quietMic";

export type Heard = (text: string, final: boolean) => void;
export interface Listener { stop: () => void }

const isNative = () => Capacitor.isNativePlatform();

type WebRec = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
};
function webCtor(): (new () => WebRec) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => WebRec; webkitSpeechRecognition?: new () => WebRec };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechSupported() {
  return isNative() || !!webCtor();
}

/** Listen once (until a pause). `onHeard` gets partial and final text; `onDone` when it stops. */
export async function listenOnce(lang: string, onHeard: Heard, onDone: () => void): Promise<Listener> {
  if (isNative()) {
    const { SpeechRecognition } = await import("@capacitor-community/speech-recognition");
    let done = false;
    const finish = () => { if (!done) { done = true; onDone(); } };
    try {
      const perm = await SpeechRecognition.checkPermissions();
      if (perm.speechRecognition !== "granted") {
        const r = await SpeechRecognition.requestPermissions();
        if (r.speechRecognition !== "granted") { finish(); return { stop: () => {} }; }
      }
      const h = await SpeechRecognition.addListener("partialResults", (d: { matches?: string[] }) => {
        const t = d.matches?.[0];
        if (t) onHeard(t, false);
      });
      SpeechRecognition.start({ language: lang, maxResults: 1, partialResults: true, popup: false })
        .then((r) => { const t = r?.matches?.[0]; if (t) onHeard(t, true); })
        .catch(() => {})
        .finally(() => { h.remove(); finish(); });
      return { stop: () => { SpeechRecognition.stop().catch(() => {}); } };
    } catch {
      finish();
      return { stop: () => {} };
    }
  }
  const C = webCtor();
  if (!C) { onDone(); return { stop: () => {} }; }
  const rec = new C();
  rec.lang = lang; rec.continuous = false; rec.interimResults = true;
  rec.onresult = (e) => {
    let text = ""; let final = false;
    for (let i = 0; i < e.results.length; i++) {
      const r = e.results[i];
      if (!r) continue;
      text += r[0].transcript;
      if (r.isFinal) final = true;
    }
    onHeard(text, final);
  };
  rec.onerror = () => {};
  rec.onend = onDone;
  try { rec.start(); } catch { onDone(); }
  return { stop: () => { try { rec.stop(); } catch { /* ignore */ } } };
}

/**
 * Wake listener: keeps listening in short rounds until stopped; calls onHeard for every transcript.
 * Phone ka speech engine har round par "tick" beep bajata hai, isliye:
 *  - jab app me koi awaaz (reel, gaana, call) chal rahi ho tab sunna rok dete hain,
 *  - baaki waqt beep wali streams chup rakhte hain aur rukte hi wapas khol dete hain.
 */
export function listenLoop(lang: string, onHeard: Heard): Listener {
  let stopped = false;
  let cur: Listener | null = null;
  let watch: ReturnType<typeof setInterval> | undefined;
  let hits = 0;
  const endWatch = () => { if (watch) clearInterval(watch); watch = undefined; };
  // koi awaaz shuru hui → mic chhodo aur awaaz turant wapas kholo
  const yieldToMedia = () => { endWatch(); cur?.stop(); void restoreSound(); };
  const onPlaying = (e: Event) => {
    const el = e.target as HTMLMediaElement | null;
    if (!stopped && el && !el.muted && el.volume > 0) yieldToMedia();
  };
  if (typeof document !== "undefined") document.addEventListener("playing", onPlaying, true);

  const round = async () => {
    if (stopped) return;
    if (domMediaPlaying() || (await nativeMediaPlaying())) {
      await restoreSound();
      if (!stopped) setTimeout(round, 1000);
      return;
    }
    await quietSound();
    if (stopped) { void restoreSound(); return; }
    hits = 0;
    watch = setInterval(async () => {
      if (domMediaPlaying()) { yieldToMedia(); return; }
      hits = (await nativeMediaPlaying()) ? hits + 1 : 0; // ek baar = khud beep ho sakta hai
      if (hits >= 2) yieldToMedia();
    }, 700);
    cur = await listenOnce(lang, onHeard, () => { endWatch(); if (!stopped) setTimeout(round, 300); });
    if (stopped) cur.stop();
  };
  round();
  return {
    stop: () => {
      stopped = true;
      endWatch();
      if (typeof document !== "undefined") document.removeEventListener("playing", onPlaying, true);
      cur?.stop();
      void restoreSound();
    },
  };
}

export async function speak(text: string, lang: "en" | "hi" | "hinglish"): Promise<void> {
  const code = lang === "en" ? "en-IN" : "hi-IN";
  if (isNative()) {
    try {
      const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
      await TextToSpeech.speak({ text, lang: code, rate: 1, pitch: 1, volume: 1 });
    } catch { /* no voice on device → text only */ }
    return;
  }
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  await new Promise<void>((resolve) => {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = window.speechSynthesis.getVoices().find((x) => x.lang.toLowerCase().startsWith(code.slice(0, 2)));
    if (v) u.voice = v;
    u.lang = v?.lang ?? code;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
}

export async function stopSpeaking() {
  if (isNative()) {
    try { const { TextToSpeech } = await import("@capacitor-community/text-to-speech"); await TextToSpeech.stop(); } catch { /* ignore */ }
  } else if (typeof window !== "undefined") window.speechSynthesis?.cancel();
}
