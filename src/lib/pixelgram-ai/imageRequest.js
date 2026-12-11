// Pixelgram AI — "mujhe 10 ... photo do" jaise sawaal pehchaan kar screen par photos dikhane ke liye.
const PHOTO = /(photo|photos|foto|image|images|pic|pics|picture|pictures|tasveer|tasvir|wallpaper|फोटो|तस्वीर|चित्र)/i;
const ASK = /(create|credit|kriyet|krieit|क्रिएट|do|de|dena|dijiye|dikhao|dikha|dikhado|bhejo|bhej|lao|chahiye|show|give|send|generate|bana|banao|want|need|दो|दिखाओ|भेजो|चाहिए|बनाओ)/i;
const FILLER = /\b(mujhe|muje|meko|mko|mereko|hame|hume|ai|please|plz|pls|koi|ka|ki|ke|ko|jisko|jiski|jiska|jinki|age|umar|saal|year|years|old|wali|wala|wale|aur|or|and|me|of|a|an|the)\b/gi;
const WORD_NUM = { ek: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4, four: 4, panch: 5, paanch: 5, five: 5, che: 6, chhe: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8, nau: 9, nine: 9, das: 10, dus: 10, ten: 10 };

export const MAX_IMAGES = 10;

/** Returns { count, subject } when the user is asking for photos, otherwise null. */
export function parseImageRequest(text) {
  const t = String(text || "").trim();
  if (!t || !PHOTO.test(t) || !ASK.test(t)) return null;
  let count = 1; // ChatGPT jaisa: ginti na bole to ek photo
  const lead = t.match(/\b(\d{1,3})\b(?!\s*(saal|sal|year|years|yrs|ki age|age))/i);
  if (lead) count = Number(lead[1]);
  else {
    const w = t.toLowerCase().match(/\b(ek|one|two|teen|three|char|chaar|four|panch|paanch|five|che|chhe|six|saat|seven|aath|eight|nau|nine|das|dus|ten)\b/);
    if (w) count = WORD_NUM[w[1]];
  }
  count = Math.min(Math.max(count || 1, 1), MAX_IMAGES);
  const subject = t
    .replace(new RegExp(PHOTO.source, "gi"), " ")
    .replace(new RegExp(`\\b${ASK.source}\\b`, "gi"), " ")
    .replace(/\b\d{1,3}\b/g, " ")
    .replace(FILLER, " ")
    .replace(/[?!.,।]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { count, subject: subject || "beautiful nature" };
}

/** Image URLs (free AI image service) — always tasteful, fully clothed, adult-only portraits. */
export function imageUrls(req, seedBase = Date.now()) {
  const prompt = `${req.subject}, high quality photo, tasteful, fully clothed, adult, safe for work`;
  return Array.from({ length: req.count }, (_, i) =>
    `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=512&height=640&nologo=true&safe=true&seed=${(seedBase + i * 7919) % 1000000}`);
}
