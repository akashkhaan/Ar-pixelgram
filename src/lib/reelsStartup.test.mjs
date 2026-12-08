import test from 'node:test';
import assert from 'node:assert/strict';
import { publishReelsFirst, reelPreload } from './reelsStartup.js';
test('playable rows publish before an unresolved likes request', async () => {
  const rows = [{ id: 'reel-1', video_url: 'video.mp4' }];
  let finish;
  let visible;
  const result = publishReelsFirst(rows, value => { visible = value; }, () => new Promise(resolve => { finish = resolve; }));
  assert.equal(visible, rows);
  finish([{ ...rows[0], is_liked: true }]);
  assert.equal((await result)[0].is_liked, true);
});
test('active and next reel preload video bytes, distant reels only metadata', () => {
  assert.equal(reelPreload(true, false), 'auto');
  assert.equal(reelPreload(false, true), 'auto');
  assert.equal(reelPreload(false, false), 'metadata');
});
