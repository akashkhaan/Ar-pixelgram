import assert from 'node:assert/strict';
import test from 'node:test';
import { listenNativeOnce } from './nativeListen.js';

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
  t.mock.timers.tick(1200); // final 1.2 sec baad aata hai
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

test('one second of silence after words answers even if the phone never says stopped', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { SR, emit } = fakeEngine();
  const heard = []; let done = 0;
  await listenNativeOnce(SR, 'hi-IN', (x) => heard.push(x), () => done++);
  await flush();
  emit('partialResults', { matches: ['hello'] });
  t.mock.timers.tick(999);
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
  t.mock.timers.tick(9000);
  assert.equal(done, 1);
});
