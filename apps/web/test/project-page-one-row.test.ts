// T66-48: a project's page keeps its actions on one row that never wraps, with
// Rename quiet on the top line beside the back control.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  PROJECT_PAGE_ADD_NOTE_ARIA_LABEL,
  PROJECT_PAGE_ADD_NOTE_LABEL,
  PROJECT_PAGE_ASK_ARIA_LABEL,
  PROJECT_PAGE_ASK_LABEL,
  PROJECT_PAGE_BACK_ARIA_LABEL,
  PROJECT_PAGE_BACK_LABEL,
  PROJECT_PAGE_FIND_ARIA_LABEL,
  PROJECT_PAGE_NEW_JOB_ARIA_LABEL,
  PROJECT_PAGE_NEW_JOB_LABEL,
} from "../src/project-page-model.ts";
import { PROJECT_RENAME_LABEL } from "../src/project-rename-model.ts";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

function block(page: string, startMarker: string): string {
  const start = page.indexOf(startMarker);
  assert.ok(start >= 0, `${startMarker} exists`);
  const end = page.indexOf("\n  );", start);
  assert.ok(end > start, `${startMarker} ends`);
  return page.slice(start, end);
}

test("a project's page has one action row that never wraps", () => {
  const page = source("project-page.tsx");
  const actions = block(page, "const actions = ");
  const opening = /<div className="([^"]+)">/.exec(actions);
  assert.ok(opening, "the actions wrapper exists");
  const classes = (opening[1] ?? "").split(/\s+/).filter(Boolean);
  assert.ok(classes.includes("flex"), "the actions row is flex");
  assert.ok(classes.includes("items-center"), "the actions row is centred");
  assert.ok(classes.includes("gap-1"), "the actions row has gap-1");
  assert.ok(!classes.includes("flex-wrap"), "the actions row never wraps");
  assert.ok(!classes.includes("flex-col"), "the actions row is not a column");

  assert.ok(actions.includes("PROJECT_PAGE_ASK_ARIA_LABEL"));
  assert.ok(actions.includes("PROJECT_PAGE_ASK_LABEL"));
  assert.ok(actions.includes("PROJECT_PAGE_ADD_NOTE_ARIA_LABEL"));
  assert.ok(actions.includes("PROJECT_PAGE_ADD_NOTE_LABEL"));
  assert.ok(actions.includes("PROJECT_PAGE_NEW_JOB_ARIA_LABEL"));
  assert.ok(actions.includes("PROJECT_PAGE_NEW_JOB_LABEL"));

  const askAt = actions.indexOf("PROJECT_PAGE_ASK_LABEL");
  const noteAt = actions.indexOf("PROJECT_PAGE_ADD_NOTE_LABEL");
  const jobAt = actions.indexOf("PROJECT_PAGE_NEW_JOB_LABEL");
  const findAt = actions.indexOf("PROJECT_PAGE_FIND_ARIA_LABEL");
  assert.ok(askAt < noteAt && noteAt < jobAt && jobAt < findAt,
    "actions run Ask, Note, Job, Find");

  assert.match(actions, /<div className="ml-auto">\s*<IconButton icon=\{Search\} label=\{PROJECT_PAGE_FIND_ARIA_LABEL\}/);
  assert.doesNotMatch(actions, /PROJECT_RENAME_LABEL|>Rename</, "Rename is not in the actions row");
});

test("the top line has the back control and Rename, and only the back control while loading or failed", () => {
  const page = source("project-page.tsx");
  const top = block(page, "const topLine = ");
  const opening = /<div className="([^"]+)">/.exec(top);
  assert.ok(opening, "the top line exists");
  const classes = (opening[1] ?? "").split(/\s+/).filter(Boolean);
  assert.ok(classes.includes("flex") && classes.includes("items-center") && classes.includes("justify-between"));
  assert.ok(top.includes("PROJECT_PAGE_BACK_ARIA_LABEL"));
  assert.ok(top.includes("PROJECT_PAGE_BACK_LABEL"));
  assert.ok(top.includes("PROJECT_RENAME_LABEL"));
  assert.ok(top.indexOf("PROJECT_PAGE_BACK_LABEL") < top.indexOf("PROJECT_RENAME_LABEL"));
  assert.match(top, /withRename && \(/);

  assert.equal([...page.matchAll(/\{topLine\(false\)\}/g)].length, 3,
    "loading, offline and error show the back control only");
  assert.equal([...page.matchAll(/\{topLine\(true\)\}/g)].length, 1,
    "the loaded page also shows Rename");
  const mainAt = page.indexOf("{topLine(true)}");
  const actionsAt = page.indexOf("{actions(state.project)}");
  assert.ok(mainAt >= 0 && actionsAt > mainAt, "the top line comes before the actions row");
});

test("the screen uses Note and Job from the model, never typed as words, with full spoken names", () => {
  assert.equal(PROJECT_PAGE_ADD_NOTE_LABEL, "Note");
  assert.equal(PROJECT_PAGE_NEW_JOB_LABEL, "Job");
  assert.equal(PROJECT_PAGE_ADD_NOTE_ARIA_LABEL, "Add a note to this project");
  assert.equal(PROJECT_PAGE_NEW_JOB_ARIA_LABEL, "New job for this project");
  assert.equal(PROJECT_PAGE_ASK_ARIA_LABEL, "Ask about this project");
  assert.equal(PROJECT_PAGE_FIND_ARIA_LABEL, "Find in this project");
  assert.equal(PROJECT_RENAME_LABEL, "Rename");

  const page = source("project-page.tsx");
  assert.match(page, /PROJECT_PAGE_ADD_NOTE_LABEL/);
  assert.match(page, /PROJECT_PAGE_NEW_JOB_LABEL/);
  assert.doesNotMatch(page, /["'`]Note["'`]/);
  assert.doesNotMatch(page, /["'`]Job["'`]/);
  assert.doesNotMatch(page, />\s*Note\s*</);
  assert.doesNotMatch(page, />\s*Job\s*</);
});
