import { test } from "node:test";
import assert from "node:assert/strict";
import * as M from "../src/recordings-model.ts";

const ID = "a".repeat(22);
const raw = (more: object = {}) => ({ id: ID, title: "Board call", project: { id: 3, name: "Alpha" }, confidential: false, at: "2026-12-29T09:00:00.000Z", seconds: 2_520, state: "ready", problem: null, language: "en", heard: 2_520, by: "Company AI", wroteAt: "2026-12-29T09:50:00.000Z",
  paragraphs: [{ at: 1, text: "Shall we begin?" }, { at: 65.4, text: "The Drains are DRAINS." }], outcomes: [{ part: "about", text: "Drains.", on: [1], item: null }, { part: "decided", text: "New ones.", on: [1], item: null }, { part: "promised", text: "Tom rings.", on: [0, 1], item: 9 }], sound: { until: null }, writer: { name: "Company AI", outside: true }, off: null, ...more });

test("addresses", () => {
  assert.equal(M.readRecordingLink("/recordings"), null); assert.equal(M.readRecordingLink("/recordings/"), null); assert.equal(M.readRecordingLink(`/recordings/${ID}`), ID);
  assert.equal(M.readRecordingLink("/recordings/x"), undefined); assert.equal(M.readRecordingLink(`/recordings/${ID}/more`), undefined); assert.equal(M.readRecordingLink("/work"), undefined);
});

test("what AGNTI says is read carefully", () => {
  const r = M.parseRecording(raw())!;
  assert.equal(r.outcomes.length, 3); assert.equal(r.outcomes[2]!.item, 9); assert.equal(r.paragraphs[1]!.at, 65.4);
  assert.equal(M.parseRecording(raw({ id: "x" })), null); assert.equal(M.parseRecording(raw({ state: "odd" })), null); assert.equal(M.parseRecording(raw({ paragraphs: null })), null); assert.equal(M.parseRecording(null), null);
  // Only a plain no is one: it is never shown as open when that is not sure.
  assert.equal(M.parseRecording(raw({ confidential: undefined }))!.confidential, true);
  // Each outcome is kept by its place, so none may move up.
  assert.deepEqual(M.parseRecording(raw({ outcomes: [{ part: "odd", text: "x" }, ...raw().outcomes] }))!.outcomes, []);
  assert.equal(M.parseRecordings({ recordings: [raw(), 7], speech: { languages: [{ id: "en", name: "English", ready: true, size: 0 }] } })!.recordings.length, 1);
  assert.equal(M.parseRecordings({ recordings: [] }), null); assert.equal(M.parseSpeech({ languages: [], page: "javascript:x" })!.page, null);
});

test("what is marked to be kept, and what that is called", () => {
  const { outcomes } = M.parseRecording(raw())!;
  assert.deepEqual(M.firstPicks(outcomes), []); assert.deepEqual(M.firstPicks(outcomes.map((o) => ({ ...o, item: null }))), [1, 2]); assert.deepEqual(M.partOf(outcomes, "promised").map((o) => o.n), [2]);
  assert.equal(M.keepLabel(1, null), "Keep it"); assert.equal(M.keepLabel(4, "Alpha"), "Keep these 4 in Alpha"); assert.equal(M.keptWords(1, null), "Kept in your notes"); assert.equal(M.keptWords(2, "Alpha"), "2 kept in Alpha");
});

test("words are found in it, and marked where they stand", () => {
  const { paragraphs } = M.parseRecording(raw())!;
  assert.equal(M.foundIn(paragraphs, "").length, 2); assert.deepEqual(M.foundIn(paragraphs, " drains").map((p) => p.n), [1]);
  assert.deepEqual(M.markedParts("The Drains are DRAINS.", "drains"), [{ text: "The ", found: false }, { text: "Drains", found: true }, { text: " are ", found: false }, { text: "DRAINS", found: true }, { text: ".", found: false }]);
  assert.deepEqual(M.markedParts("İstanbul", "stan"), [{ text: "İstanbul", found: false }]);
});

test("the whole as text, and the lines about it", () => {
  const r = M.parseRecording(raw())!, all = M.asText(r);
  assert.match(all, /^Board call\n/); assert.match(all, /Decided\n- New ones\./); assert.match(all, /What was said\n0:01 {2}Shall we begin\?\n\n1:05 {2}The Drains/);
  assert.match(M.rowLine(r), /42 minutes, in Alpha$/); assert.match(M.rowLine({ ...r, state: "hearing" }), /Writing down/); assert.equal(M.rowLine({ ...r, problem: "Broken." }), "Broken.");
  assert.match(M.nowLine({ ...r, state: "hearing", heard: 600 })!, /10 minutes of 42 minutes/); assert.equal(M.nowLine(r), null);
  assert.equal(M.pageTitle("Recording, the 29th of December at 08:35"), "Recording"); assert.equal(M.pageTitle("Board call"), "Board call");
  assert.match(M.askWords({ title: 'The "big" one' }), /after "The 'big' one"\?$/);
});

test("who is told what was said is said before it begins", () => {
  assert.match(M.writerLine({ name: "Company AI", outside: true }, null, false), /Company AI is given the words, never the sound/); assert.match(M.writerLine({ name: "Local AI", outside: false }, null, false), /Nothing leaves/);
  assert.match(M.writerLine({ name: "Company AI", outside: true }, null, true), /No AI is told/); assert.match(M.writerLine(null, "Choose one.", false), /words alone\. Choose one\./);
  const speech = M.parseSpeech({ languages: [{ id: "en", name: "English" }, { id: "de", name: "German" }] })!;
  assert.equal(M.firstLanguage(speech, null, "de-AT"), "de"); assert.equal(M.firstLanguage(speech, "en", "de-AT"), "en"); assert.equal(M.firstLanguage(speech, "xx", "ja"), "en");
});
