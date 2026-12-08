// Screen cache: har screen ka pichhla data turant dikhane ke liye.
// Screen khulte hi yahan se purana data dikhta hai aur naya data peeche se
// aakar use badal deta hai — isliye "Loading..." sirf pehli baar dikhta hai.
// Memory me poora data rehta hai; phone ki storage me sirf wahi jo `persisted`
// me diya jaye (chat ka padha hua text storage me kabhi nahi jata).
const PREFIX = 'pixelgram_screen_';
const memory = new Map();

function storage() {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readScreenCache(key) {
  if (!key) return null;
  if (memory.has(key)) return memory.get(key);
  try {
    const raw = storage()?.getItem(PREFIX + key);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (value == null) return null;
    memory.set(key, value);
    return value;
  } catch {
    return null;
  }
}

export function writeScreenCache(key, value, persisted = value) {
  if (!key) return;
  memory.set(key, value);
  if (persisted === undefined || persisted === null) return;
  try {
    storage()?.setItem(PREFIX + key, JSON.stringify(persisted));
  } catch {
    // Storage bhar gayi ho to memory wala cache hi kaafi hai.
  }
}

export function clearScreenCache() {
  memory.clear();
  try {
    const store = storage();
    if (!store) return;
    const keys = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (k && k.startsWith(PREFIX)) keys.push(k);
    }
    for (const k of keys) store.removeItem(k);
  } catch {
    /* ignore */
  }
}
