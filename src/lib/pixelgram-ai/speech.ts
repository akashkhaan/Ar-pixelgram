// Mic + voice for Pixelgram AI. APK (Capacitor) uses the phone's own speech engine through
// native plugins; the website uses the browser's Web Speech API. No API key anywhere.
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { domMediaPlaying, nativeMediaPlaying, quietSound, restoreSound } from "./quietMic";
import { isVoskWake, isWake, parseAiWake, parseWake } from "./wake.js";
import { listenNativeOnce, type NativeSpeech } from "./nativeListen.js";

export type Heard = (text: string, final: boolean) => void;
export interface Listener { stop: () => void }

const isNative = () => Capacitor.isNativePlatform();

type WakeWords = { word: string; conf?: number }[];
interface WakeWordApi {
  start(opts?: { mode?: "wake" | "talk" }): Promise<void>;
  stop(): Promise<void>;
  pause(opts: { paused: boolean }): Promise<void>;
  mark(): Promise<void>;
  takeAudio(): Promise<{ data: string }>;
  status(): Promise<{ ready: boolean; downloading: boolean; listening: boolean; mode?: string | null }>;
  addListener(ev: "result" | "partial", fn: (d: { text?: string; words?: WakeWords; mode?: string | null }) => void): Promise<PluginListenerHandle>;
}
const WakeWord = registerPlugin<WakeWordApi>("WakeWord");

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

// Website par AI mic hamesha band (browser ka mic tick-tick karta hai); sirf APK me chalta hai.
export function speechSupported() {
  return isNative();
}

/**
 * APK: AI khula ho tab offline engine "talk" mode me lagatar sunta hai — mic ek hi baar khulta
 * hai aur AI band hone tak khula rehta hai, isliye Google engine wala "tick" kabhi nahi aata.
 * Har sawaal ke liye sirf listener lagta/hat-ta hai, mic band-chalu nahi hota.
 */
const TALK_SILENCE_MS = 12000;
const TALK_STABLE_MS = 1100; // beech ki saans par baat na kate; engine ka final ~0.9s chuppi par aata hai
let talkOn = false;
let talkPaused = false;
let talkReady: boolean | null = null;

async function talkAvailable(): Promise<boolean> {
  if (talkReady) return true;
  try {
    const st = await WakeWord.status();
    talkReady = !!st.ready;
  } catch { talkReady = false; }
  return talkReady;
}

/** AI band hote hi talk-mode mic chhodo (phir "AI" wala wake engine wapas chalta hai). */
export async function endTalk(): Promise<void> {
  if (!isNative() || !talkOn) return;
  talkOn = false;
  talkPaused = false;
  await WakeWord.stop().catch(() => {});
}

/** AI khulte hi mic taiyaar kar do (greeting ke dauraan) taaki pehli baat hi sun le. */
export async function prepareTalk(): Promise<void> {
  if (!isNative() || talkOn || !(await talkAvailable())) return;
  talkOn = true;
  await WakeWord.start({ mode: "talk" }).catch(() => {});
}

async function talkListenOnce(onHeard: Heard, onDone: () => void): Promise<Listener> {
  let done = false;
  let silence: ReturnType<typeof setTimeout> | undefined;
  let stable: ReturnType<typeof setTimeout> | undefined;
  let last = "";
  const handles: PluginListenerHandle[] = [];
  const finish = () => {
    if (done) return;
    done = true;
    if (silence) clearTimeout(silence);
    if (stable) clearTimeout(stable);
    handles.forEach((h) => { void h.remove().catch(() => {}); });
    onDone();
  };
  handles.push(await WakeWord.addListener("partial", (d) => {
    if (done) return;
    const t = (d.text || "").trim();
    if (!t) return;
    if (silence) { clearTimeout(silence); silence = undefined; }
    if (t !== last) {
      last = t;
      onHeard(t, false);
      if (stable) clearTimeout(stable);
      // words badalna band → user ruk gaya → turant jawab
      stable = setTimeout(() => {
        if (done || !last) return;
        onHeard(last, true);
        finish();
      }, TALK_STABLE_MS);
    }
  }));
  handles.push(await WakeWord.addListener("result", (d) => {
    if (done || d.mode !== "talk") return; // purane "AI" wake engine ka result nahi
    const t = (d.text || "").trim();
    if (!t) return;
    onHeard(t, true);
    finish();
  }));
  await prepareTalk();
  await WakeWord.mark().catch(() => {});
  if (talkPaused) { talkPaused = false; await WakeWord.pause({ paused: false }).catch(() => {}); }
  // chuppi me bhi mic khula rehta hai; sirf naya round (bina mic restart ke)
  silence = setTimeout(finish, TALK_SILENCE_MS);
  return { stop: finish };
}

