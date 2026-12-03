import test from "node:test";
import assert from "node:assert/strict";
import { isWebRequest, extractLinks, googleLink } from "./webLinks.js";

test("website/url questions are detected", () => {
  assert.equal(isWebRequest("Flipkart ka website url do"), true);
  assert.equal(isWebRequest("reel kaise banaye"), false);
});
test("links are pulled from the reply", () => {
  assert.deepEqual(extractLinks("Visit https://www.flipkart.com. or www.amazon.in"), ["https://www.flipkart.com", "https://www.amazon.in"]);
});
test("google fallback link", () => {
  assert.equal(googleLink("taj mahal"), "https://www.google.com/search?q=taj%20mahal");
});
