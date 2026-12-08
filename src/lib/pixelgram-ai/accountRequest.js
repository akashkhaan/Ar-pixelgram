// "mera account dikhao" ko normal profile help aur photo generation se alag pehchano.
function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[?!.,;:'"()[\]{}|/\\]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isOwnAccountRequest(text) {
  const q = normalize(text);
  if (!q) return false;
  const own = /\b(mera|meri|mere|mujhe|muje|my|mine|hamara|hamari|apna|apni|maine|mene)\b|मेरा|मेरी|मेरे|अपना|अपनी|मैंने/.test(q);
  const account = /\b(account|profile|username|follower|followers|following|follow|post|posts|reel|reels|video|videos)\b|अकाउंट|प्रोफाइल|फॉलोअर|पोस्ट|रील|वीडियो/.test(q);
  if (!own || !account) return false;

  const showOrCount = /\b(dikhao|dikha|show|detail|details|kaunsa|konsa|kya hai|kitna|kitne|kitni|count|sankhya|batao|bata)\b|दिखाओ|कितने|कितनी|कौनसा|बताओ/.test(q);
  const directAccount = /\b(mera|meri|mere|my|apna|apni)\s+(account|profile)\b/.test(q) && !/\b(banao|create|delete|private|badal|change|kaise|how)\b/.test(q);
  return showOrCount || directAccount;
}

export function accountReply(account, lang = "hinglish") {
  const name = account.fullName || account.username;
  if (lang === "en") {
    return `This is your account: ${name}, @${account.username}. You have ${account.followers} followers, ${account.following} following, ${account.posts} posts, ${account.reels} reels and ${account.videos} videos.`;
  }
  if (lang === "hi") {
    return `यह आपका account है: ${name}, @${account.username}। ${account.followers} followers, ${account.following} following, ${account.posts} posts, ${account.reels} reels और ${account.videos} videos हैं।`;
  }
  return `Ye raha aapka account: ${name}, @${account.username}. ${account.followers} followers, ${account.following} following, ${account.posts} posts, ${account.reels} reels aur ${account.videos} videos hain.`;
}
