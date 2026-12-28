import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  ITEM_CORRECT_ONLY_PERSONAL_NOTE,
  ITEM_CORRECT_ONLY_WORK_NOTE,
  correctionSurface,
  correctProjectField,
  correctProjectOptions,
  correctStartDraft,
} from "../src/item-correct-model.ts";

const WORK_A = { id: 7, name: "Garden room", life: "work" as const };
const PERSONAL_A = { id: 8, name: "Kitchen", life: "personal" as const };
const WORK_B = { id: 9, name: "Loft", life: "work" as const };
const PERSONAL_B = { id: 10, name: "Allotment", life: "personal" as const };
const PROJECTS = [WORK_A, PERSONAL_A, WORK_B, PERSONAL_B];

function draftFor(project: { id: number; name: string; life: "work" | "personal" } | null) {
  return correctStartDraft({
    kind: "fact",
    text: "The shed needs a new roof.",
    project,
  });
}

test("an item in a Work project is offered only Work projects, its own among them, with the quiet line", () => {
  assert.equal(
    ITEM_CORRECT_ONLY_WORK_NOTE,
    "Only Work projects are shown: an item stays in Work or in Personal.",
  );
  const field = correctProjectField({ projects: PROJECTS, draft: draftFor(WORK_A) });
  assert.equal(field.kind, "choose");
  if (field.kind !== "choose") throw new Error("expected choices");
  assert.deepEqual(field.options, [WORK_A, WORK_B]);
  assert.equal(field.value, WORK_A.id);
  assert.equal(field.notice, ITEM_CORRECT_ONLY_WORK_NOTE);
});

test("an item in a Personal project is offered only Personal projects, its own among them, with the quiet line", () => {
  assert.equal(
    ITEM_CORRECT_ONLY_PERSONAL_NOTE,
    "Only Personal projects are shown: an item stays in Work or in Personal.",
  );
  const field = correctProjectField({ projects: PROJECTS, draft: draftFor(PERSONAL_A) });
  assert.equal(field.kind, "choose");
  if (field.kind !== "choose") throw new Error("expected choices");
  assert.deepEqual(field.options, [PERSONAL_A, PERSONAL_B]);
  assert.equal(field.value, PERSONAL_A.id);
  assert.equal(field.notice, ITEM_CORRECT_ONLY_PERSONAL_NOTE);
});

test("when every listed project is the same kind as the item no line is drawn", () => {
  const work = correctProjectField({
    projects: [WORK_A, WORK_B],
    draft: draftFor(WORK_A),
  });
  assert.equal(work.kind, "choose");
  if (work.kind !== "choose") throw new Error("expected choices");
  assert.deepEqual(work.options, [WORK_A, WORK_B]);
  assert.equal(work.notice, null);

  const personal = correctProjectField({
    projects: [PERSONAL_A, PERSONAL_B],
    draft: draftFor(PERSONAL_A),
  });
  assert.equal(personal.kind, "choose");
  if (personal.kind !== "choose") throw new Error("expected choices");
  assert.deepEqual(personal.options, [PERSONAL_A, PERSONAL_B]);
  assert.equal(personal.notice, null);
});

test("an item in no project is offered every project and no line is drawn", () => {
  const field = correctProjectField({
    projects: PROJECTS,
    draft: correctStartDraft({ kind: "fact", text: "The shed needs a new roof." }),
  });
  assert.equal(field.kind, "choose");
  if (field.kind !== "choose") throw new Error("expected choices");
  assert.deepEqual(field.options, PROJECTS);
  assert.equal(field.allowNone, true);
  assert.equal(field.notice, null);
});

test("if the item's own project is not in the server list every project is offered and no line is drawn", () => {
  const own = { id: 99, name: "Old room", life: "personal" as const };
  const field = correctProjectField({ projects: PROJECTS, draft: draftFor(own) });
  assert.equal(field.kind, "choose");
  if (field.kind !== "choose") throw new Error("expected choices");
  assert.equal(field.notice, null);
  assert.equal(field.options[0]?.id, own.id);
  for (const project of PROJECTS) {
    assert.ok(field.options.some((option) => option.id === project.id), project.name);
  }
});

test("the option list keeps each project's life and the sheet keeps it from the projects reply", () => {
  assert.deepEqual(correctProjectOptions(PROJECTS), PROJECTS);
  const source = readFileSync(
    fileURLToPath(new URL("../src/item-correct.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(
    source,
    /setProjects\(reply\.projects\.map\(\(project\) => \(\{ id: project\.id, name: project\.name, life: project\.life \}\)\)\)/,
  );
  assert.match(source, /projectField\.notice !== null/);
  assert.match(source, /\{projectField\.notice\}/);
});

test("if the server refuses a move between Work and Personal the sheet shows the server's words", () => {
  for (const words of [
    "a Work item can only move to another Work project",
    "a Personal item can only move to another Personal project",
  ]) {
    const draft = {
      ...draftFor(WORK_A),
      text: "The shed gets a new roof.",
      projectId: PERSONAL_A.id,
      projectName: PERSONAL_A.name,
    };
    const state = correctionSurface({ online: true, draft, failure: words });
    assert.equal(state.kind, "error");
    if (state.kind !== "error") throw new Error("expected error");
    assert.equal(state.reason, words);
  }
});
