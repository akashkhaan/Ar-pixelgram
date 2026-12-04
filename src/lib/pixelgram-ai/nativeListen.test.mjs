import assert from 'node:assert/strict';
import test from 'node:test';
import { listenNativeOnce, PAUSE_MS, FINAL_WAIT_MS, SILENCE_MS, MIC_CHECK_MS } from './nativeListen.js';

const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
function fakeEngine() {
  const on = {};
  const SR = {
    stops: 0,
    async addListener(ev, fn) { on[ev] = fn; return { remove() { if (on[ev] === fn) delete on[ev]; } }; },
    async start() {},
    async stop() { SR.stops++; },
  };
  const emit = (ev, d) => on[ev]?.(d);
  return { SR, emit };
}

test('phone that sends no partial words: the final answer after "stopped" is still used', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { SR, emit } = fakeEngine();
  const heard = []; let done = 0;
  await listenNativeOnce(SR, 'hi-IN', (x, f) => heard.push([x, f]), () => done++);
  await flush();
  emit('listeningState', { status: 'started' });
  emit('listeningState', { status: 'stopped' });
  t.mock.timers.tick(FINAL_WAIT_MS - 1); // final aakhri waqt se pehle aata hai
  assert.equal(done, 0);
  emit('partialResults', { matches: ['क्या हाल है'] });
  assert.deepEqual(heard, [['क्या हाल है', true]]);
  assert.equal(done, 1);
});

test('final answer ends listening right away, no extra waiting', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { SR, emit } = fakeEngine();
  const heard = []; let done = 0;
  await listenNativeOnce(SR, 'hi-IN', (x) => heard.push(x), () => done++);
  await flush();
  emit('partialResults', { matches: ['kya'] });
  emit('partialResults', { matches: ['kya haal hai'] });
  emit('listeningState', { status: 'stopped' });
  emit('partialResults', { matches: ['kya haal hai'] });
  assert.equal(done, 1);
  assert.equal(heard.at(-1), 'kya haal hai');
});

test('chuppi ke baad turant jawab, chahe phone stopped na bheje', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { SR, emit } = fakeEngine();
  const heard = []; let done = 0;
  await listenNativeOnce(SR, 'hi-IN', (x) => heard.push(x), () => done++);
  await flush();
  emit('partialResults', { matches: ['hello'] });
  t.mock.timers.tick(PAUSE_MS - 1);
  assert.equal(done, 0);
  t.mock.timers.tick(1);
  assert.equal(done, 1);
  assert.deepEqual(heard, ['hello']);
});

test('no speech at all ends the round so the next round can start', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { SR } = fakeEngine();
  let done = 0;
  await listenNativeOnce(SR, 'hi-IN', () => {}, () => done++);
  await flush();
  t.mock.timers.tick(SILENCE_MS);
  assert.equal(done, 1);
});

test('silently stopped mic is detected in 500ms and heard words answer immediately', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { SR, emit } = fakeEngine();
  SR.listening = true;
  SR.isListening = async () => ({ listening: SR.listening });
  const heard = []; let done = 0;
  await listenNativeOnce(SR, 'hi-IN', (x) => heard.push(x), () => done++);
  await flush();
  emit('partialResults', { matches: ['haal chaal kaisa hai'] });
  SR.listening = false; // koi stopped event nahi aata — asli Android bug
  t.mock.timers.tick(MIC_CHECK_MS - 1);
  await flush();
  assert.equal(done, 0);
  t.mock.timers.tick(1);
  await flush();
  assert.equal(done, 1);
  assert.deepEqual(heard, ['haal chaal kaisa hai']);
});
