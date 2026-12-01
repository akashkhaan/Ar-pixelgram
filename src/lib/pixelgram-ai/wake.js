// "Hello Pixelgram" wake phrase detection (pure, testable).
const WAKE = /(?:hello|helo|hallo|hey|hi|hii|हेलो|हैलो|हलो|हाय)[\s,!.]*(?:pixel\s*gram|pixal\s*gram|pixelgram|picks?el\s*gram|पिक्सल\s*ग्राम|पिक्सेल\s*ग्राम|पिक्सलग्राम|पिक्सेलग्राम)/i;

/** Returns null when no wake phrase, else the question spoken after it ("" if none). */
export function parseWake(transcript) {
  const t = String(transcript || "");
  const m = WAKE.exec(t);
  if (!m) return null;
  return t.slice(m.index + m[0].length).replace(/^[\s,!.?।]+/, "").trim();
}
