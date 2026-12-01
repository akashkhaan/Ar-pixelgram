import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const componentPath = fileURLToPath(new URL('./PixelgramAssistant.tsx', import.meta.url));
const source = readFileSync(componentPath, 'utf8');

test('opening the app never starts a repeating background microphone listener', () => {
  assert.doesNotMatch(source, /\blistenLoop\s*\(/);
  assert.doesNotMatch(source, /\bstartLoop\s*\(/);
});
