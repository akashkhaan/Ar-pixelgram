// Wake phrases for Pixelgram AI (pure, testable).
//
// Do wake raste hain:
//   1) "AI" / "a.i" / "एआई" — jaldi khulne wala (bas ek chhota word)
//   2) "Hello Pixelgram" — purana, poora naam (jaisa pehle tha)
// Dono kaam karte hain; "hai"/"chai" jaisi baaton me galti se na khule isliye
// AI ke liye poora alag word hona zaroori hai (shuru me ya space ke baad).

const HELLO = /(?:hello|helo|hallo|hey|hi|hii|हेलो|हैलो|हलो|हाय)[\s,!.]*(?:pixel\s*gram|pixal\s*gram|pixelgram|picks?el\s*gram|पिक्सल\s*ग्राम|पिक्सेल\s*ग्राम|पिक्सलग्राम|पिक्सेलग्राम)/i;

// "ai", "AI", "a i", "a.i.", "एआई", "ए आई", "ऐ आई", "ए.आई." — apne aap khada word
const AI = /(?:^|[\s,!.?।])(?:a[\s.]*i[\s.]*|[एऐ][\s.]*आ[\s.]*[ईइ][\s.]*)(?=$|[\s,!.?।])/i;

const strip = (s) => s.replace(/^[\s,!.?।]+/, '').trim();

/** Purana "Hello Pixelgram" — text ke baad ka sawaal ("" agar kuch nahi). */
export function parseWake(transcript) {
  const t = String(transcript || '');
  const m = HELLO.exec(t);
  if (!m) return null;
  return strip(t.slice(m.index + m[0].length));
}

/**
 * Naya: sirf "AI"/"ai" bolne par turant khulna.
 * Returns { rest } jab wake mile (rest = usi saans me poocha gaya sawaal),
 * warna null.
 */
export function parseAiWake(transcript) {
  const t = String(transcript || '');
  if (!t.trim()) return null;
  const m = AI.exec(t);
  if (!m) return null;
  const start = m.index + m[0].length;
  return { rest: strip(t.slice(start)) };
}

/** Koi bhi wake phrase? (hello pixelgram ya AI) */
export function isWake(transcript) {
  return parseWake(transcript) !== null || parseAiWake(transcript) !== null;
}

/**
 * APK ka offline (bina tick wala) Hindi wake engine "AI" ko "एआई" likhta hai.
 * `input` = text ya [{ word, conf }].
 * Wake: "एआई" (andaaza >= 0.5), "ए" ke turant baad "आई", "पिक्सल ग्राम",
 * ya purane English engine ka "a i".
 */
export function isVoskWake(input, minConf = 0.5) {
  const words = Array.isArray(input)
    ? input.map((w) => ({ word: String((w && w.word) || '').toLowerCase(), conf: typeof (w && w.conf) === 'number' ? w.conf : 1 }))
    : String(input || '').toLowerCase().split(/\s+/).filter(Boolean).map((word) => ({ word, conf: 1 }));
  const sure = (w) => w.conf >= minConf;
  for (let i = 0; i < words.length; i++) {
    const a = words[i];
    const b = words[i + 1];
    if (a.word === 'एआई' && sure(a)) return true;
    if (!b) continue;
    if (((a.word === 'ए' && b.word === 'आई') || (a.word === 'a' && b.word === 'i')) && a.conf >= 0.6 && b.conf >= 0.6) return true;
    if ((a.word === 'पिक्सल' && b.word === 'ग्राम') || (a.word === 'pixel' && b.word === 'gram')) return true;
  }
  return false;
}
