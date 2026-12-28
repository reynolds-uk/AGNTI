// The start on Today and System's set-up checklist never read as one list, and the start is drawn one way everywhere.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIRST_DAY_DONE_LINE, FIRST_DAY_LINE, firstDayRows } from "../src/first-day-model.ts";
import { systemSectionHref } from "../src/system-hub-model.ts";

const source = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");

// Fault: "1 of 3 done" on Today and "2 of 6 done" on System read as one list disagreeing with itself.
test("the start counts nothing, so its count can never disagree with System's", () => {
  const start = source("first-day.tsx") + source("start-rows.tsx");
  assert.doesNotMatch(start, /\bof \$?\{?\d|progress/i);
  assert.doesNotMatch(`${FIRST_DAY_LINE} ${FIRST_DAY_DONE_LINE}`, /\d|set[ -]?up|checklist/i);
  assert.match(FIRST_DAY_DONE_LINE, /^The first steps are done\./);
});

test("System is named only where it is needed: a question with no chat model opens its set-up page", () => {
  assert.equal(systemSectionHref("setup"), "/system?show=setup");
  assert.match(source("first-day.tsx"), /go === "system"\) openAddress\(systemSectionHref\("setup"\)\)/);
  assert.equal(firstDayRows({}, { canAsk: true, canUsePasskey: true }).some((row) => /System/.test(row.line ?? "")), false);
});

test("Today, an empty Chat and an empty Projects draw the same rows, and the sample loads from any of them", () => {
  for (const name of ["first-day.tsx", "screens/Chat.tsx", "screens/Projects.tsx"]) {
    assert.match(source(name), /<StartRows /, name);
  }
  const rows = source("start-rows.tsx");
  assert.match(rows, /if \(go === "sample"\) void sample\.open\(\); else onGo\(go\);/);
  assert.match(rows, /waiting=\{row\.key === "sample" && sample\.loading\}/);
  assert.match(rows, /aria-busy=\{waiting \|\| undefined\}/);
  assert.match(rows, /role="alert"[^>]*>\{sample\.error\}/);
});

test("a finished step says so to a screen reader as well as with its tick", () => {
  assert.match(source("start-rows.tsx"), /row\.done && <span className="sr-only">, done<\/span>/);
});

test("Hide is on the welcome, the steps and the done line, and is remembered on this device", () => {
  const start = source("first-day.tsx");
  assert.match(start, /writeFirstDayHidden\(\);\s*setKept\(FIRST_DAY_HIDDEN\);/);
  assert.equal((start.match(/\{hide\}/g) ?? []).length, 2);
});

test("no step is drawn before the server has said once what is done", () => {
  assert.match(source("first-day.tsx"), /start\.state === "hidden" \|\| !start\.ready\) return null;/);
});
