// Mic + voice for Pixelgram AI. APK (Capacitor) uses the phone's own speech engine through
// native plugins; the website uses the browser's Web Speech API. No API key anywhere.
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { domMediaPlaying, nativeMediaPlaying, quietSound, restoreSound } from "./quietMic";
import { isVoskWake, isWake, parseAiWake, parseWake } from "./wake.js";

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
      // partialResults: true par Android plugin start() ko turant resolve kar deta hai (jawab aane se pehle),
      // isliye sawaal khatam hone ka intezaar "listeningState: stopped" / chuppi se karte hain.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const handles: PluginListenerHandle[] = [];
      const end = () => {
        if (done) return;
        if (timer) clearTimeout(timer);
        handles.forEach((x) => { void x.remove(); });
        SpeechRecognition.stop().catch(() => {});
        finish();
      };
      const wait = (ms: number) => { if (timer) clearTimeout(timer); timer = setTimeout(end, ms); };
      handles.push(await SpeechRecognition.addListener("partialResults", (d: { matches?: string[] }) => {
        const t = d.matches?.[0];
        if (t) { onHeard(t, false); wait(2500); } // bolna ruka to 2.5 sec baad jawab
      }));
      handles.push(await SpeechRecognition.addListener("listeningState", (d: { status?: string }) => {
        if (d.status === "stopped") wait(700); // aakhri shabd aane do
      }));
      wait(9000); // kuch bola hi nahi
      SpeechRecognition.start({ language: lang, maxResults: 1, partialResults: true, popup: false })
        .then((r) => { const t = r?.matches?.[0]; if (t) { onHeard(t, true); wait(300); } })
        .catch(() => end());
      return { stop: end };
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

type WakeWords = { word: string; conf?: number }[];
interface WakeWordApi {
  start(): Promise<void>;
  stop(): Promise<void>;
  addListener(ev: "result", fn: (d: { text?: string; words?: WakeWords }) => void): Promise<PluginListenerHandle>;
}
const WakeWord = registerPlugin<WakeWordApi>("WakeWord");

export interface WakeListener {
  /** Mic poori tarah chhod de tab resolve hota hai. */
  stop: () => Promise<void>;
}

/**
 * Background me sirf "AI" (ya "hello pixelgram") ka intezaar.
 * APK: offline WakeWord engine — mic ek baar khulta hai, koi tick nahi.
 * Website: browser ka speech engine (purana loop).
 * `onWake(rest)` ek hi baar chalta hai; mic chhodne ka promise `released` me milta hai.
 */
export function listenForWake(lang: string, onWake: (rest: string, released: Promise<void>) => void): WakeListener {
  let stopped = false;
  let stopping: Promise<void> | null = null;

  if (isNative()) {
    let handle: PluginListenerHandle | null = null;
    const ready = (async () => {
      const { SpeechRecognition } = await import("@capacitor-community/speech-recognition");
      const perm = await SpeechRecognition.checkPermissions();
      if (perm.speechRecognition !== "granted") {
        const r = await SpeechRecognition.requestPermissions();
        if (r.speechRecognition !== "granted") return;
      }
      if (stopped) return;
      handle = await WakeWord.addListener("result", (d) => {
        if (stopped) return;
        if (!isVoskWake(d.words && d.words.length ? d.words : d.text ?? "")) return;
        onWake("", stop());
      });
      if (stopped) return;
      await WakeWord.start();
    })().catch(() => {});
    const stop = () => {
      if (stopping) return stopping;
      stopped = true;
      stopping = (async () => {
        await ready;
        await handle?.remove().catch(() => {});
        handle = null;
        await WakeWord.stop().catch(() => {});
      })();
      return stopping;
    };
    return { stop };
  }

  const loop = listenLoop(lang, (text, final) => {
    if (stopped || !isWake(text)) return;
    const rest = parseAiWake(text)?.rest || parseWake(text) || "";
    // "ai" bina final ke bhi turant kholo; sawaal ho to final ka intezaar
    if (!final && rest.length >= 8) return;
    onWake(rest, stop());
  });
  const stop = () => {
    if (stopping) return stopping;
    stopped = true;
    loop.stop();
    // browser ka mic poori tarah band ho jaye
    stopping = new Promise<void>((r) => setTimeout(r, 250));
    return stopping;
  };
  return { stop };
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
