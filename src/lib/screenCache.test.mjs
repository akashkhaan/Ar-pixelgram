import test from 'node:test';
import assert from 'node:assert/strict';

function fakeStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: i => [...map.keys()][i] ?? null,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
    _map: map,
  };
}
async function fresh() {
  globalThis.localStorage = fakeStorage();
  return import(`./screenCache.js?t=${Math.random()}`);
}

test('saved screen data is available at once, also after the app restarts', async () => {
  const a = await fresh();
  assert.equal(a.readScreenCache('people:u1'), null);
  a.writeScreenCache('people:u1', { profiles: [{ id: 'p1' }] });
  assert.deepEqual(a.readScreenCache('people:u1'), { profiles: [{ id: 'p1' }] });
  const store = globalThis.localStorage;
  const b = await import(`./screenCache.js?t=${Math.random()}`);
  globalThis.localStorage = store;
  assert.deepEqual(b.readScreenCache('people:u1'), { profiles: [{ id: 'p1' }] });
});

test('chat text stays in memory only; storage gets just the redacted copy', async () => {
  const a = await fresh();
  a.writeScreenCache('chats:u1', [{ id: 'c1', text: 'secret' }], [{ id: 'c1', text: null }]);
  assert.equal(a.readScreenCache('chats:u1')[0].text, 'secret');
  assert.ok(![...globalThis.localStorage._map.values()].some(v => v.includes('secret')));
});

test('one account never sees another account\'s cache, and logout wipes it', async () => {
  const a = await fresh();
  a.writeScreenCache('chats:u1', ['mine']);
  globalThis.localStorage.setItem('other_key', 'keep');
  assert.equal(a.readScreenCache('chats:u2'), null);
  a.clearScreenCache();
  assert.equal(a.readScreenCache('chats:u1'), null);
  assert.equal(globalThis.localStorage.getItem('other_key'), 'keep');
});

test('a full or broken storage never breaks the screen', async () => {
  const a = await fresh();
  globalThis.localStorage.setItem = () => { throw new Error('quota'); };
  a.writeScreenCache('videos', [1, 2]);
  assert.deepEqual(a.readScreenCache('videos'), [1, 2]);
});
