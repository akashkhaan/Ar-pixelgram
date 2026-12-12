import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getStoryTapDirection, getStoryViewerLocation, readStoryViewerLocation, getStoryCloseTarget } from './storyNavigation.ts';

test('right-side taps advance through three stories', () => {
  let index = 0;
  for (let tap = 0; tap < 2; tap++) {
    index += getStoryTapDirection(300, 0, 360) === 'next' ? 1 : -1;
  }
  assert.equal(index, 2);
});

test('left-side tap returns from the second story to the first', () => {
  const index = 1 + (getStoryTapDirection(40, 0, 360) === 'previous' ? -1 : 1);
  assert.equal(index, 0);
});

test('tap regions use viewer position, not the whole window', () => {
  assert.equal(getStoryTapDirection(420, 400, 360), 'previous');
  assert.equal(getStoryTapDirection(720, 400, 360), 'next');
});


test('opening a story creates a distinct location above the stories feed', () => {
  const feed = { pathname: '/stories', search: '', hash: '' };
  assert.equal(getStoryViewerLocation(feed, 'my-account', 0), '/stories?u=my-account&story=0');
  assert.equal(getStoryCloseTarget(feed, 2), -1);
});

test('returning from a profile restores the exact story and account', () => {
  const viewer = getStoryViewerLocation({ pathname: '/stories', search: '?u=my-account' }, 'my-account', 2);
  assert.deepEqual(readStoryViewerLocation(new URL(viewer, 'https://example.com').search), {
    userId: 'my-account', index: 2,
  });
  assert.equal(getStoryCloseTarget({ pathname: '/stories', search: '?u=my-account&story=2' }, 3), -1);
});

test('direct story links close into the feed instead of a guessed profile', () => {
  assert.equal(getStoryCloseTarget({ pathname: '/stories', search: '?u=my-account&story=2&filter=friends', hash: '#feed' }, 0), '/stories?filter=friends#feed');
});

test('invalid story positions start at the first story', () => {
  for (const position of ['-1', 'NaN', '1.5', 'Infinity']) {
    assert.equal(readStoryViewerLocation(`?u=my-account&story=${position}`).index, 0);
  }
  assert.deepEqual(readStoryViewerLocation(''), { userId: null, index: 0 });
});
