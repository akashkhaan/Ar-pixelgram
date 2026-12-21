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

test('new device gets the key later through a share (waiting message fix)', async () => {
  const { openMessageKey, wrapRawKeyForDevices, decryptContent: dec, payloadDeviceIds } = await import('./core.js');
  const alice = await device('a1'); const bob = await device('b1'); const bobNew = await device('b2'); const eve = await device('e1');
  const locked = await encryptForDevices('later secret', alice, [{ device_id: 'a1', public_key: alice.publicKey }, { device_id: 'b1', public_key: bob.publicKey }]);
  assert.deepEqual(payloadDeviceIds(locked).sort(), ['a1', 'b1']);
  assert.equal(await dec(locked, bobNew), null);
  const raw = await openMessageKey(locked, bob);
  const [share] = await wrapRawKeyForDevices(raw, bob, [{ device_id: 'b2', public_key: bobNew.publicKey }]);
  assert.equal(await dec(locked, bobNew, share), 'later secret');
  assert.equal(await dec(locked, eve, share), null);
});

test('media bytes are locked and only the fragment key opens them', async () => {
  const { encryptBytes, parseMediaFragment, decryptBytes } = await import('./core.js');
  const bytes = new TextEncoder().encode('fake jpeg bytes 12345');
  const { ciphertext, fragment } = await encryptBytes(bytes);
  assert.notDeepEqual(ciphertext, bytes);
  const parsed = parseMediaFragment(`https://media.example/chat/x.jpg#${fragment}`);
  assert.equal(parsed.base, 'https://media.example/chat/x.jpg');
  assert.equal(new TextDecoder().decode(await decryptBytes(ciphertext, parsed.key, parsed.iv)), 'fake jpeg bytes 12345');
  const other = await encryptBytes(bytes);
  const wrong = parseMediaFragment(`u#${other.fragment}`);
  await assert.rejects(decryptBytes(ciphertext, wrong.key, wrong.iv));
});
