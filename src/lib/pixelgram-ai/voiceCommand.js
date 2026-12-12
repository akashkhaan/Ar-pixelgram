// Pixelgram AI — awaaz ke seedhe hukm: gallery kholo/band karo, photo download karo, AI band karo.
const GALLERY = /(gallery|galary|gallary|galleri|gallry|galery|gelery|गैलरी|गेलरी|गॅलरी|गैलेरी)/i;
const CLOSE = /(band|bnd|close|clos|hata|hatao|hata do|chhupa|बंद|क्लोज|हटा)/i;
const DOWNLOAD = /(download|downlod|donlod|daunlod|dawnlod|save|sev kar|डाउनलोड|डॉउनलोड|सेव)/i;
const AI_WORD = /(^|\s)(ai|a i|e i|एआई|ए आई|pixelgram|tum|tu|aap)(\s|$)/i;
const AI_CLOSE_ALONE = /^(ab\s+)?(tum\s+|aap\s+|ai\s+)?(jao|ja|chale jao|chala ja|chali jao|chalo jao|nikal jao|bye|bye bye|ok bye|alvida|tata|band ho jao|band ho ja|close ho jao|close ho ja|chup ho ke jao)[\s.!]*$/i;
const ALVIDA = /(अलविदा|बाय|चले जाओ|बंद हो जाओ|क्लोज हो जाओ)/;
// "ab ja yaha se", "chala ja", "close ho", "band ho", "nikal", "gayab ho" — AI ko jaane ka hukm.
const LEAVE = new RegExp([
  "(^|\\s)(ab\\s+)?(ja|jao|jaa|jaao)\\s+(yaha|yahan|yeha|yehan|idhar|yaha\\s+se|yahan\\s+se)",
  "(yaha|yahan|yeha|yehan|idhar)\\s+se\\s+(ja|jao|jaa|chala|chale|chali|nikal|hat|bhag)",
  "(chala|chale|chali|chalo)\\s+(ja|jao|jaa|jaye|jaiye)",
  "(^|\\s)(nikal|nikl|bhag|bhaag|hat)\\s*(ja|jao|lo|yaha|yahan|$)",
  "(^|\\s)(ab\\s+)(ja|jao|jaa|jaao)(\\s|$)",
  "(close|clos|band|bnd|gayab|gaayab|gayb|off|of)\\s+(ho|hoja|ho\\s+ja|ho\\s+jao|ho\\s+jaa|hojao|hoja|ho\\s+jaye|ho\\s+jaiye)(\\s|$)",
  "(^|\\s)(bye|byee|bai|tata|alvida|exit|good\\s*bye)(\\s|$)",
  "(जा|जाओ)\\s+(यहाँ|यहां|इधर)",
  "(यहाँ|यहां|इधर)\\s+से\\s+(जा|जाओ|चल|निकल|हट|भाग)",
  "(चला|चले|चली)\\s+(जा|जाओ)",
  "(निकल|भाग|हट)\\s*(जा|जाओ)",
  "अब\\s+(जा|जाओ)(\\s|$)",
  "(क्लोज|बंद|गायब|ऑफ)\\s+(हो|हो\\s+जा|हो\\s+जाओ)",
  "(बाय|अलविदा|टाटा)",
].join("|"), "i");
const QUESTION = /(kyu|kyun|kyon|kaise|kese|kaisa|kab|kitna|kya\s+hai|kya\s+hota|क्यों|कैसे|कब|कितना)/i;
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
  const words = t.split(" ").length;
  const leave = !hasGallery && !QUESTION.test(t) && words <= 9 && LEAVE.test(t);
  if (leave) {
    // Gallery khuli ho aur sirf "close ho / band ho" bola — pehle gallery band.
    if (ctx.galleryOpen && /^(ab\s+)?(ise\s+|isko\s+)?(close|band|बंद|क्लोज)\s+(ho|हो)/i.test(t) && !/(ja|jao|जा)/i.test(t)) return { type: "gallery-close" };
    return { type: "ai-close" };
  }
  if (AI_CLOSE_ALONE.test(t) || ALVIDA.test(t) || (AI_WORD.test(t) && CLOSE.test(t) && !hasGallery)) return { type: "ai-close" };
  if (!ctx.galleryOpen && JUST_CLOSE.test(t)) return { type: "ai-close" };
  if (hasGallery) return { type: "gallery-open", instruction: t };
  return null;
}
