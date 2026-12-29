import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/change-review-data.ts";
import { changeFiles, changeNote, changeSummary } from "../src/change-review-model.ts";

type GalleryState = (typeof states)[number];

const STATE_NAMES = [
  "A small change",
  "A new file and a rename",
  "A deleted file",
  "A binary file",
  "Many files",
  "Too large to show whole",
  "Nothing to show",
  "Marked looks right",
  "Set aside, with a note",
  "Needs a reader",
  "Saving a mark",
  "A mark could not be saved",
];

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing change review gallery state: ${name}`);
  return found;
}

test("the review gallery lists its twelve named states with one lead", () => {
  assert.equal(states.every((state) => state.surface === "Review a change"), true);
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  assert.equal(new Set(states.map((state) => state.state)).size, states.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "A small change");

  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    assert.equal(typeof state.task, "string", state.state);
    assert.ok(state.task.trim().length > 0, state.state);
    assert.deepEqual(state.replies, {}, state.state);
  }
});

test("every state's diff gives a summary without throwing", () => {
  for (const state of states) {
    let summary = "";
    assert.doesNotThrow(() => {
      summary = changeSummary(state.diff);
    }, state.state);
    assert.equal(typeof summary, "string", state.state);
    assert.ok(summary.length > 0, state.state);
    assert.ok(summary.endsWith("."), state.state);
    assert.equal(changeFiles(state.diff).length, state.diff.files.length, state.state);
  }
});

test("the made-up changes carry the folds, notes and labels the screen draws", () => {
  const small = stateNamed("A small change");
  assert.equal(small.diff.files.length, 1);
  assert.equal(small.diff.files[0]?.hunks.length, 2);
  assert.equal(changeFiles(small.diff)[0]?.open, true);

  const newAndRenamed = stateNamed("A new file and a rename");
  const newFiles = changeFiles(newAndRenamed.diff);
  assert.deepEqual(newFiles.map((file) => file.label), [
    "New file",
    "Renamed from apps/web/src/quotes/pricing/legacy/old-price-list.ts",
  ]);

  const deleted = stateNamed("A deleted file");
  assert.equal(changeFiles(deleted.diff)[0]?.label, "Deleted");

  const binary = stateNamed("A binary file");
  assert.equal(changeFiles(binary.diff)[0]?.note, "Binary file, not shown.");

  const many = stateNamed("Many files");
  assert.equal(many.diff.files.length, 8);
  assert.equal(changeFiles(many.diff).every((file) => !file.open), true);

  const large = stateNamed("Too large to show whole");
  assert.notEqual(changeNote(large.diff), null);
  assert.equal(changeFiles(large.diff)[0]?.note, "Too long to show whole. This is the first part.");

  const empty = stateNamed("Nothing to show");
  assert.equal(changeSummary(empty.diff), "Nothing to show.");
  assert.equal(changeFiles(empty.diff).length, 0);
});

test("the review gallery carries the mark, note, saving and problem states", () => {
  const looksRight = stateNamed("Marked looks right");
  assert.equal(looksRight.mark, "looks-right");
  assert.equal(looksRight.saving, false);

  const setAside = stateNamed("Set aside, with a note");
  assert.equal(setAside.mark, "set-aside");
  assert.ok((setAside.markNote ?? "").trim().length > 0);

  const reader = stateNamed("Needs a reader");
  assert.equal(reader.mark, "needs-a-reader");

  const saving = stateNamed("Saving a mark");
  assert.equal(saving.saving, true);

  const failed = stateNamed("A mark could not be saved");
  assert.ok((failed.problem ?? "").trim().length > 0);
});

test("the entries draw the real review screen from the data", () => {
  const entries = readFileSync(
    fileURLToPath(new URL("../src/gallery/change-review-entries.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(entries, /from "\.\.\/change-review\.tsx"/);
  assert.match(entries, /<ChangeReview\b/);
  assert.match(entries, /task=\{state\.task\}/);
  assert.match(entries, /diff=\{state\.diff\}/);
  assert.match(entries, /mark=\{state\.mark \?\? null\}/);
  assert.match(entries, /note=\{state\.markNote \?\? ""\}/);
  assert.match(entries, /saving=\{state\.saving \?\? false\}/);
  assert.match(entries, /problem=\{state\.problem \?\? null\}/);
  assert.match(entries, /onMark=\{/);
});

test("the review screen folds files with a real button and shows quiet line tones", () => {
  const component = readFileSync(
    fileURLToPath(new URL("../src/change-review.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(component, /from "\.\/change-review-model\.ts"/);
  assert.match(component, /changeSummary\(diff\)/);
  assert.match(component, /changeNote\(diff\)/);
  assert.match(component, /changeFiles\(diff\)/);
  assert.match(component, /<button\b[\s\S]*?type="button"[\s\S]*?aria-expanded=\{open\}/);
  assert.match(component, /bg-ok-bg/);
  assert.match(component, /bg-danger-bg/);
  assert.match(component, /className="sr-only"/);
  assert.match(component, /aria-label="Your mark"/);
  assert.match(component, /sheet-foot/);
  assert.match(component, /Add a note \(optional\)/);
  assert.doesNotMatch(component, /overflow-x-auto/);
});

test("the change sheet holds ChangeReview with the kept marks, note, saving and problem states", () => {
  const sheet = readFileSync(
    fileURLToPath(new URL("../src/change-open.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(sheet, /<ChangeReview\b[\s\S]*?task=\{shown\.task\}[\s\S]*?diff=\{shown\.diff\}/);
  assert.match(sheet, /mark=\{activeMarks\.mark\}/);
  assert.match(sheet, /note=\{activeMarks\.note\}/);
  assert.match(sheet, /saving=\{activeMarks\.saving\}/);
  assert.match(sheet, /problem=\{activeMarks\.problem\}/);
  assert.match(sheet, /marksDisabled=\{!online \|\| activeMarks\.unset\}/);
  assert.match(sheet, /marksUnset=\{activeMarks\.unset\}/);
  assert.match(sheet, /onMark=\{markChange\}/);
  assert.match(sheet, /putFactoryMark\(/);
  assert.match(sheet, /CHANGE_REVIEW_TITLE = "Review a change"/);
  assert.match(sheet, /"Reviewing changes is not set up\."/);
  assert.match(sheet, /AGNTI_FACTORY_CHANGES/);
  assert.match(sheet, /"This change is no longer waiting\."/);
  assert.match(sheet, /"Try again"/);
  assert.match(sheet, /<ErrorState\b[\s\S]*?onRetry=/);
});
