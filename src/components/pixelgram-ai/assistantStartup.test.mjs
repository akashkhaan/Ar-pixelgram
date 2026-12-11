import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const componentPath = fileURLToPath(new URL('./PixelgramAssistant.tsx', import.meta.url));
const source = readFileSync(componentPath, 'utf8');

test('band hone par koi floating AI button nahi dikhta', () => {
  assert.doesNotMatch(source, /Open Pixelgram AI/);
  assert.match(source, /if \(!rendered\) return null;/);
});

test('app khula ho to "AI" sunne ke liye wake listener chalta hai', () => {
  assert.match(source, /\blistenForWake\s*\(/);
});


test('initial and follow-up recognition stay quiet, AI replies restore sound', () => {
  const initial = source.slice(source.indexOf('const askFresh ='), source.indexOf('useEffect(() => () =>'));
  assert.match(initial, /await quietSound\(\);[\s\S]*?if \(!openRef\.current\)[\s\S]*?waitForQuestion/);
  const again = source.slice(source.indexOf('const listenAgain ='), source.indexOf('const respond ='));
  assert.match(again, /await quietSound\(\);[\s\S]*?waitForQuestion/);
  const response = source.slice(source.indexOf('const respond ='), source.indexOf('const askFresh ='));
  assert.match(response, /await restoreSound\(\);[\s\S]*?await speak\([\s\S]*?await listenAgain\(\);/);
});

test('close and unmount restore normal device sound', () => {
  const close = source.slice(source.indexOf('const close ='), source.indexOf('// AI khula ho'));
  assert.match(close, /qRef\.current\?\.stop\(\);[\s\S]*?void restoreSound\(\);/);
  const cleanup = source.slice(source.indexOf('useEffect(() => () =>'), source.indexOf('/** Wake phrase'));
  assert.match(cleanup, /void restoreSound\(\);/);
});
