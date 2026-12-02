import assert from 'node:assert/strict';
import test from 'node:test';
import { waitForQuestion } from './questionListener.js';

const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
function engine(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const rounds = [];
  const listen = async (_lang, heard, done) => {
    const round = { heard, done, stopped: false };
    rounds.push(round);
    return { stop() { round.stopped = true; done(); } };
  };
  return { rounds, listen };
}

test('5 seconds of silence restarts listening without a manual tap', async t => {
  const { rounds, listen } = engine(t);
  const answers = [];
  const listener = waitForQuestion(listen, 'hi-IN', () => {}, q => answers.push(q));
  await flush();
  t.mock.timers.tick(5000);
  rounds[0].done();
  t.mock.timers.tick(300);
  await flush();
  assert.equal(rounds.length, 2);
  assert.equal(rounds[1].stopped, false);
  assert.deepEqual(answers, []);
  listener.stop();
});

test('six silent rounds (30 seconds) still accept the next user question exactly once', async t => {
  const { rounds, listen } = engine(t);
  const answers = [];
  const listener = waitForQuestion(listen, 'hi-IN', () => {}, q => answers.push(q));
  await flush();
  for (let i = 0; i < 6; i++) {
    t.mock.timers.tick(5000);
    rounds[i].done();
    t.mock.timers.tick(300);
    await flush();
  }
  assert.equal(rounds.length, 7);
  rounds[6].heard('Profile picture kaise badlein?', true);
  rounds[6].done();
  rounds[6].done();
  assert.deepEqual(answers, ['Profile picture kaise badlein?']);
  assert.equal(rounds[6].stopped, true);
  t.mock.timers.tick(10000);
  assert.equal(rounds.length, 7);
  listener.stop();
});

test('mic is released before answering and ignores the AI voice after release', async t => {
  const { rounds, listen } = engine(t);
  let answers = 0;
  waitForQuestion(listen, 'hi-IN', () => {}, () => {
    assert.equal(rounds[0].stopped, true);
    answers++;
    rounds[0].heard('AI apni awaaz', true);
    rounds[0].done();
  });
  await flush();
  rounds[0].heard('Owner kaun hai?', true);
  rounds[0].done();
  assert.equal(answers, 1);
});

test('closing while a restart is pending never reopens the mic', async t => {
  const { rounds, listen } = engine(t);
  const listener = waitForQuestion(listen, 'hi-IN', () => {}, () => assert.fail('closed'));
  await flush();
  rounds[0].done();
  listener.stop();
  t.mock.timers.tick(30000);
  await flush();
  assert.equal(rounds.length, 1);
});

test('a delayed start is stopped if the assistant closes before it resolves', async () => {
  let resolveStart;
  let stopped = 0;
  const listener = waitForQuestion(() => new Promise(resolve => { resolveStart = resolve; }), 'hi-IN', () => {}, () => assert.fail('closed'));
  listener.stop();
  resolveStart({ stop() { stopped++; } });
  await flush();
  assert.equal(stopped, 1);
});

test('an ignored stop phrase keeps waiting without answering', async t => {
  const { rounds, listen } = engine(t);
  const listener = waitForQuestion(listen, 'hi-IN', () => {}, () => assert.fail('stop is not a question'), text => text === 'ruko');
  await flush();
  rounds[0].heard('ruko', true);
  rounds[0].done();
  t.mock.timers.tick(300);
  await flush();
  assert.equal(rounds.length, 2);
  listener.stop();
});