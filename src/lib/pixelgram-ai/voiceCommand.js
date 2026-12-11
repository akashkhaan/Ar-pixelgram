// Pixelgram AI — awaaz ke seedhe hukm: gallery kholo/band karo, photo download karo, AI band karo.
const GALLERY = /(gallery|galary|gallary|galleri|gallry|galery|gelery|गैलरी|गेलरी|गॅलरी|गैलेरी)/i;
const CLOSE = /(band|bnd|close|clos|hata|hatao|hata do|chhupa|बंद|क्लोज|हटा)/i;
const DOWNLOAD = /(download|downlod|donlod|daunlod|dawnlod|save|sev kar|डाउनलोड|डॉउनलोड|सेव)/i;
const AI_WORD = /(^|\s)(ai|a i|e i|एआई|ए आई|pixelgram|tum|tu|aap)(\s|$)/i;
const AI_CLOSE_ALONE = /^(ab\s+)?(tum\s+|aap\s+|ai\s+)?(jao|ja|chale jao|chala ja|chali jao|chalo jao|nikal jao|bye|bye bye|ok bye|alvida|tata|band ho jao|band ho ja|close ho jao|close ho ja|chup ho ke jao)[\s.!]*$/i;
const ALVIDA = /(अलविदा|बाय|चले जाओ|बंद हो जाओ|क्लोज हो जाओ)/;
const JUST_CLOSE = /^(ise\s+|isko\s+|ab\s+)?(band|close|बंद|क्लोज)\s*(karo|kar|kar do|kardo|kar dijiye|ho jao|करो|कर दो)?[\s.!]*$/i;

/**
 * { type: "gallery-close" | "gallery-open" | "download" | "ai-close" } ya null.
 * ctx.galleryOpen — gallery abhi khuli hai; ctx.hasImage — screen par AI ki photo hai.
 */
export function parseVoiceCommand(text, ctx = {}) {
  const t = String(text || "").trim().replace(/[?!.,।]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  const hasGallery = GALLERY.test(t);
  if (hasGallery && CLOSE.test(t)) return { type: "gallery-close" };
  // Gallery khuli ho to "band karo / close karo" = gallery band (AI nahi).
  if (ctx.galleryOpen && JUST_CLOSE.test(t)) return { type: "gallery-close" };
  if (DOWNLOAD.test(t) && (ctx.hasImage || /(photo|foto|image|pic|isko|ise|ye|फोटो)/i.test(t))) return { type: "download" };
  if (AI_CLOSE_ALONE.test(t) || ALVIDA.test(t) || (AI_WORD.test(t) && CLOSE.test(t) && !hasGallery)) return { type: "ai-close" };
  if (!ctx.galleryOpen && JUST_CLOSE.test(t)) return { type: "ai-close" };
  if (hasGallery) return { type: "gallery-open", instruction: t };
  return null;
}
