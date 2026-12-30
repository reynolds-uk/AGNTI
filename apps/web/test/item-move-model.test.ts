import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ApiError } from "../src/api.ts";
import { replaceItem } from "../src/item-api.ts";
import type { FetchLike } from "../src/item-api.ts";
import {
  ITEM_CORRECT_CONFIDENTIAL_LINE,
  ITEM_CORRECT_LOADING_PROJECTS_LABEL,
  ITEM_CORRECT_NO_PROJECT_LABEL,
  ITEM_CORRECT_ONLY_PERSONAL_NOTE,
  ITEM_CORRECT_PROJECTS_ERROR,
  ITEM_CORRECT_PROJECT_LABEL,
  ITEM_CORRECT_UNCHANGED,
  checkCorrection,
  correctProjectField,
  correctProjectOptions,
  correctStartDraft,
  correctionSurface,
} from "../src/item-correct-model.ts";
import type { CorrectDraft } from "../src/item-correct-model.ts";
import {
  ITEM_HISTORY_NO_PROJECT_THEN,
  itemHistoryRows,
  itemHistorySurface,
} from "../src/item-history-model.ts";
import { itemReaderView } from "../src/item-reader-model.ts";
import type { ItemData, ReadItemData } from "../src/item-reader-model.ts";

const NOW = new Date("2026-12-27T10:00:00.000Z");
const SAVED = "2026-12-26T09:00:00.000Z";
const PROJECTS = [
  { id: 7, name: "Garden room", life: "work" as const },
  { id: 8, name: "Kitchen", life: "personal" as const },
];

function itemData(id: number, projectId: number | null, extra: Partial<ItemData> = {}): ItemData {
  return {
    id,
    projectId,
    kind: "fact",
    text: "The shed needs a new roof.",
    origin: "said",
    passage: null,
    eventDate: null,
    validFrom: SAVED,
    validUntil: null,
    lastChecked: null,
    importedAt: SAVED,
    supersededBy: null,
    confidential: false,
    retractedAt: null,
    source: {
      id: 1,
      kind: "conversation",
      title: "Call with the joiner",
      locator: null,
      contentHash: null,
      sourceDate: null,
      importedAt: SAVED,
    },
    ...extra,
  };
}

function replyWith(data: ItemData): ReadItemData {
  const project = data.projectId === null
    ? null
    : PROJECTS.find((entry) => entry.id === data.projectId) ?? null;
  return {
    item: data,
    project: project === null ? null : { id: project.id, name: project.name, life: project.life },
    source: data.source,
  };
}

function draftFor(projectId: number | null, projectName = ""): CorrectDraft {
  return correctStartDraft({
    kind: "fact",
    text: "The shed needs a new roof.",
    project: projectId === null ? null : { id: projectId, name: projectName },
  });
}

test("the correction sheet starts on the item's project and offers no No project for an item in one", () => {
  const inKitchen = draftFor(8, "Kitchen");
  assert.equal(inKitchen.projectId, 8);
  assert.equal(inKitchen.projectName, "Kitchen");
  assert.equal(inKitchen.originalProjectId, 8);
  assert.equal(inKitchen.originalProjectName, "Kitchen");

  const field = correctProjectField({ projects: PROJECTS, draft: inKitchen });
  assert.equal(field.kind, "choose");
  if (field.kind !== "choose") throw new Error("expected choices");
  assert.equal(field.label, ITEM_CORRECT_PROJECT_LABEL);
  assert.equal(field.label, "Project");
  assert.equal(field.allowNone, false);
  assert.equal(field.allowNone ? ITEM_CORRECT_NO_PROJECT_LABEL : "", "");
  assert.equal(field.value, 8);
  assert.deepEqual(field.options.map((option) => option.name), ["Kitchen"]);
  assert.equal(field.notice, ITEM_CORRECT_ONLY_PERSONAL_NOTE);

  const noProject = draftFor(null);
  assert.equal(noProject.projectId, null);
  assert.equal(noProject.originalProjectId, null);
  const free = correctProjectField({ projects: PROJECTS, draft: noProject });
  assert.equal(free.kind, "choose");
  if (free.kind !== "choose") throw new Error("expected choices");
  assert.equal(free.allowNone, true);
  assert.equal(free.value, null);
  assert.equal(free.notice, null);
  assert.deepEqual(free.options.map((option) => option.name), ["Garden room", "Kitchen"]);
  assert.equal(ITEM_CORRECT_NO_PROJECT_LABEL, "No project");
});

