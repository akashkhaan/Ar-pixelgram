import { test } from 'node:test';
import assert from 'node:assert/strict';
import { versionForBuild, versionForRun, decidePublish, buildHistory, buildManifest, notesFromMessages } from './publish-update.mjs';

test('version is 100 + build number, same as build.gradle', () => {
  assert.deepEqual(versionForBuild(395), { versionCode: 495, versionName: '1.4.395' });
  assert.deepEqual(versionForRun(290), { versionCode: 390, versionName: '1.4.290' });
});

test('a failed build that passes on rerun still publishes when nothing newer is live', () => {
  assert.equal(decidePublish({ versionCode: 494 }, 495).publish, true);
  assert.equal(decidePublish(null, 495).publish, true);
});

test('an old rerun never overwrites a newer live version', () => {
  assert.equal(decidePublish({ versionCode: 496 }, 495).publish, false);
});

test('the same version is not published twice', () => {
  assert.equal(decidePublish({ versionCode: 495 }, 495).publish, false);
});

test('history keeps newest first and drops a duplicate of the same version', () => {
  const prev = [{ versionCode: 494 }, { versionCode: 493 }];
  assert.deepEqual(buildHistory(prev, { versionCode: 495 }).map((e) => e.versionCode), [495, 494, 493]);
  assert.deepEqual(buildHistory([{ versionCode: 495 }, { versionCode: 494 }], { versionCode: 495 }).map((e) => e.versionCode), [495, 494]);
});

test('manifest points the app at the versioned APK in the public updates repo', () => {
  const m = buildManifest({ versionCode: 495, versionName: '1.4.395', commit: 'abc', date: 'd', notes: ['X'], apkSize: 1, sha256: 'h', previous: null });
  assert.equal(m.apkUrl, 'https://raw.githubusercontent.com/akashkhaan/pixelgram-updates/main/apk/ar-pixelgram-495.apk');
});

test('what-is-new list skips merges, release bumps, and duplicates', () => {
  assert.deepEqual(
    notesFromMessages([
      'feat(reels): share to status',
      'chore(release): published 1.4.394, next 1.4.395 [skip apk]',
      'Merge pull request #3 from x',
      'fix: share to status',
      'Changes',
    ]),
    ['Share to status'],
  );
});
