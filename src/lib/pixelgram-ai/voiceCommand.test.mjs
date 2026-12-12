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
test("AI ko jaane ke saare tareeke", () => {
  for (const s of ["ab ja yaha se", "ab ja yeha se", "chala ja", "chale jao", "close ho", "close ho ja", "band ho", "band ho jao", "ab jao yahan se", "nikal ja", "gayab ho jao", "ok bye", "अब जा यहाँ से", "चला जा", "बंद हो जाओ", "क्लोज हो", "यहां से जाओ", "Ab ja yaha se.", "tum chale jao", "AI close ho jao"]) {
    assert.equal(p(s)?.type, "ai-close", s);
  }
});
test("aam sawaal close nahi karte", () => {
  for (const s of ["app band kyun ho jata hai", "dukaan kab band hoti hai", "gallery kholo", "mujhe ek photo bana do", "chalo gaana sunao", "hatke koi idea do"]) {
    assert.notEqual(p(s)?.type, "ai-close", s);
  }
  assert.equal(p("gallery band karo")?.type, "gallery-close");
  assert.equal(p("close ho", { galleryOpen: true })?.type, "gallery-close");
  assert.equal(p("chala ja", { galleryOpen: true })?.type, "ai-close");
});
