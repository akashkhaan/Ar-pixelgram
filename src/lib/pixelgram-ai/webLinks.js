// Pixelgram AI — website/URL wale sawaal pehchaanna aur jawab ke links nikalna.
const WEB = /(website|web site|webside|wabsite|url|link|links|site|domain|वेबसाइट|लिंक|साइट)/i;

export function isWebRequest(text) {
  return WEB.test(String(text || ""));
}

/** Unique http(s)/www links in a reply, max 5. */
export function extractLinks(text) {
  const found = String(text || "").match(/\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi) || [];
  const out = [];
  for (const raw of found) {
    const u = raw.replace(/[.,;:!?]+$/, "");
    const href = /^https?:\/\//i.test(u) ? u : `https://${u}`;
    if (!out.includes(href)) out.push(href);
  }
  return out.slice(0, 5);
}

export function googleLink(q) {
  return `https://www.google.com/search?q=${encodeURIComponent(String(q || "").trim())}`;
}
