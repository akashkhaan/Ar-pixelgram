// Launch animation (index.html) ko smooth chalne do: bada app bundle tab load karo
// jab animation poori ho jaye, warna phone par animation atak-atak ke chalti hai.
const w = window as any;
let started = false;
function startApp() {
  if (started) return;
  started = true;
  import('./boot');
}

if (w.__pgLaunchAnimDone || !document.getElementById('pg-launch')) {
  startApp();
} else {
  window.addEventListener('pg-launch-anim-done', startApp, { once: true });
  // Safety: animation kisi wajah se na chale to bhi app khule
  setTimeout(startApp, 6000);
}
