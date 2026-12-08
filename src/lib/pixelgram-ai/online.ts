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
