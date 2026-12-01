import assert from "node:assert/strict";
import test from "node:test";
import { isVoskWake } from "./wake.js";

// Andaaze (conf) aapki asli recordings par offline Hindi engine se nikle hue hain.
test('"AI" bolne par khulta hai (offline engine "एआई" likhta hai)', () => {
  assert.equal(isVoskWake([{ word: "एआई", conf: 0.96 }]), true);
  assert.equal(isVoskWake([{ word: "एआई", conf: 0.56 }]), true);
  assert.equal(isVoskWake("हे एआई"), true);
  assert.equal(isVoskWake("ए आई"), true);
  assert.equal(isVoskWake("हेलो पिक्सल ग्राम"), true);
  assert.equal(isVoskWake("a i"), true);
});

test("baaki baaton par nahi khulta", () => {
  for (const t of ["आई", "आए", "ए", "है", "हाय", "[unk]", "ए [unk] आई", "i", "a", ""]) {
    assert.equal(isVoskWake(t), false, t);
  }
  // kamzor andaaza → nahi khulta
  assert.equal(isVoskWake([{ word: "एआई", conf: 0.3 }]), false);
  assert.equal(isVoskWake([{ word: "ए", conf: 0.4 }, { word: "आई", conf: 0.9 }]), false);
});
