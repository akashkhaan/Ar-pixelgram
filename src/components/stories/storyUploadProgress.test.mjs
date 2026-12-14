import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextStoryUploadPercent } from './storyUploadProgress.ts';

test('fast story uploads display every percentage from 1 to 100', () => {
  const displayed = [1];
  while (displayed.at(-1) < 100) displayed.push(nextStoryUploadPercent(displayed.at(-1), 100, 'complete'));
  assert.deepEqual(displayed, Array.from({ length: 100 }, (_, i) => i + 1));
});
test('story never claims completion until publishing succeeds', () => {
  assert.equal(nextStoryUploadPercent(99, 100, 'uploading'), 99);
  assert.equal(nextStoryUploadPercent(99, 100, 'complete'), 100);
});
test('display does not run ahead of actual progress or decrease on retries', () => {
  assert.equal(nextStoryUploadPercent(45, 45, 'uploading'), 45);
  assert.equal(nextStoryUploadPercent(45, 30, 'uploading'), 45);
  assert.equal(nextStoryUploadPercent(1, 0, 'uploading'), 1);
});
test('failed story does not animate towards success', () => {
  assert.equal(nextStoryUploadPercent(44, 100, 'error'), 44);
});
