import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  MARKS_FAILED_PROBLEM,
  MARKS_NOT_FOUND_PROBLEM,
  MARKS_OFFLINE_WHY,
  MARKS_SETTING_NAME,
  MARKS_UNSET_LINE,
  finishReviewMark,
  initialReviewMarks,
  sendReviewMark,
  startReviewMark,
} from "../src/change-open-model.ts";
import { REVIEW_NOTE_LIMIT } from "../src/change-review-model.ts";
import type { FetchLike } from "../src/factory-api.ts";

const AT = "2031-03-04T05:06:07.000Z";
const LATER = "2031-03-04T05:07:00.000Z";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

test("the marks start from what the server kept, or no mark for an older answer", () => {
  const kept = initialReviewMarks({ mark: "looks-right", note: "fine", markedAt: AT });
  assert.deepEqual([kept.mark, kept.note, kept.markedAt], ["looks-right", "fine", AT]);
  assert.deepEqual([kept.kept.mark, kept.kept.note, kept.kept.markedAt], ["looks-right", "fine", AT]);
  assert.equal(kept.saving, false);
  assert.equal(kept.problem, null);
  assert.equal(kept.unset, false);

  const none = initialReviewMarks({});
  assert.deepEqual([none.mark, none.note, none.markedAt], [null, "", null]);
  assert.equal(initialReviewMarks({ mark: "approved" as never }).mark, null);
  assert.equal(MARKS_UNSET_LINE, "Marks are not kept here yet.");
  assert.equal(MARKS_SETTING_NAME, "AGNTI_FACTORY_INBOX");
});

test("choosing a mark or leaving a note shows it while saving, trimmed and limited", () => {
  const start = initialReviewMarks({ mark: null, note: "", markedAt: null });
  const sending = startReviewMark(start, "set-aside", `  ${"x".repeat(REVIEW_NOTE_LIMIT + 20)}  `);
  assert.equal(sending.saving, true);
  assert.equal(sending.mark, "set-aside");
  assert.equal(sending.note.length, REVIEW_NOTE_LIMIT);
  assert.equal(sending.problem, null);
  assert.deepEqual([sending.kept.mark, sending.kept.note], [null, ""]);

  const again = startReviewMark(sending, "needs-a-reader", "changed");
  assert.equal(again, sending);
});

test("a kept answer becomes the new kept mark and stops saving", () => {
  const start = initialReviewMarks({ mark: null, note: "", markedAt: null });
  const sending = startReviewMark(start, "looks-right", "  ready  ");
  const done = finishReviewMark(sending, { kind: "kept", task: "roof-survey", mark: "looks-right", note: "ready", markedAt: LATER });
  assert.deepEqual([done.mark, done.note, done.markedAt], ["looks-right", "ready", LATER]);
  assert.deepEqual([done.kept.mark, done.kept.note, done.kept.markedAt], ["looks-right", "ready", LATER]);
  assert.equal(done.saving, false);
  assert.equal(done.problem, null);
  assert.equal(done.unset, false);

  const cleared = finishReviewMark(done, { kind: "kept", task: "roof-survey", mark: null, note: "", markedAt: null });
  assert.deepEqual([cleared.mark, cleared.note, cleared.markedAt], [null, "", null]);
  assert.deepEqual([cleared.kept.mark, cleared.kept.note, cleared.kept.markedAt], [null, "", null]);
});

test("a failure goes back to what was kept and says why", () => {
  const saved = initialReviewMarks({ mark: "looks-right", note: "before", markedAt: AT });
  const sending = startReviewMark(saved, "needs-a-reader", "after");
  const failed = finishReviewMark(sending, { kind: "failed", reason: "The mark could not be kept." });
  assert.deepEqual([failed.mark, failed.note, failed.markedAt], ["looks-right", "before", AT]);
  assert.equal(failed.saving, false);
  assert.equal(failed.problem, "The mark could not be kept.");
  assert.equal(failed.unset, false);

  const blank = finishReviewMark(sending, { kind: "failed", reason: "   " });
  assert.equal(blank.problem, MARKS_FAILED_PROBLEM);

  const gone = finishReviewMark(sending, { kind: "not-found" });
  assert.deepEqual([gone.mark, gone.note], ["looks-right", "before"]);
  assert.equal(gone.problem, MARKS_NOT_FOUND_PROBLEM);

  const offline = finishReviewMark(sending, { kind: "offline" });
  assert.deepEqual([offline.mark, offline.note], ["looks-right", "before"]);
  assert.equal(offline.problem, MARKS_OFFLINE_WHY);
});

test("not set up disables marks for good and goes back to what was kept", () => {
  const saved = initialReviewMarks({ mark: null, note: "", markedAt: null });
  const sending = startReviewMark(saved, "looks-right", "new");
  const unset = finishReviewMark(sending, { kind: "not-set-up" });
  assert.deepEqual([unset.mark, unset.note, unset.markedAt], [null, "", null]);
  assert.equal(unset.saving, false);
  assert.equal(unset.problem, null);
  assert.equal(unset.unset, true);
  assert.equal(startReviewMark(unset, "looks-right", "again"), unset);
});

test("sendReviewMark sends the normalized mark and note with one call", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ task: "roof-survey", mark: "set-aside", note: "later", markedAt: AT }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  const result = await sendReviewMark("roof-survey", "set-aside", "  later  ", fetchFn);
  assert.equal(result.kind, "kept");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, "/api/factory/changes/roof-survey/mark");
  assert.equal(calls[0]?.init.method, "PUT");
  assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), { mark: "set-aside", note: "later" });
});

test("the sheet uses the model for its marks, offline reason and not-set-up line", () => {
  const sheet = source("change-open.tsx");
  assert.match(sheet, /from "\.\/change-open-model\.ts"/);
  assert.match(sheet, /initialReviewMarks\(/);
  assert.match(sheet, /startReviewMark\(/);
  assert.match(sheet, /finishReviewMark\(/);
  assert.match(sheet, /putFactoryMark\(/);
  assert.match(sheet, /marksDisabled=\{!online \|\| activeMarks\.unset\}/);
  assert.match(sheet, /marksUnset=\{activeMarks\.unset\}/);
  assert.match(sheet, /marksWhy=\{!online \? CHANGE_OFFLINE_WHY : null\}/);
  assert.match(sheet, /onMark=\{markChange\}/);

  const review = source("change-review.tsx");
  assert.match(review, /MARKS_UNSET_LINE|Marks are not kept here yet\./);
  assert.match(review, /AGNTI_FACTORY_INBOX/);
});
