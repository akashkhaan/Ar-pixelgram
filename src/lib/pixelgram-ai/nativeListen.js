/**
 * Ek sawaal sunna — phone ka Google speech engine (@capacitor-community/speech-recognition).
 * partialResults: true par plugin aakhri (final) jawab bhi "partialResults" event se bhejta hai,
 * aur woh "listeningState: stopped" ke BAAD aata hai (kai phone par 0.5–2 sec baad, aur kai phone
 * par beech ke partial aate hi nahi). Isliye "stopped" par turant band nahi karte: final ka
 * intezaar karte hain aur final aate hi turant khatam — tabhi jawab fast bhi aur kabhi chhoota bhi nahi.
 */
export const PAUSE_MS = 700;       // bolte-bolte 0.7 sec chup → jawab (fast)
export const FINAL_WAIT_MS = 1200; // "stopped" ke baad final ka zyada se zyada intezaar
export const SILENCE_MS = 9000;    // kuch bola hi nahi
export const MIC_CHECK_MS = 500;   // mic chupke se band ho gaya to aadhe second me recover

export async function listenNativeOnce(SR, lang, onHeard, onDone) {
  let done = false;
  let ended = false; // engine ne bolna khatam maana
  let last = '';
  let timer;
  let watchdog;
  const handles = [];
  const finish = () => {
    if (done) return;
    done = true;
    if (timer) clearTimeout(timer);
    if (watchdog) clearInterval(watchdog);
    handles.forEach((h) => { Promise.resolve(h?.remove?.()).catch(() => {}); });
    Promise.resolve().then(() => SR.stop()).catch(() => {});
    onDone();
  };
  const wait = (ms) => { if (done) return; if (timer) clearTimeout(timer); timer = setTimeout(finish, ms); };

  handles.push(await SR.addListener('partialResults', (d) => {
    if (done) return;
    const t = (d?.matches?.[0] || '').trim();
    if (!t) return;
    last = t;
    if (ended) { onHeard(t, true); finish(); return; } // final aa gaya → turant jawab
    onHeard(t, false);
    wait(PAUSE_MS);
  }));
  handles.push(await SR.addListener('listeningState', (d) => {
    if (done || d?.status !== 'stopped') return;
    ended = true;
    wait(FINAL_WAIT_MS);
  }));
  if (done) return { stop: finish };
  wait(SILENCE_MS);
  Promise.resolve()
    .then(() => SR.start({ language: lang, maxResults: 1, partialResults: true, popup: false }))
    .then((r) => {
      const t = (r?.matches?.[0] || '').trim();
      if (t && !done) { last = t; onHeard(t, true); finish(); return; }
      if (done || typeof SR.isListening !== 'function') return;
      // Kai Android phones par start() resolve ho jaata hai par recognizer mic
      // pakadta hi nahi, ya bina event ke band ho jaata hai. Har 500ms status
      // dekho; band mila to round khatam karo. Jo words mil chuke hain unka
      // jawab turant jayega, warna questionListener agla round shuru karega.
      watchdog = setInterval(async () => {
        if (done || ended) return; // stopped ke baad final words ka intezaar
        try {
          const state = await SR.isListening();
          if (!done && state?.listening === false) finish();
        } catch { /* status na mile to existing silence timer kaam karega */ }
      }, MIC_CHECK_MS);
    })
    .catch(() => {
      // "No match" / busy: jo suna tha (agar kuch) usi par jawab, warna agla round
      finish();
    });
  return { stop: finish, get heard() { return last; } };
}
