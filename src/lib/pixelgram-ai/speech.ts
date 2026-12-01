// Mic + voice for Pixelgram AI. APK (Capacitor) uses the phone's own speech engine through
// native plugins; the website uses the browser's Web Speech API. No API key anywhere.
import { Capacitor } from "@capacitor/core";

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

/** Keeps listening in short rounds until stopped; calls onHeard for every transcript. */
export function listenLoop(lang: string, onHeard: Heard): Listener {
  let stopped = false;
  let cur: Listener | null = null;
  const round = async () => {
    if (stopped) return;
    cur = await listenOnce(lang, onHeard, () => { if (!stopped) setTimeout(round, 600); });
    if (stopped) cur.stop();
  };
  round();
  return { stop: () => { stopped = true; cur?.stop(); } };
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
