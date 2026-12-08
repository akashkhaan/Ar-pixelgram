import { test } from "node:test";
import assert from "node:assert/strict";
import { accountReply, isOwnAccountRequest } from "./accountRequest.js";

test("own account and count questions open the real account card", () => {
  for (const q of [
    "mera account konsa hai",
    "mujhe mera account dikhao",
    "my profile show karo",
    "mere kitne followers hai",
    "maine kitne logo ko follow kar rakha hai",
    "meri posts reels videos kitni hai",
    "मेरी प्रोफाइल दिखाओ",
  ]) assert.equal(isOwnAccountRequest(q), true, q);
});

test("help, photo generation and other people's profiles are not account-card requests", () => {
  for (const q of [
    "account kaise banaye",
    "profile photo banao",
    "reel kaise upload kare",
    "account private kaise kare",
    "uska account dikhao",
    "follow kaise kare",
  ]) assert.equal(isOwnAccountRequest(q), false, q);
});

test("spoken account reply uses every real count", () => {
  const text = accountReply({ fullName: "Aakash Khan", username: "akash", followers: 12, following: 8, posts: 4, reels: 3, videos: 2 });
  assert.match(text, /Aakash Khan/);
  assert.match(text, /@akash/);
  for (const value of [12, 8, 4, 3, 2]) assert.match(text, new RegExp(`\\b${value}\\b`));
});
