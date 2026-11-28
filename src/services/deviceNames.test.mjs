import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, Module } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = readFileSync(new URL('./deviceNames.ts', import.meta.url), 'utf8')
  .replace('import.meta.env.VITE_MUSIC_API_URL', "'https://devices.example'");
const compiled = new Module(import.meta.url);
compiled._compile(ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, 'deviceNames.cjs');
const { displayDevice, getDeviceModel, resolvePhoneNames } = compiled.exports;
const ua = 'Mozilla/5.0 (Linux; Android 14; CPH2681 Build/UKQ1) AppleWebKit/537.36 Mobile Chrome/130.0';
const hiddenUa = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Mobile Chrome/130.0';
function storage() {
  const entries = new Map();
  return { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
}
test('Admin Visitors and Access Token both resolve CPH2681 to OPPO A3x 5G and retain the model', () => {
  const names = { CPH2681: 'OPPO A3x 5G' };
  for (const savedName of ['CPH2681', 'Chrome on Android']) {
    const d = displayDevice(ua, savedName, names);
    assert.equal(d.title, 'OPPO A3x 5G');
    assert.equal(d.model, 'CPH2681');
    assert.equal(d.kind, 'phone');
  }
});
test('hidden Android user-agent uses the saved vivo model instead of inventing a model', () => {
  assert.equal(displayDevice(hiddenUa, 'V2250', { V2250: 'vivo V29' }).title, 'vivo V29');
  assert.equal(displayDevice(hiddenUa, 'Chrome on Android').model, '');
  assert.equal(displayDevice(hiddenUa, 'K').model, '');
  assert.equal(displayDevice(null, 'V2250', { V2250: 'vivo V29' }).title, 'vivo V29');
});
test('desktop and iPhone device names are preserved without guessing hardware', () => {
  assert.equal(displayDevice('Mozilla/5.0 (Windows NT 10.0)', 'Edge on Windows').title, 'Windows PC');
  assert.equal(displayDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', 'iPhone').title, 'iPhone');
});
test('live resolver handles more than 50 models and keeps cached names available', async () => {
  globalThis.localStorage = storage();
  const calls = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    const models = new URL(url).searchParams.get('models').split(',');
    calls.push(models);
    return { ok: true, json: async () => ({ names: Object.fromEntries(models.map(m => [m, `Phone ${m}`])) }) };
  };
  try {
    const models = Array.from({ length: 123 }, (_, i) => `MODEL${i}`);
    const names = await resolvePhoneNames(models);
    assert.deepEqual(calls.map(c => c.length), [50, 50, 23]);
    assert.equal(Object.keys(names).length, 123);
    assert.equal(names.MODEL122, 'Phone MODEL122');
    assert.equal((await resolvePhoneNames(['MODEL122'])).MODEL122, 'Phone MODEL122');
    assert.equal(calls.length, 3);
  } finally { globalThis.fetch = oldFetch; }
});
test('sleeping or unavailable name server leaves an honest brand/model fallback', async () => {
  globalThis.localStorage = storage();
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline'); };
  try {
    assert.deepEqual(await resolvePhoneNames(['CPH2681', 'V2250']), { CPH2681: 'OPPO CPH2681', V2250: 'vivo V2250' });
  } finally { globalThis.fetch = oldFetch; }
});
test('registration reads the real model from high entropy hints when Chrome hides it', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    userAgent: hiddenUa,
    userAgentData: { getHighEntropyValues: async () => ({ model: 'CPH2681' }) },
  } });
  try { assert.equal(await getDeviceModel(), 'CPH2681'); }
  finally {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else delete globalThis.navigator;
  }
});