test("the project choices come from the same projects list and keep the item's own project", () => {
  const options = correctProjectOptions(
    [
      { id: 7, name: " Garden room ", life: "work" },
      { id: 7, name: "Duplicate", life: "personal" },
      { id: 0, name: "Bad", life: "work" },
      { id: 8, name: "Kitchen", life: "personal" },
      { id: 9, name: "", life: "work" },
    ],
    { id: 12, name: "Loft", life: "personal" },
  );
  assert.deepEqual(options, [
    { id: 12, name: "Loft", life: "personal" },
    { id: 7, name: "Garden room", life: "work" },
    { id: 8, name: "Kitchen", life: "personal" },
  ]);
  assert.deepEqual(correctProjectOptions(null, null), []);
});

test("Save is allowed when the words, kind or project differ, and only then", () => {
  const inKitchen = draftFor(8, "Kitchen");
  assert.deepEqual(checkCorrection(inKitchen), {
    ok: false,
    reason: ITEM_CORRECT_UNCHANGED,
    field: "unchanged",
  });

  const sameWordsKind = checkCorrection({ ...inKitchen, projectId: 7, projectName: "Garden room" });
  assert.deepEqual(sameWordsKind, {
    ok: true,
    body: { text: "The shed needs a new roof.", kind: "fact", projectId: 7 },
  });

  const wordsOnly = checkCorrection({ ...inKitchen, text: "The shed gets a new roof." });
  assert.deepEqual(wordsOnly, {
    ok: true,
    body: { text: "The shed gets a new roof.", kind: "fact" },
  });

  const kindOnly = checkCorrection({ ...inKitchen, kind: "decision" });
  assert.deepEqual(kindOnly, {
    ok: true,
    body: { text: "The shed needs a new roof.", kind: "decision" },
  });

  const noProject = draftFor(null);
  const movedIn = checkCorrection({
    ...noProject,
    projectId: 7,
    projectName: "Garden room",
  });
  assert.deepEqual(movedIn, {
    ok: true,
    body: { text: "The shed needs a new roof.", kind: "fact", projectId: 7 },
  });

  const cannotRemove = checkCorrection({ ...inKitchen, projectId: null, projectName: "" });
  assert.equal(cannotRemove.ok, false);
  const cannotRemoveWithEdit = checkCorrection({
    ...inKitchen,
    projectId: null,
    projectName: "",
    text: "The shed gets a new roof.",
  });
  assert.deepEqual(cannotRemoveWithEdit, {
    ok: true,
    body: { text: "The shed gets a new roof.", kind: "fact" },
  });
});

test("when the projects list cannot be read the Project part says so and offers nothing to choose", () => {
  const draft = draftFor(8, "Kitchen");
  const failed = correctProjectField({
    projects: PROJECTS,
    error: "The projects could not be loaded.",
    draft,
  });
  assert.deepEqual(failed, {
    kind: "error",
    label: "Project",
    reason: ITEM_CORRECT_PROJECTS_ERROR,
  });
  assert.equal(ITEM_CORRECT_PROJECTS_ERROR, "Projects could not be read.");
  assert.equal("options" in failed, false);

  const loading = correctProjectField({ projects: null, loading: true, draft });
  assert.equal(loading.kind, "choose");
  if (loading.kind !== "choose") throw new Error("expected choices");
  assert.equal(loading.loadingLabel, ITEM_CORRECT_LOADING_PROJECTS_LABEL);
  assert.equal(loading.allowNone, false);
  assert.deepEqual(loading.options, [{ id: 8, name: "Kitchen", life: "work" }]);

  const ready = checkCorrection({ ...draft, text: "The shed gets a new roof." });
  assert.equal(ready.ok, true);
  assert.deepEqual(correctProjectField({ projects: null, loading: true, draft }).kind, "choose");
});