/** Listen once (until a pause). `onHeard` gets partial and final text; `onDone` when it stops. */
export async function listenOnce(lang: string, onHeard: Heard, onDone: () => void): Promise<Listener> {
  if (isNative() && (await talkAvailable())) {
    try {
      return await talkListenOnce(onHeard, onDone);
    } catch { /* neeche purana engine */ }
  }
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
      // final jawab "stopped" ke baad aata hai — uska intezaar nativeListen.js me hota hai.
      const l = await listenNativeOnce(SpeechRecognition as unknown as NativeSpeech, lang, onHeard, finish);
      return { stop: l.stop };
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


export interface WakeListener {
  /** Mic poori tarah chhod de tab resolve hota hai. */
  stop: () => Promise<void>;
}

// Reel/video/post ki awaaz speaker se mic tak jaakar "AI" jaisi sunai de sakti hai.
// Jab koi video/audio awaaz ke saath chal raha ho (ya abhi-abhi ruka ho),
// tab wake ko ignore karo — taaki AI bina bole na khule.
let lastMediaSoundAt = 0;
if (typeof document !== "undefined") {
  document.addEventListener("pause", (e) => {
    const el = e.target as HTMLMediaElement | null;
    if (el && !el.muted && el.volume > 0) lastMediaSoundAt = Date.now();
  }, true);
}
function mediaSoundPlaying(): boolean {
  if (typeof document === "undefined") return false;
  const els = document.querySelectorAll<HTMLMediaElement>("video, audio");
  for (const el of Array.from(els)) {
    if (!el.paused && !el.ended && !el.muted && el.volume > 0) {
      lastMediaSoundAt = Date.now();
      return true;
    }
  }
  return Date.now() - lastMediaSoundAt < 1500;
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
        if (mediaSoundPlaying()) return;
        onWake("", stop());
      });
      if (stopped) return;
      talkOn = false;
      await WakeWord.start({ mode: "wake" });
    })().catch(() => {});
    const stop = () => {
      if (stopping) return stopping;
      stopped = true;
      const release = (async () => {
        await ready;
        await handle?.remove().catch(() => {});
        handle = null;
        await WakeWord.stop().catch(() => {});
      })();
      // APK me WakeWord.stop() latak jaata hai -> mic kabhi wapas nahi milta aur
      // AI khulta hai par sunta nahi. 450ms baad aage badh jao.
      stopping = Promise.race([release, new Promise<void>((r) => setTimeout(r, 450))]);
      return stopping;
    };
    return { stop };
  }

  const loop = listenLoop(lang, (text, final) => {
    if (stopped || !isWake(text)) return;
    if (mediaSoundPlaying()) return;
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
    // AI apni hi awaaz na sune: bolte waqt sunna roko, mic khula rehta hai
    if (talkOn) { talkPaused = true; await WakeWord.pause({ paused: true }).catch(() => {}); }
    try {
      const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
      await TextToSpeech.speak({ text, lang: code, rate: 1, pitch: 1, volume: 1 });
    } catch { /* no voice on device → text only */ }
    if (talkOn && talkPaused) { talkPaused = false; await WakeWord.pause({ paused: false }).catch(() => {}); }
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

/** Pichle sawaal ki asli awaaz (WAV data URL) — online AI ise sun ke samjhta hai. APK talk mode me hi. */
export async function takeTalkAudio(): Promise<string | null> {
  if (!isNative() || !talkOn) return null;
  try {
    const { data } = await WakeWord.takeAudio();
    return data || null;
  } catch {
    return null;
  }
}
