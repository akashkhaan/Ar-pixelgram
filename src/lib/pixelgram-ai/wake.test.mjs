import assert from "node:assert/strict";
import test from "node:test";
import { isVoskWake } from "./wake.js";

test('"AI" bolne par khulta hai (offline engine "a i" likhta hai)', () => {
  assert.equal(isVoskWake("a i"), true);
  assert.equal(isVoskWake("hey a i"), true);
  assert.equal(isVoskWake([{ word: "a", conf: 0.8 }, { word: "i", conf: 0.74 }]), true);
  assert.equal(isVoskWake("hello pixel gram"), true);
});

test("baaki baaton par nahi khulta", () => {
  assert.equal(isVoskWake("i"), false);
  assert.equal(isVoskWake("[unk]"), false);
  assert.equal(isVoskWake("a [unk] i"), false);
  assert.equal(isVoskWake("eye"), false);
  assert.equal(isVoskWake(""), false);
  // kamzor andaaza → nahi khulta
  assert.equal(isVoskWake([{ word: "a", conf: 0.3 }, { word: "i", conf: 0.9 }]), false);
});
