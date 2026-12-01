// Pixelgram AI — app ke bahar ke sawaal ka jawab, bina kisi AI company / API key ke.
// Hisaab (maths) app khud karta hai; baaki sawaal ka jawab free Wikipedia se aata hai.
export type ChatMsg = { role: "user" | "assistant"; content: string };

const FILLER = /\b(kya|hai|hain|ho|hota|hoti|kaun|kon|kaha|kahan|kab|kaise|kese|kitna|kitni|ke|ka|ki|ko|me|mein|se|bare|baare|batao|bata|bataiye|do|mujhe|muje|please|plz|tell|me|about|what|is|are|who|was|the|a|an|of|yaar|bhai|ai)\b|[?!.,]/gi;

function mathAnswer(q: string): string | null {
  const expr = q.toLowerCase()
    .replace(/plus|jod|aur/g, "+").replace(/minus|ghata/g, "-")
    .replace(/into|guna|x|times/g, "*").replace(/divided by|bhag|by/g, "/")
    .replace(/[^\d+\-*/().\s]/g, "").trim();
  if (!/\d\s*[+\-*/]\s*\d/.test(expr) || !/^[\d+\-*/().\s]+$/.test(expr)) return null;
  try {
    const v = Function(`"use strict";return (${expr})`)() as number;
    return Number.isFinite(v) ? `${expr.replace(/\s+/g, " ")} = ${Math.round(v * 1e6) / 1e6}` : null;
  } catch { return null; }
}

// Hinglish shabd -> English, taaki Wikipedia sahi page dhoondhe
const HINGLISH: [RegExp, string][] = [
  [/\brajdhani\b/gi, "capital"], [/\bpradhan ?mantri\b/gi, "prime minister"], [/\brashtrapati\b/gi, "president"],
  [/\bmukhya ?mantri\b/gi, "chief minister"], [/\bdesh\b/gi, "country"], [/\bnadi\b/gi, "river"], [/\bpahad\b/gi, "mountain"],
  [/\bkisne banaya\b|\bkisne banwaya\b/gi, ""], [/\bsabse bada\b/gi, "largest"], [/\bsabse uncha\b/gi, "highest"],
];

async function wiki(lang: "hi" | "en", query: string): Promise<string | null> {
  // ek hi request: sabse milta-julta page + uski pehli 3 lines
  const url = `https://${lang}.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=1&prop=extracts&exintro=1&explaintext=1&exsentences=3&format=json&origin=*`;
  const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) return null;
  const pages = (await r.json())?.query?.pages as Record<string, { extract?: string }> | undefined;
  const text = pages ? Object.values(pages)[0]?.extract?.trim() : undefined;
  return text || null;
}

export async function askOnline(messages: ChatMsg[]): Promise<string | null> {
  const q = [...messages].reverse().find((m) => m.role === "user")?.content || "";
  const math = mathAnswer(q);
  if (math) return math;
  let t = q;
  for (const [re, en] of HINGLISH) t = t.replace(re, en);
  const query = t.replace(FILLER, " ").replace(/\s+/g, " ").trim() || q;
  try {
    const hindi = /[\u0900-\u097F]/.test(q);
    return (hindi ? await wiki("hi", query) : null) || (await wiki("en", query)) || (await wiki("hi", query));
  } catch {
    return null;
  }
}
