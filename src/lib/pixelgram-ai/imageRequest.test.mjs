import test from "node:test";
import assert from "node:assert/strict";
import { parseImageRequest, imageUrls } from "./imageRequest.js";

test("10 photo request gives 10 images, age number not taken as count", () => {
  const r = parseImageRequest("mujhe 10 khubsurat ladki ka photo do jisko age 18 ho");
  assert.equal(r.count, 10);
  assert.match(r.subject, /khubsurat ladki/);
  assert.equal(imageUrls(r, 1).length, 10);
});
test("count is capped at 10", () => {
  assert.equal(parseImageRequest("50 car ki photo dikhao").count, 10);
});
test("normal questions are not photo requests", () => {
  assert.equal(parseImageRequest("Pixelgram ka malik kaun hai?"), null);
  assert.equal(parseImageRequest("profile photo kaise badle"), null);
});
