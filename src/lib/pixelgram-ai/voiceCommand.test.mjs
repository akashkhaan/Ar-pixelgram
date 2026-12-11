import test from "node:test";
import assert from "node:assert/strict";
import { parseVoiceCommand as p } from "./voiceCommand.js";
import { parsePhotoEditRequest } from "./photoEdit.js";
import { parseImageRequest } from "./imageRequest.js";

test("gallery sirf bolne par khulti hai", () => {
  assert.equal(p("gallery se photo edit karo")?.type, "gallery-open");
  assert.equal(p("ladki ka photo create karo"), null);
  assert.equal(p("mere ko ladki ki photo edit karke do"), null);
});
test("gallery band / close", () => {
  assert.equal(p("gallery band karo")?.type, "gallery-close");
  assert.equal(p("close karo", { galleryOpen: true })?.type, "gallery-close");
  assert.equal(p("band karo", { galleryOpen: true })?.type, "gallery-close");
});
test("download aur AI band", () => {
  assert.equal(p("isko download karo", { hasImage: true })?.type, "download");
  assert.equal(p("ab jao")?.type, "ai-close");
  assert.equal(p("ai band karo")?.type, "ai-close");
  assert.equal(p("Pixelgram ka malik kaun hai"), null);
});
test("photo create bina gallery ke nayi photo banata hai", () => {
  const e = parsePhotoEditRequest("mere ko ladki ka photo edit karke do");
  assert.equal(e.own, false);
  const c = parseImageRequest("ek ladka ka photo create karo");
  assert.equal(c.count, 1);
  assert.equal(parseImageRequest("ladki ka photo credit karo").count, 1);
});
