import test from 'node:test';
import assert from 'node:assert/strict';
import { signalAfterPaint } from './nativeStartup.js';
test('native splash stays until route paint, then releases without a fixed delay', () => {
 const frames = []; let calls = 0;
 signalAfterPaint(() => calls++, cb => frames.push(cb), () => {});
 assert.equal(calls, 0);
 frames[0](); assert.equal(calls, 0);
 frames[1](); assert.equal(calls, 1);
});
test('route change cancels a pending splash release', () => {
 const frames = []; const cancelled = []; let calls = 0;
 const cleanup = signalAfterPaint(() => calls++, cb => frames.push(cb), id => cancelled.push(id));
 frames[0](); cleanup(); frames[1]();
 assert.equal(calls, 0); assert.deepEqual(cancelled, [1, 2]);
});
