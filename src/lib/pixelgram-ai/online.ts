// Pixelgram AI — app ke bahar ke sawaal ka asli AI (Gemini) jawab, hamare server ke through.
// AI key sirf server par hai, app me nahi. Hisaab (maths) app khud turant karta hai.
export type ChatMsg = { role: "user" | "assistant"; content: string };

const API = (import.meta.env.VITE_MUSIC_API_URL || "https://ar-pixelgram-music-api.onrender.com").replace(/\/+$/, "");

function mathAnswer(q: string): string | null {
  const expr = q.toLowerCase()
    .replace(/plus|jod/g, "+").replace(/minus|ghata/g, "-")
    .replace(/into|guna|times/g, "*").replace(/divided by|bhag/g, "/")
    .replace(/[^\d+\-*/().\s]/g, "").trim();
  if (!/\d\s*[+\-*/]\s*\d/.test(expr) || !/^[\d+\-*/().\s]+$/.test(expr)) return null;
  try {
    const v = Function(`"use strict";return (${expr})`)() as number;
    return Number.isFinite(v) ? `${expr.replace(/\s+/g, " ")} = ${Math.round(v * 1e6) / 1e6}` : null;
  } catch { return null; }
}

// "AI" bolte hi free Render server ko jaga do; sawaal poora hote tak server taiyar rahega.
export function warmOnline(): void {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  void fetch(`${API}/api/ai-chat`, { method: "OPTIONS", signal: ctrl.signal })
    .catch(() => {})
    .finally(() => clearTimeout(timer));
}

export async function askOnline(messages: ChatMsg[]): Promise<string | null> {
  const q = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const math = mathAnswer(q);
  if (math) return math;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30_000); // free server so raha ho to jagne do
    try {
      const r = await fetch(`${API}/api/ai-chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages }),
        signal: ctrl.signal,
      });
      if (r.ok) {
        const t = ((await r.json()) as { text?: string }).text?.trim();
        if (t) return t;
      }
    } catch { /* dobara try */ } finally { clearTimeout(timer); }
  }
  return null;
}

// "photo banao" — Gemini se asli photos banwao (hamare server ke through). Fail ho to [].
export async function generateImages(subject: string, count: number): Promise<string[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90_000);
  try {
    const r = await fetch(`${API}/api/ai-image`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject, count }),
      signal: ctrl.signal,
    });
    if (!r.ok) return [];
    const imgs = ((await r.json()) as { images?: unknown }).images;
    return Array.isArray(imgs) ? imgs.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

// Phone ki ghadi galat ho sakti hai: internet ka asli time lo aur Bharat (IST) me badlo.
async function internetUtcMs(): Promise<number | null> {
  const tries: Array<() => Promise<number | null>> = [
    async () => {
      const r = await fetch("https://worldtimeapi.org/api/timezone/Asia/Kolkata", { signal: AbortSignal.timeout(3500), cache: "no-store" });
      if (!r.ok) return null;
      const j = (await r.json()) as { unixtime?: number };
      return typeof j.unixtime === "number" ? j.unixtime * 1000 : null;
    },
    async () => {
      const r = await fetch("https://timeapi.io/api/Time/current/zone?timeZone=UTC", { signal: AbortSignal.timeout(3500), cache: "no-store" });
      if (!r.ok) return null;
      const j = (await r.json()) as { dateTime?: string };
      const ms = j.dateTime ? Date.parse(j.dateTime.replace(/\.\d+$/, "") + "Z") : NaN;
      return Number.isFinite(ms) ? ms : null;
    },
    async () => {
      const r = await fetch(`${API}/api/ai-chat`, { method: "OPTIONS", signal: AbortSignal.timeout(5000), cache: "no-store" });
      const ms = Date.parse(r.headers.get("date") || "");
      return Number.isFinite(ms) ? ms : null;
    },
  ];
  for (const t of tries) {
    try { const ms = await t(); if (ms) return ms; } catch { /* next */ }
  }
  return null;
}

/** Date jiske local getters (getHours, getDate...) Bharat ka asli time dete hain. */
export async function realIndiaNow(): Promise<Date> {
  const started = Date.now();
  const utc = (await internetUtcMs()) ?? Date.now();
  const elapsed = Date.now() - started;
  const istMs = utc + elapsed / 2 + 330 * 60_000;
  const shifted = new Date(istMs);
  // UTC getters = IST; local Date bana do taaki purana formatter wahi dikhaye.
  return new Date(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), shifted.getUTCHours(), shifted.getUTCMinutes(), shifted.getUTCSeconds());
}

// Photo ko chhota JPEG banao (server tak jaldi pahunche), phir Gemini se edit karwao. Fail ho to null.
async function shrinkPhoto(file: File, max = 1280): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const el = new Image();
      el.onload = () => ok(el);
      el.onerror = () => fail(new Error("Photo khul nahi payi"));
      el.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export type PhotoEditResult = { image: string | null; reason: "ok" | "network" | "limit" | "blocked" | "server" };

/** Gallery photo edit. Network fail aur server/AI fail alag batata hai (sahi message ke liye). */
export async function editPhoto(file: File, instruction: string): Promise<PhotoEditResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 120_000);
  let image: string;
  try {
    image = await shrinkPhoto(file);
  } catch {
    clearTimeout(timer);
    return { image: null, reason: "server" };
  }
  let r: Response;
  try {
    r = await fetch(`${API}/api/ai-photo-edit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image, instruction }),
      signal: ctrl.signal,
    });
  } catch {
    clearTimeout(timer);
    return { image: null, reason: "network" };
  }
  try {
    const j = (await r.json().catch(() => ({}))) as { image?: unknown; detail?: unknown };
    if (r.ok && typeof j.image === "string") return { image: j.image, reason: "ok" };
    const d = String(j.detail || "");
    if (/429|quota|billing|free tier|exhausted|limit/i.test(d)) return { image: null, reason: "limit" };
    if (/SAFETY|PROHIBITED|blocked|IMAGE_OTHER/i.test(d)) return { image: null, reason: "blocked" };
    return { image: null, reason: "server" };
  } finally {
    clearTimeout(timer);
  }
}

/** User ki asli awaaz Gemini ko — wo sun ke batata hai kya kaha (heard) aur jawab (reply). Fail ho to null. */
export async function askVoice(audio: string, messages: ChatMsg[], hint: string): Promise<{ heard: string; reply: string } | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const r = await fetch(`${API}/api/ai-voice`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ audio, messages, hint }),
      signal: ctrl.signal,
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { heard?: unknown; reply?: unknown };
    return { heard: typeof j.heard === "string" ? j.heard.trim() : "", reply: typeof j.reply === "string" ? j.reply.trim() : "" };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