test("a server refusal keeps what was typed and chosen, and the confidential line stays", () => {
  const moving: CorrectDraft = {
    ...draftFor(8, "Kitchen"),
    text: "The shed gets a new roof in March.",
    projectId: 7,
    projectName: "Garden room",
  };
  for (const words of ["no such project", "nothing was changed", "this item was taken back"]) {
    const refused = correctionSurface({ online: true, draft: moving, failure: words });
    assert.equal(refused.kind, "error");
    if (refused.kind !== "error") throw new Error("expected error");
    assert.equal(refused.reason, words);
    assert.equal(refused.draft.text, moving.text);
    assert.equal(refused.draft.projectId, 7);
    assert.equal(refused.draft.projectName, "Garden room");
    assert.equal(refused.draft.originalProjectId, 8);
  }
  assert.equal(ITEM_CORRECT_CONFIDENTIAL_LINE, "The corrected item stays confidential.");
  const source = readFileSync(fileURLToPath(new URL("../src/item-correct.tsx", import.meta.url)), "utf8");
  assert.match(source, /view\.confidential && \([\s\S]*?ITEM_CORRECT_CONFIDENTIAL_LINE/);
  assert.match(source, /<select/);
  assert.match(source, /api\.projects\(\)/);
  assert.match(source, /fieldBase, "h-tap border-border-control active:bg-surface-selected"/);
});

test("replaceItem sends projectId only when the correction changed the project", async () => {
  const bodies: Record<string, unknown>[] = [];
  const capture: FetchLike = async (_url, init) => {
    bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return new Response(JSON.stringify({
      item: itemData(13, 7),
      replaced: 12,
    }), { status: 201, headers: { "Content-Type": "application/json" } });
  };

  const unchangedProject = draftFor(8, "Kitchen");
  const words = checkCorrection({ ...unchangedProject, text: "The shed gets a new roof." });
  assert.equal(words.ok, true);
  if (!words.ok) throw new Error("expected ready");
  await replaceItem(12, words.body, capture);
  assert.deepEqual(bodies[0], { text: "The shed gets a new roof.", kind: "fact" });

  const moved = checkCorrection({
    ...unchangedProject,
    projectId: 7,
    projectName: "Garden room",
  });
  assert.equal(moved.ok, true);
  if (!moved.ok) throw new Error("expected ready");
  await replaceItem(12, moved.body, capture);
  assert.deepEqual(bodies[1], {
    text: "The shed needs a new roof.",
    kind: "fact",
    projectId: 7,
  });

  const fromNone = checkCorrection({
    ...draftFor(null),
    projectId: 8,
    projectName: "Kitchen",
  });
  assert.equal(fromNone.ok, true);
  if (!fromNone.ok) throw new Error("expected ready");
  await replaceItem(12, fromNone.body, capture);
  assert.deepEqual(bodies[2], {
    text: "The shed needs a new roof.",
    kind: "fact",
    projectId: 8,
  });

  const noMove = draftFor(null);
  const edited = checkCorrection({ ...noMove, kind: "note" });
  assert.equal(edited.ok, true);
  if (!edited.ok) throw new Error("expected ready");
  await replaceItem(12, edited.body, capture);
  assert.deepEqual(bodies[3], { text: "The shed needs a new roof.", kind: "note" });
  assert.equal(bodies.every((body) => !("projectId" in body) || typeof body.projectId === "number"), true);
});

test("replaceItem shows the server's refusal words for a move", async () => {
  const refused: FetchLike = async () => new Response(
    JSON.stringify({ error: "no such project" }),
    { status: 404, headers: { "Content-Type": "application/json" } },
  );
  await assert.rejects(
    () => replaceItem(12, { text: "The shed needs a new roof.", kind: "fact", projectId: 99 }, refused),
    (error: unknown) => error instanceof ApiError
      && error.status === 404
      && error.message === "That project is not here any more. Choose another one.",
  );
});

test("after a move the reader shows the new project and earlier versions say where they were", () => {
  const old = itemData(12, 8, { supersededBy: 13, validUntil: SAVED });
  const moved = itemData(13, 7, { validFrom: SAVED });
  const view = itemReaderView(replyWith(moved), NOW);
  assert.equal(view.project?.id, 7);
  assert.equal(view.project?.name, "Garden room");

  const history: ItemData[] = [old, moved];
  const surface = itemHistorySurface({
    online: true,
    view,
    hasVersions: true,
    open: true,
    history,
    projects: PROJECTS,
    now: NOW,
  });
  assert.equal(surface.kind, "versions");
  if (surface.kind !== "versions") throw new Error("expected versions");
  assert.equal(surface.rows[0]?.projectLine, null);
  assert.equal(surface.rows[1]?.projectLine, "In Kitchen then");
  assert.match(surface.rows[1]?.label ?? "", /In Kitchen then/);

  const oldInNoProject = itemData(12, null, { supersededBy: 13 });
  const rows = itemHistoryRows([oldInNoProject, moved], {
    id: 13,
    kind: "fact",
    projectId: 7,
    projects: PROJECTS,
  }, NOW);
  assert.equal(rows[1]?.projectLine, ITEM_HISTORY_NO_PROJECT_THEN);
  assert.equal(rows[1]?.projectLine, "In no project then");

  const unnamed = itemHistoryRows(history, {
    id: 13,
    kind: "fact",
    projectId: 7,
    projects: [{ id: 7, name: "Garden room" }],
  }, NOW);
  assert.equal(unnamed[1]?.projectLine, null);
  assert.doesNotMatch(unnamed[1]?.label ?? "", /In 8/);
});
