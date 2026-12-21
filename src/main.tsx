// Launch animation (index.html) ko smooth chalne do: bada app bundle tab load karo
// jab animation poori ho jaye, warna phone par animation atak-atak ke chalti hai.
const w = window as any;
let started = false;
function startApp() {
  if (started) return;
  started = true;
  import('./boot');
}

// Animation alag thread (Worker) par chal rahi ho to app ko abhi se load karo — animation
// khatam hote hi app turant dikhe, beech me heng/atkna nahi.
if (w.__pgLaunchAnimDone || w.__pgLaunchAnimOffThread || !document.getElementById('pg-launch')) {
  startApp();
} else {
  window.addEventListener('pg-launch-anim-done', startApp, { once: true });
  window.addEventListener('pg-launch-offthread', startApp, { once: true });
  // Safety: animation kisi wajah se na chale to bhi app khule
  setTimeout(startApp, 6000);
}
