import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const componentPath = fileURLToPath(new URL('./PixelgramAssistant.tsx', import.meta.url));
const source = readFileSync(componentPath, 'utf8');

test('band hone par koi floating AI button nahi dikhta', () => {
  assert.doesNotMatch(source, /Open Pixelgram AI/);
  assert.match(source, /if \(!open\) return null;/);
});

test('app khula ho to "AI" sunne ke liye wake listener chalta hai', () => {
  assert.match(source, /\blistenLoop\s*\(/);
  assert.match(source, /parseAiWake\s*\(/);
});
