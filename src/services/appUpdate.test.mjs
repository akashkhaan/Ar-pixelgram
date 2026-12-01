import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, Module } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const ts = require('typescript');
function compile(relative, mocks) {
  const file = fileURLToPath(new URL(relative, import.meta.url));
  const result = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } });
  const m = new Module(file); m.filename = file;
  m.require = (name) => (name in mocks ? mocks[name] : require(name)); m._compile(result.outputText, file); return m.exports;
}
const { parseManifest, isNewer, whatsNewSince, versionForBuild, versionForRun, parseLegacyRun } = compile('./appUpdate.ts', {
  '@capacitor/core': { Capacitor: { getPlatform: () => 'android', isPluginAvailable: () => true }, registerPlugin: () => ({}) },
});
const apk = (c) => `https://raw.githubusercontent.com/akashkhaan/pixelgram-updates/main/apk/ar-pixelgram-${c}.apk`;
const manifest = (code, history = []) => ({ versionCode: code, versionName: `1.4.${code - 100}`, apkUrl: apk(code), notes: ['Latest'], history });

test('version is 100 + build number (same as build.gradle)', () => {
  assert.deepEqual(versionForBuild(395), { versionCode: 495, versionName: '1.4.395' });
  assert.deepEqual(versionForRun(284), { versionCode: 384, versionName: '1.4.284' });
});

test('update is offered only when the published version is newer than the installed app', () => {
  assert.equal(isNewer(parseManifest(manifest(495)), 494), true);
  assert.equal(isNewer(parseManifest(manifest(495)), 495), false);
  assert.equal(isNewer(parseManifest(manifest(495)), 496), false);
});

test('APK from anywhere other than the public updates repo is rejected', () => {
  assert.equal(parseManifest({ ...manifest(495), apkUrl: 'https://evil.example/app.apk' }), null);
  assert.equal(parseManifest({ versionCode: 'x', apkUrl: apk(1) }), null);
});

test('a user who skipped several updates sees notes for every missed version', () => {
  const m = parseManifest(manifest(497, [
    { versionCode: 497, versionName: '1.4.397', notes: ['C'] },
    { versionCode: 496, versionName: '1.4.396', notes: ['B'] },
    { versionCode: 495, versionName: '1.4.395', notes: ['A'] },
  ]));
  assert.deepEqual(whatsNewSince(m, 495).map((r) => r.notes[0]), ['C', 'B']);
});

test('backup check (old way) still offers an update and downloads from the old release', () => {
  const m = parseLegacyRun({ workflow_runs: [{ run_number: 290, conclusion: 'success', head_sha: 'a', head_commit: { message: 'fix: x' } }] });
  assert.equal(m.versionCode, 390);
  assert.equal(m.apkUrl, '');
  assert.equal(parseLegacyRun({ workflow_runs: [{ run_number: 291, conclusion: 'failure' }] }), null);
});
