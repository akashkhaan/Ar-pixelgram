import { test } from "node:test";
import assert from "node:assert/strict";
import { answerDateTime, festivalOnlinePrompt } from "./dateTime.js";

const NOW = new Date(2026, 11, 8, 14, 35, 9);

test("real local time includes hours, minutes and seconds", () => {
  assert.equal(answerDateTime("abhi ka time kitna ho raha hai", NOW, "hinglish"), "Abhi 02:35:09 PM baj rahe hain.");
  assert.equal(answerDateTime("what time is it", new Date(2026, 0, 2, 0, 4, 5), "en"), "The time is 12:04:05 AM.");
});

test("date, day, month and year come from the phone clock", () => {
  assert.equal(answerDateTime("aaj ka date time batao", NOW, "hinglish"), "Aaj Tuesday, 8 December 2026 hai aur abhi 02:35:09 PM baj rahe hain.");
  assert.equal(answerDateTime("aaj din konsa hai", NOW, "hinglish"), "Aaj Tuesday hai.");
  assert.equal(answerDateTime("konsa month hai", NOW, "hinglish"), "Abhi December 2026 chal raha hai.");
  assert.equal(answerDateTime("konsa year hai", NOW, "hinglish"), "Abhi saal 2026 chal raha hai.");
});

test("festival without a year selects the next real occurrence", () => {
  assert.equal(answerDateTime("Diwali kab hai", NOW, "hinglish"), "Diwali 2027 mein Friday, 29 October 2027 ko hai.");
  assert.equal(answerDateTime("Holi kab hai", NOW, "hinglish"), "Holi 2027 mein Monday, 22 March 2027 ko hai.");
  assert.equal(answerDateTime("Christmas kab hai", NOW, "hinglish"), "Christmas 2026 mein Friday, 25 December 2026 ko hai.");
});

test("explicit past and future festival years use their actual dates", () => {
  assert.equal(answerDateTime("Diwali 2026 mein kab tha", NOW, "hinglish"), "Diwali 2026 mein Sunday, 8 November 2026 ko tha.");
  assert.equal(answerDateTime("Rakhi 2030 kab hai", NOW, "hinglish"), "Raksha Bandhan 2030 mein Tuesday, 13 August 2030 ko hai.");
  assert.match(answerDateTime("Eid ul Fitr 2027 kab hai", NOW, "hinglish"), /Wednesday, 10 March 2027/);
  assert.match(answerDateTime("Eid ul Fitr 2027 kab hai", NOW, "hinglish"), /chand dikhne/);
});

test("unlisted festival dates go online with today's date, normal questions do not", () => {
  const prompt = festivalOnlinePrompt("Teej 2032 kab hai", NOW);
  assert.match(prompt, /Tuesday, 8 December 2026/);
  assert.match(prompt, /2032/);
  assert.match(festivalOnlinePrompt("Diwali 2035 kab hai", NOW), /Tuesday, 8 December 2026/);
  assert.match(festivalOnlinePrompt("Mahashivratri 2030 kab hai", NOW), /2030/);
  assert.equal(festivalOnlinePrompt("reel kaise banaye", NOW), null);
  assert.equal(festivalOnlinePrompt("Diwali kab hai", NOW), null);
});

test("photo and ordinary app questions are not treated as clock questions", () => {
  assert.equal(answerDateTime("meri reel kitne second ki honi chahiye", NOW, "hinglish"), null);
  assert.equal(answerDateTime("photo banao", NOW, "hinglish"), null);
});
