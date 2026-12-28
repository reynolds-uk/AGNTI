// The review screen's marks and note: three choices in a named group, one
// growing note field, a saved state, a calm problem line, and no network here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { REVIEW_MARKS } from "../src/change-review-model.ts";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

const component = source("change-review.tsx");

test("ChangeReview takes the mark, note, saving, problem and onMark props", () => {
  assert.match(component, /\bmark\s*=\s*null/);
  assert.match(component, /\bnote\s*=\s*""/);
  assert.match(component, /\bsaving\s*=\s*false/);
  assert.match(component, /\bproblem\s*=\s*null/);
  assert.match(component, /\bmarksDisabled\s*=\s*false/);
  assert.match(component, /\bmarksUnset\s*=\s*false/);
  assert.match(component, /\bmarksWhy\s*=\s*null/);
  assert.match(component, /\bonMark\b/);
  assert.match(component, /import[\s\S]*?from "\.\/change-review-model\.ts"/);
});

test("the marks are one radiogroup named Your mark, drawn from the model", () => {
  assert.match(component, /role="radiogroup"/);
  assert.match(component, /aria-label="Your mark"/);
  assert.match(component, /REVIEW_MARKS\.map/);
  assert.match(component, /role="radio"/);
  assert.match(component, /aria-checked=\{on\}/);
  assert.equal(REVIEW_MARKS.map((mark) => mark.label).join(", "), "Looks right, Set aside, Needs a reader");
});

test("choosing a mark sends at once and choosing it again clears it", () => {
  assert.match(component, /toggleReviewMark\(mark, chosen\)/);
  assert.match(component, /onMark\(toggleReviewMark\(mark, chosen\), text\)/);
});

test("the note field has the placeholder, grows from one to three rows, is limited to 500 and counts from 400", () => {
  assert.match(component, /<textarea\b/);
  assert.match(component, /placeholder="Add a note \(optional\)"/);
  assert.match(component, /rows=\{reviewNoteRows\(draft\)\}/);
  assert.match(component, /maxLength=\{REVIEW_NOTE_LIMIT\}/);
  assert.match(component, /draft\.length >= REVIEW_NOTE_COUNT_FROM/);
  assert.match(component, /reviewNoteCount\(draft\)/);
  assert.match(component, /onBlur=\{leaveNote\}/);
});

test("leaving the note sends it only when it changed", () => {
  assert.match(component, /if \(text === sentNote\.current\) return;/);
  assert.match(component, /onMark\(mark, text\)/);
});

test("saving disables the marks and says Saving, and a problem has one line with Try again", () => {
  assert.match(component, /const marksOff = saving \|\| marksDisabled;/);
  assert.match(component, /disabled=\{marksOff\}/);
  assert.match(component, />Saving</);
  assert.match(component, /problem/);
  assert.match(component, /role="alert"/);
  assert.match(component, />Try again</);
  assert.match(component, /onClick=\{retry\}/);
});

test("offline and unset marks are disabled with a quiet reason and the inbox setting in mono", () => {
  assert.match(component, /marksUnset && \(/);
  assert.match(component, /Marks are not kept here yet\./);
  assert.match(component, /<code className="font-mono">AGNTI_FACTORY_INBOX<\/code>/);
  assert.match(component, /marksDisabled && !saving && marksWhy/);
  assert.match(component, /\{marksWhy\}/);
  assert.match(component, /title=\{marksDisabled && !saving && marksWhy \? marksWhy : undefined\}/);
});

test("the footer is pinned at the foot with the safe-area class and has nothing else", () => {
  assert.match(component, /<footer\b[\s\S]*?sheet-foot[\s\S]*?sticky[\s\S]*?bottom-0/);
  assert.doesNotMatch(component, /fetch\(/);
  assert.doesNotMatch(component, /localStorage/);
});

test("the model holds the words, the limits and the send shape without React", () => {
  const model = source("change-review-model.ts");
  for (const text of [
    "Looks right",
    "Set aside",
    "Needs a reader",
    "Ready to be applied when you say so.",
    "Not to be applied. It stays where it is.",
    "Someone should read the code before this is applied.",
  ]) {
    assert.ok(model.includes(text), text);
  }
  assert.match(model, /export const REVIEW_NOTE_LIMIT = 500;/);
  assert.match(model, /export const REVIEW_NOTE_COUNT_FROM = 400;/);
  assert.doesNotMatch(model, /from "react"/);
});
