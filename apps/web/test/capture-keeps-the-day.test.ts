// The day a person picks is the day that is kept: the words saved with a promise are read back by the very reader
// the server uses, for every day of two years, saved on several different days.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dueDate } from "../../../packages/shared/src/due.ts";
import { captureDueLine, captureRecordText, checkCapture } from "../src/capture-model.ts";
import type { CaptureDraft } from "../src/capture-model.ts";

const two = (n: number): string => String(n).padStart(2, "0");
const keyOf = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const promise = (due: string, text = "Send the quote"): CaptureDraft => ({ text, kind: "promise", projectId: null, projectName: "", due });

test("every day of two years comes back as it was picked, whichever day it is saved on", () => {
  const saves = [
    new Date(2026, 11, 28, 9), new Date(2026, 11, 31, 23, 59), new Date(2027, 0, 1, 0, 1), new Date(2027, 1, 28, 12),
    new Date(2027, 2, 28, 1, 30), new Date(2027, 9, 31, 1, 30), new Date(2028, 1, 29, 18), new Date(2028, 3, 30, 12),
  ];
  for (const saved of saves) for (let i = 0; i < 731; i += 1) {
    const picked = keyOf(new Date(2027, 0, 1 + i, 12));
    const text = captureRecordText(promise(picked), saved);
    // The computer that keeps it may already be on the next day, or still on the last one.
    for (const hours of [-24, -12, 0, 12, 24]) {
      const there = new Date(saved.getTime() + hours * 3_600_000);
      assert.equal(dueDate(text, there), picked, `"${text}" on ${keyOf(saved)}, read on ${keyOf(there)}`);
    }
  }
});

test("a day that has passed is kept as that day", () => {
  const now = new Date(2026, 11, 28, 9);
  assert.equal(captureRecordText(promise("2026-12-27"), now), "Send the quote, by 27th December 2026");
  assert.equal(captureRecordText(promise("2027-12-31"), new Date(2026, 11, 25, 9)), "Send the quote, by 31st December 2027");
});

test("the short words stay where they can be read in one way only", () => {
  const now = new Date(2026, 11, 28, 9);
  assert.equal(captureRecordText(promise("2026-12-31"), now), "Send the quote, by the 31st");
  assert.equal(captureRecordText(promise("2027-01-05"), now), "Send the quote, by 5th January");
  // Today is yesterday on a computer that is a little ahead.
  assert.equal(captureRecordText(promise("2026-12-28"), now), "Send the quote, by 28th December 2026");
});

test("a day that stands in the note itself does not take the place of the day that was picked", () => {
  const now = new Date(2026, 11, 28, 9);
  for (const [text, words] of [
    ["Ring Ann about Monday's visit on Friday", "Ring Ann about Monday's visit on Friday. Due 5th February 2027"],
    ["Ring Ann tomorrow.", "Ring Ann tomorrow. Due 5th February 2027"],
    ["Read what was due by the 5th of Decmber", "Read what was due by the 5th of Decmber. Due 5th February 2027"],
    ["Pay what was due 5th March 2027", "Pay what was due 5th March 2027. Due 5th February 2027"],
  ] as const) {
    assert.equal(captureRecordText(promise("2027-02-05", text), now), words);
    assert.equal(dueDate(words, now), "2027-02-05");
  }
});

test("years that no short form can carry are kept too", () => {
  for (const picked of ["0027-12-05", "1999-12-31", "2400-02-29", "9999-12-31"]) {
    const checked = checkCapture(promise(picked), new Date(2026, 11, 28, 9));
    assert.ok(checked.ok);
    assert.equal(dueDate(checked.body.text, new Date(2026, 11, 28, 9)), picked);
  }
});

test("the line under the field names the year of a day that is far away", () => {
  const now = new Date(2026, 11, 28, 9);
  assert.equal(captureDueLine("2026-12-31", now), "Due the 31st");
  assert.equal(captureDueLine("2027-01-05", now), "Due 5th January");
  assert.equal(captureDueLine("2027-12-31", now), "Due 31st December 2027");
  assert.equal(captureDueLine("2025-12-31", now), "Due 31st December 2025");
});
