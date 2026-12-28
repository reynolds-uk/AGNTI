// T66-60: Today's first steps and System's set-up checklist read as two lists, and the sample step says it is a command.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  FIRST_DAY_DONE_LINE,
  FIRST_DAY_LINE,
  FIRST_DAY_SETUP_LABEL,
  FIRST_DAY_SETUP_LINE,
  SAMPLE_PROJECT_COMMAND,
  SAMPLE_PROJECT_LINE,
  firstDayProgress,
  firstDayRows,
} from "../src/first-day-model.ts";
import { SYSTEM_SECTION_TITLES, systemSectionHref } from "../src/system-hub-model.ts";

const NONE = { hasNotes: false, hasPacks: false, hasQuestions: false, hasPasskey: false };

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

function between(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start + from.length);
  assert.ok(start >= 0 && end > start, `${from} is there`);
  return text.slice(start, end);
}

// Fault: "1 of 3 done" on Today and "2 of 6 done" on System read as one list disagreeing with itself.
test("the group says it is a list of its own and its count names what it counts", () => {
  assert.match(FIRST_DAY_LINE, /first things to try/);
  assert.match(FIRST_DAY_LINE, /list of their own/);
  assert.equal(firstDayProgress({ ...NONE, hasNotes: true }), "1 of 3 first steps done");

  const today = source("screens/Today.tsx");
  const rows = between(today, 'firstDayState === "rows" && (', 'firstDayState === "done" && (');
  assert.match(rows, /\{FIRST_DAY_LINE\}/);
  assert.match(rows, /\{firstDayProgress\(firstDayFacts\)\}/);
});

// Fault: Today said "You are set up." while System still listed set-up steps.
test("the done line speaks for the first steps and claims nothing about the machine", () => {
  assert.doesNotMatch(FIRST_DAY_DONE_LINE, /set[ -]?up/i);
  assert.match(FIRST_DAY_DONE_LINE, /^The first steps are done\./);
  for (const line of [FIRST_DAY_LINE, FIRST_DAY_DONE_LINE, FIRST_DAY_SETUP_LINE, FIRST_DAY_SETUP_LABEL, SAMPLE_PROJECT_LINE]) {
    assert.doesNotMatch(line, /!/);
  }
});

test("one ordinary button opens System's set-up checklist, part done and all done", () => {
  assert.equal(systemSectionHref("setup"), "/system?show=setup");
  assert.ok(FIRST_DAY_SETUP_LABEL.toLowerCase().includes(SYSTEM_SECTION_TITLES.setup.toLowerCase()));
  assert.match(FIRST_DAY_SETUP_LINE, /machine/);
  assert.match(FIRST_DAY_SETUP_LINE, /System/);

  const today = source("screens/Today.tsx");
  const link = between(today, "function SetUpChecklistLink()", "\n}\n");
  assert.match(link, /<Button look="secondary" onClick=\{\(\) => openPath\(systemSectionHref\("setup"\)\)\}>\{FIRST_DAY_SETUP_LABEL\}<\/Button>/);
  assert.match(link, /\{FIRST_DAY_SETUP_LINE\}/);
  assert.equal((today.match(/<SetUpChecklistLink \/>/g) ?? []).length, 2);
  assert.match(between(today, 'firstDayState === "rows" && (', 'firstDayState === "done" && ('), /<SetUpChecklistLink \/>/);
  assert.match(between(today, 'firstDayState === "done" && (', "<CaptureSheet"), /<SetUpChecklistLink \/>/);
});

// Fault: the sample step looked like the rows around it, and nothing said that a tap loads nothing.
test("the sample step says it is a command on the Record machine and that its row opens the instructions", () => {
  const row = firstDayRows(NONE).find((entry) => entry.key === "sample-pack");
  assert.equal(row?.title, "Load the sample project");
  assert.equal(row?.line, SAMPLE_PROJECT_LINE);
  assert.equal(SAMPLE_PROJECT_COMMAND, "node apps/server/src/packs/cli.ts");
  assert.ok(SAMPLE_PROJECT_LINE.includes(SAMPLE_PROJECT_COMMAND));
  assert.match(SAMPLE_PROJECT_LINE, /Record machine/);
  assert.match(SAMPLE_PROJECT_LINE, /not from this screen/);
  assert.match(SAMPLE_PROJECT_LINE, /this row opens the instructions/);
  assert.equal(firstDayRows({ ...NONE, hasPacks: true })[1]?.done, true);
});

test("a row draws its line under its title, says it to a screen reader, and wraps the command at its slashes", () => {
  const view = between(source("screens/today-rows.tsx"), "export function FirstDayRowView", "export function ActivityRowView");
  assert.match(view, /row\.line !== undefined && \(\s*<span className="[^"]*\bbreak-words\b[^"]*"><PathWords text=\{row\.line\} \/><\/span>/);
  assert.ok(view.indexOf("{row.title}</span>") < view.indexOf("<PathWords"));
  assert.match(between(view, "const label =", "return ("), /`\. \$\{row\.line\}`/);
  assert.match(view, /aria-label=\{label\}/);
  assert.match(source("screens/today-rows.tsx"), /text\.split\("\/"\)[\s\S]*?<wbr \/>/);
});
