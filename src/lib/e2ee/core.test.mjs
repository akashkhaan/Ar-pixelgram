// Run: node --test src/lib/e2ee/core.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decryptContent, encryptForDevices, generateDeviceKeyPair, isEncrypted } from './core.js';

const device = async (id) => ({ deviceId: id, ...(await generateDeviceKeyPair()) });

test('only listed devices can read; server text is locked', async () => {
  const alice = await device('a1'); const bob = await device('b1'); const eve = await device('e1');
  const text = 'Hello Bob 👋 secret';
  const locked = await encryptForDevices(text, alice, [
    { device_id: 'b1', public_key: bob.publicKey }, { device_id: 'a1', public_key: alice.publicKey },
  ]);
  assert.ok(isEncrypted(locked));
  assert.ok(!locked.includes('secret'));
  assert.equal(await decryptContent(locked, bob), text);
  assert.equal(await decryptContent(locked, alice), text);
  assert.equal(await decryptContent(locked, eve), null);
});

test('tampered message is rejected', async () => {
  const alice = await device('a1'); const bob = await device('b1');
  const locked = await encryptForDevices('hi', alice, [{ device_id: 'b1', public_key: bob.publicKey }]);
  const json = JSON.parse(atob(locked.slice(locked.indexOf(':v1:') + 4)));
  json.ct = btoa('xxxxxxxxxxxxxxxxxxxx');
  const bad = locked.slice(0, locked.indexOf(':v1:') + 4) + btoa(JSON.stringify(json));
  assert.equal(await decryptContent(bad, bob), null);
});

test('plain old messages pass through unchanged', async () => {
  const bob = await device('b1');
  assert.equal(await decryptContent('📞 Audio call', bob), '📞 Audio call');
});
