import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/item-reader-data.ts";
import { fetchFromGallery } from "../src/gallery/fake-fetch.ts";
import { ApiError } from "../src/api.ts";
import { getItem, getItemHistory, markItemChecked, replaceItem } from "../src/item-api.ts";
import {
  ITEM_HISTORY_ERROR_REASON,
  ITEM_HISTORY_ERROR_TITLE,
  ITEM_HISTORY_LOADING_LINE,
  ITEM_HISTORY_RETRY_LABEL,
  ITEM_HISTORY_TITLE,
  ITEM_HISTORY_THIS_ONE_LABEL,
  itemHasHistory,
  itemHistorySurface,
  parseItemHistoryReply,
} from "../src/item-history-model.ts";
import {
  ITEM_CORRECT_CONFIDENTIAL_LINE,
  ITEM_CORRECT_ERROR_TITLE,
  ITEM_CORRECT_ONLY_WORK_NOTE,
  ITEM_CORRECT_PROMISE_WHY,
  ITEM_CORRECT_REPLACED_WHY,
  ITEM_CORRECT_UNCHANGED,
  checkCorrection,
  correctionOffer,
  correctionSurface,
  correctProjectField,
  correctStartDraft,
} from "../src/item-correct-model.ts";
import {
  ITEM_CHECKED_DONE_LINE,
  ITEM_READER_ERROR_REASON,
  ITEM_READER_ERROR_TITLE,
  ITEM_READER_LOADING_LABEL,
  ITEM_READER_NOT_FOUND_TITLE,
  ITEM_READER_OFFLINE_WHY,
  checkedActionSurface,
  itemReaderSurface,
  itemReaderView,
  withCheckedReply,
} from "../src/item-reader-model.ts";
import { plainReason } from "../src/went-wrong.ts";

type GalleryState = (typeof states)[number];

const NOW = new Date("2026-12-24T10:00:00.000Z");
const STATE_NAMES = [
  "Loading",
  "A note",
  "A long source",
  "A superseded decision",
  "Replaces an old decision",
  "A confidential note",
  "A taken-back item",
  "Not found",
  "Couldn't load the item",
  "Offline",
  "Three versions, closed",
  "Earlier versions open",
  "Earlier versions loading",
  "Earlier versions failed",
  "An old version",
  "Correcting a fact",
  "Correct, nothing changed",
  "Correction refused",
  "A promise",
  "A confidential correction",
  "Correct, another project chosen",
  "Earlier versions after a move",
  "Just marked as checked",
  "Checked refused",
];

const EXPECTED_KINDS: Record<string, string> = {
  Loading: "loading",
  "A note": "one",
  "A long source": "one",
  "A superseded decision": "one",
  "Replaces an old decision": "one",
  "A confidential note": "one",
  "A taken-back item": "one",
  "Not found": "not-found",
  "Couldn't load the item": "error",
  Offline: "offline",
  "Three versions, closed": "one",
  "Earlier versions open": "one",
  "Earlier versions loading": "one",
  "Earlier versions failed": "one",
  "An old version": "one",
  "Correcting a fact": "one",
  "Correct, nothing changed": "one",
  "Correction refused": "one",
  "A promise": "one",
  "A confidential correction": "one",
  "Correct, another project chosen": "one",
  "Earlier versions after a move": "one",
  "Just marked as checked": "one",
  "Checked refused": "one",
};

const EXPECTED_REPLIES: Record<string, string> = {
  Loading: "GET /api/records/301",
  "A note": "GET /api/records/302",
  "A long source": "GET /api/records/303",
  "A superseded decision": "GET /api/records/304",
  "Replaces an old decision": "GET /api/records/305",
  "A confidential note": "GET /api/records/309",
  "A taken-back item": "GET /api/records/310",
  "Not found": "GET /api/records/306",
  "Couldn't load the item": "GET /api/records/308",
  Offline: "GET /api/records/307",
  "Three versions, closed": "GET /api/records/313",
  "Earlier versions open": "GET /api/records/323",
  "Earlier versions loading": "GET /api/records/333",
  "Earlier versions failed": "GET /api/records/343",
  "An old version": "GET /api/records/312",
  "Correcting a fact": "GET /api/records/314",
  "Correct, nothing changed": "GET /api/records/315",
  "Correction refused": "GET /api/records/316",
  "A promise": "GET /api/records/317",
  "A confidential correction": "GET /api/records/318",
  "Correct, another project chosen": "GET /api/records/319",
  "Earlier versions after a move": "GET /api/records/352",
  "Just marked as checked": "GET /api/records/324",
  "Checked refused": "GET /api/records/325",
};

const EXTRA_REPLIES: Record<string, string[]> = {
  "Three versions, closed": ["GET /api/records/313/history"],
  "Earlier versions open": ["GET /api/records/323/history", "GET /api/projects"],
  "Earlier versions loading": ["GET /api/records/333/history", "GET /api/projects"],
  "Earlier versions failed": ["GET /api/records/343/history", "GET /api/projects"],
  "An old version": ["GET /api/records/312/history"],
  "Correcting a fact": ["GET /api/projects"],
  "Correct, nothing changed": ["GET /api/projects"],
  "Correction refused": ["POST /api/records/316/replace", "GET /api/projects"],
  "A confidential correction": ["GET /api/projects"],
  "Correct, another project chosen": ["GET /api/projects"],
  "Earlier versions after a move": ["GET /api/records/352/history", "GET /api/projects"],
  "Just marked as checked": ["POST /api/records/324/checked"],
  "Checked refused": ["POST /api/records/325/checked"],
};

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing item reader gallery state: ${name}`);
  return found;
}

function itemKeyFor(state: GalleryState): string {
  const keys = Object.keys(state.replies)
    .filter((key) => /^GET \/api\/records\/\d+$/.test(key));
  assert.equal(keys.length, 1, state.state);
  return keys[0]!;
}

function idFor(state: GalleryState): number {
  const match = /^GET \/api\/records\/(\d+)$/.exec(itemKeyFor(state));
  if (!match) throw new Error(`unexpected item reader reply key: ${itemKeyFor(state)}`);
  return Number(match[1]);
}

function fetchFn(state: GalleryState): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) =>
    fetchFromGallery(state.replies, input, init)) as typeof fetch;
}

async function surfaceFor(state: GalleryState) {
  const reply = state.replies[itemKeyFor(state)];
  if (!reply) throw new Error(`missing item reader reply: ${state.state}`);
  if ("wait" in reply) {
    return itemReaderSurface({ online: true, loading: true, now: NOW });
  }
  if ("fail" in reply) {
    return itemReaderSurface({ online: false, now: NOW });
  }
  try {
    const data = await getItem(idFor(state), fetchFn(state));
    if (reply.status >= 400) throw new Error("expected the reader to refuse the error reply");
    return itemReaderSurface({ online: true, data, now: NOW });
  } catch (error) {
    if (state.state === "Not found") {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 404);
      return itemReaderSurface({ online: true, notFound: true, now: NOW });
    }
    return itemReaderSurface({
      online: true,
      error: error instanceof Error ? error.message : "unknown",
      now: NOW,
    });
  }
}

async function viewFor(name: string) {
  const surface = await surfaceFor(stateNamed(name));
  assert.equal(surface.kind, "one", name);
  if (surface.kind !== "one") throw new Error(`expected one for ${name}`);
  return surface.view;
}

test("the item reader gallery lists its twenty-four named states with plain notes and an item reply each", () => {
  assert.equal(states.every((state) => state.surface === "Item reader"), true);
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    const key = itemKeyFor(state);
    assert.equal(key, EXPECTED_REPLIES[state.state], state.state);
    assert.match(key, /^GET \/api\/records\/\d+$/);
    assert.ok(idFor(state) >= 1);
  }
});

test("every state passes through the item reader and gets its named state", async () => {
  for (const state of states) {
    const surface = await surfaceFor(state);
    assert.equal(surface.kind, EXPECTED_KINDS[state.state], state.state);
  }

  const loading = await surfaceFor(stateNamed("Loading"));
  assert.equal(loading.kind, "loading");
  if (loading.kind !== "loading") throw new Error("expected loading");
  assert.equal(loading.label, ITEM_READER_LOADING_LABEL);

  const note = await surfaceFor(stateNamed("A note"));
  assert.equal(note.kind, "one");
  if (note.kind !== "one") throw new Error("expected one");
  assert.equal(note.view.kindWords, "Note");
  assert.equal(note.view.title, "Note");
  assert.equal(note.view.project?.name, "Garden room");
  assert.equal(note.view.project?.href, "/projects?project=7");
  assert.equal(note.view.source.title, "Call with the joiner");
  assert.equal(note.view.dateWords, "yesterday");

  const long = await stateNamed("A long source");
  const longReply = long.replies[itemKeyFor(long)];
  if (!longReply || !("status" in longReply)) throw new Error("expected a reply");
  const longData = await getItem(idFor(long), fetchFn(long));
  assert.ok((longData.item.source.locator ?? "").length > 40);
  assert.ok((longData.item.passage ?? "").length > 100);
  assert.ok(longData.item.source.title.length > 40);
  assert.ok(longData.item.text.length + (longData.item.passage ?? "").length > 300);
  const longSurface = await surfaceFor(long);
  if (longSurface.kind !== "one") throw new Error("expected one");
  assert.match(longSurface.view.source.locator ?? "", /line 42/);
  assert.equal(longSurface.view.title, "Fact");
  assert.ok((longSurface.view.project?.name.length ?? 0) > 40, "long project name must wrap");

  const superseded = await surfaceFor(stateNamed("A superseded decision"));
  assert.equal(superseded.kind, "one");
  if (superseded.kind !== "one") throw new Error("expected one");
  assert.equal(superseded.view.supersededBy?.id, 305);
  assert.match(superseded.view.replacedLine ?? "", /^Replaced by Decision: Use birch/);

  const replaces = await surfaceFor(stateNamed("Replaces an old decision"));
  assert.equal(replaces.kind, "one");
  if (replaces.kind !== "one") throw new Error("expected one");
  assert.equal(replaces.view.supersedes?.id, 304);
  assert.equal(replaces.view.supersedes?.kindWords, "Decision");
  assert.match(replaces.view.supersedes?.text ?? "", /^Use cedar cladding/);

  const confidential = await surfaceFor(stateNamed("A confidential note"));
  assert.equal(confidential.kind, "one");
  if (confidential.kind !== "one") throw new Error("expected one");
  assert.equal(confidential.view.confidential, true);
  assert.match(confidential.view.text, /£1,240/);

  const retracted = await surfaceFor(stateNamed("A taken-back item"));
  assert.equal(retracted.kind, "one");
  if (retracted.kind !== "one") throw new Error("expected one");
  assert.equal(retracted.view.retracted, true);
  assert.match(retracted.view.text, /£45/);

  const missing = await surfaceFor(stateNamed("Not found"));
  assert.equal(missing.kind, "not-found");
  if (missing.kind !== "not-found") throw new Error("expected not found");
  assert.equal(missing.title, ITEM_READER_NOT_FOUND_TITLE);

  const failed = await surfaceFor(stateNamed("Couldn't load the item"));
  assert.equal(failed.kind, "error");
  if (failed.kind !== "error") throw new Error("expected error");
  assert.equal(failed.title, ITEM_READER_ERROR_TITLE);
  assert.equal(failed.reason, ITEM_READER_ERROR_REASON);

  const offline = await surfaceFor(stateNamed("Offline"));
  assert.equal(offline.kind, "offline");
  if (offline.kind !== "offline") throw new Error("expected offline");
  assert.equal(offline.why, ITEM_READER_OFFLINE_WHY);
});

test("the new item reader states show the versions list and the correction sheet", async () => {
  const closed = stateNamed("Three versions, closed");
  const closedView = await viewFor(closed.state);
  assert.equal(itemHasHistory(closedView), true);
  assert.deepEqual(itemHistorySurface({ online: true, view: closedView, open: false, now: NOW }), {
    kind: "closed",
    title: ITEM_HISTORY_TITLE,
    count: null,
  });
  const closedReply = closed.replies["GET /api/records/313/history"];
  assert.ok(closedReply && "status" in closedReply && closedReply.status === 200);
  const closedItems = parseItemHistoryReply(closedReply.body);
  assert.equal(closedItems?.length, 3);
  assert.deepEqual(closedItems?.map((item) => item.id), [311, 312, 313]);

  const openState = stateNamed("Earlier versions open");
  const openView = await viewFor(openState.state);
  const openReply = openState.replies["GET /api/records/323/history"];
  assert.ok(openReply && "status" in openReply && openReply.status === 200);
  const openItems = parseItemHistoryReply(openReply.body);
  assert.equal(openItems?.length, 3);
  const openSurface = itemHistorySurface({
    online: true,
    view: openView,
    open: true,
    history: openReply.body,
    now: NOW,
  });
  assert.equal(openSurface.kind, "versions");
  if (openSurface.kind !== "versions") throw new Error("expected versions");
  assert.equal(openSurface.count, 3);
  assert.deepEqual(openSurface.rows.map((row) => row.id), [323, 322, 321]);
  assert.equal(openSurface.rows[0]?.current, true);
  assert.equal(openSurface.rows[0]?.text, openView.text);
  assert.equal(openSurface.rows[1]?.showKind, true);
  assert.match(openSurface.rows[1]?.untilLine ?? "", /^until /);
  assert.match(openSurface.rows[0]?.label ?? "", new RegExp(ITEM_HISTORY_THIS_ONE_LABEL));

  const loadingState = stateNamed("Earlier versions loading");
  const loadingReply = loadingState.replies["GET /api/records/333/history"];
  assert.ok(loadingReply && "wait" in loadingReply && loadingReply.wait === true);
  const loadingView = await viewFor(loadingState.state);
  const loadingSurface = itemHistorySurface({ online: true, view: loadingView, open: true, now: NOW });
  assert.equal(loadingSurface.kind, "loading");
  if (loadingSurface.kind !== "loading") throw new Error("expected loading");
  assert.equal(loadingSurface.label, ITEM_HISTORY_LOADING_LINE);

  const failedState = stateNamed("Earlier versions failed");
  const failedReply = failedState.replies["GET /api/records/343/history"];
  assert.ok(failedReply && "status" in failedReply);
  assert.equal(failedReply.status, 500);
  assert.deepEqual(failedReply.body, { error: ITEM_HISTORY_ERROR_REASON });
  await assert.rejects(
    () => getItemHistory(idFor(failedState), fetchFn(failedState)),
    (error: unknown) =>
      error instanceof ApiError
      && error.status === 500
      && error.message === ITEM_HISTORY_ERROR_REASON,
  );
  const failedView = await viewFor(failedState.state);
  const failedSurface = itemHistorySurface({
    online: true,
    view: failedView,
    open: true,
    error: ITEM_HISTORY_ERROR_REASON,
    now: NOW,
  });
  assert.equal(failedSurface.kind, "error");
  if (failedSurface.kind !== "error") throw new Error("expected error");
  assert.equal(failedSurface.errorTitle, ITEM_HISTORY_ERROR_TITLE);
  assert.equal(failedSurface.reason, ITEM_HISTORY_ERROR_REASON);
  assert.equal(failedSurface.retryLabel, ITEM_HISTORY_RETRY_LABEL);

  const oldView = await viewFor("An old version");
  assert.equal(oldView.supersededBy?.id, 313);
  assert.match(oldView.replacedLine ?? "", /^Replaced by Decision: Use birch/);
  assert.deepEqual(
    correctionOffer({
      kind: oldView.kind,
      supersededBy: oldView.supersededBy,
      retracted: oldView.retracted,
    }),
    { offered: false, why: ITEM_CORRECT_REPLACED_WHY },
  );
  assert.match(ITEM_CORRECT_REPLACED_WHY, /^This version has been replaced/);

  const factState = stateNamed("Correcting a fact");
  const factView = await viewFor(factState.state);
  assert.equal(factView.kind, "fact");
  assert.deepEqual(
    correctionOffer({
      kind: factView.kind,
      supersededBy: factView.supersededBy,
      retracted: factView.retracted,
    }),
    { offered: true },
  );
  assert.equal(factState.correct, "edit");
  assert.ok((factState.correctText ?? "").length > 0);
  const editedDraft = { ...correctStartDraft(factView), text: factState.correctText ?? "" };
  assert.equal(checkCorrection(editedDraft).ok, true);
  assert.equal(correctionSurface({ online: true, draft: editedDraft }).kind, "ready");

  const unchangedState = stateNamed("Correct, nothing changed");
  const unchangedView = await viewFor(unchangedState.state);
  const unchangedDraft = correctStartDraft(unchangedView);
  assert.deepEqual(checkCorrection(unchangedDraft), {
    ok: false,
    reason: ITEM_CORRECT_UNCHANGED,
    field: "unchanged",
  });
  const unchangedSurface = correctionSurface({ online: true, draft: unchangedDraft });
  assert.equal(unchangedSurface.kind, "check");
  if (unchangedSurface.kind !== "check") throw new Error("expected check");
  assert.equal(unchangedSurface.reason, ITEM_CORRECT_UNCHANGED);
  assert.equal(unchangedSurface.field, "unchanged");
  assert.equal(unchangedState.correct, "open");

  const refusedState = stateNamed("Correction refused");
  const refusedReply = refusedState.replies["POST /api/records/316/replace"];
  assert.ok(refusedReply && "status" in refusedReply);
  assert.equal(refusedReply.status, 422);
  const refusedBody = refusedReply.body as { error: string };
  assert.equal(typeof refusedBody.error, "string");
  assert.ok(refusedBody.error.trim().length > 0);
  assert.doesNotMatch(refusedBody.error, /!/);
  await assert.rejects(
    () => replaceItem(
      idFor(refusedState),
      { text: refusedState.correctText ?? "", kind: "fact" },
      fetchFn(refusedState),
    ),
    (error: unknown) =>
      error instanceof ApiError
      && error.status === 422
      && error.message === refusedBody.error,
  );
  const refusedView = await viewFor(refusedState.state);
  const refusedDraft = { ...correctStartDraft(refusedView), text: refusedState.correctText ?? "" };
  const refusedSurface = correctionSurface({
    online: true,
    draft: refusedDraft,
    failure: refusedBody.error,
  });
  assert.equal(refusedSurface.kind, "error");
  if (refusedSurface.kind !== "error") throw new Error("expected error");
  assert.equal(refusedSurface.title, ITEM_CORRECT_ERROR_TITLE);
  assert.equal(refusedSurface.reason, refusedBody.error);

  const promiseView = await viewFor("A promise");
  assert.equal(promiseView.kind, "commitment");
  assert.deepEqual(
    correctionOffer({
      kind: promiseView.kind,
      supersededBy: promiseView.supersededBy,
      retracted: promiseView.retracted,
    }),
    { offered: false, why: ITEM_CORRECT_PROMISE_WHY },
  );

  const confidentialState = stateNamed("A confidential correction");
  const confidentialView = await viewFor(confidentialState.state);
  assert.equal(confidentialView.confidential, true);
  assert.deepEqual(
    correctionOffer({
      kind: confidentialView.kind,
      supersededBy: confidentialView.supersededBy,
      retracted: confidentialView.retracted,
    }),
    { offered: true },
  );
  assert.match(ITEM_CORRECT_CONFIDENTIAL_LINE, /confidential/);
  assert.equal(confidentialState.correct, "open");

  const movedChoose = stateNamed("Correct, another project chosen");
  const movedChooseView = await viewFor(movedChoose.state);
  assert.equal(movedChooseView.project?.id, 8);
  assert.equal(movedChoose.correct, "move");
  assert.equal(movedChoose.correctProjectId, 7);
  const movedDraft = {
    ...correctStartDraft(movedChooseView),
    text: movedChoose.correctText ?? "",
    projectId: movedChoose.correctProjectId,
    projectName: "Garden room",
  };
  assert.deepEqual(checkCorrection(movedDraft), {
    ok: true,
    body: { text: movedChoose.correctText, kind: "fact", projectId: 7 },
  });
  const movedProjectsReply = movedChoose.replies["GET /api/projects"];
  assert.ok(movedProjectsReply && "status" in movedProjectsReply && movedProjectsReply.status === 200);
  const movedProjects = (movedProjectsReply.body as {
    projects: { id: number; name: string; life: "work" | "personal" }[];
  }).projects;
  assert.ok(movedProjects.some((project) => project.life === "work"));
  assert.ok(movedProjects.some((project) => project.life === "personal"));
  const movedField = correctProjectField({ projects: movedProjects, draft: movedDraft });
  assert.equal(movedField.kind, "choose");
  if (movedField.kind !== "choose") throw new Error("expected choices");
  assert.equal(movedField.notice, ITEM_CORRECT_ONLY_WORK_NOTE);
  assert.equal(movedField.options.every((option) => option.life === "work"), true);
  assert.deepEqual(movedField.options.map((option) => option.id), [7, 8]);

  const afterMove = stateNamed("Earlier versions after a move");
  const afterMoveView = await viewFor(afterMove.state);
  assert.equal(afterMoveView.project?.id, 7);
  const afterMoveReply = afterMove.replies["GET /api/records/352/history"];
  assert.ok(afterMoveReply && "status" in afterMoveReply && afterMoveReply.status === 200);
  const afterMoveSurface = itemHistorySurface({
    online: true,
    view: afterMoveView,
    open: true,
    history: afterMoveReply.body,
    projects: [
      { id: 6, name: "Kitchen" },
      { id: 7, name: "Garden room" },
    ],
    now: NOW,
  });
  assert.equal(afterMoveSurface.kind, "versions");
  if (afterMoveSurface.kind !== "versions") throw new Error("expected versions");
  assert.equal(afterMoveSurface.rows[1]?.projectLine, "In Kitchen then");
});

test("the checked states show the checked line after the reply and the server's refusal beside the actions", async () => {
  const done = stateNamed("Just marked as checked");
  const doneReply = done.replies["POST /api/records/324/checked"];
  assert.ok(doneReply && "status" in doneReply);
  assert.equal(doneReply.status, 200);
  const before = await getItem(idFor(done), fetchFn(done));
  const checked = await markItemChecked(idFor(done), fetchFn(done));
  const after = withCheckedReply(before, checked);
  const view = itemReaderView(after, NOW);
  assert.equal(view.checkedLine, ITEM_CHECKED_DONE_LINE);
  assert.equal(view.checkedLine, "Checked today");
  assert.equal(after.item.text, before.item.text);
  assert.equal(after.item.kind, before.item.kind);
  assert.deepEqual(after.project, before.project);

  const refused = stateNamed("Checked refused");
  const refusedReply = refused.replies["POST /api/records/325/checked"];
  assert.ok(refusedReply && "status" in refusedReply);
  assert.equal(refusedReply.status, 409);
  const words = (refusedReply.body as { error: string }).error;
  await assert.rejects(
    () => markItemChecked(idFor(refused), fetchFn(refused)),
    (error: unknown) =>
      error instanceof ApiError && error.status === 409 && error.message === plainReason(words),
  );
  const refusedSurface = checkedActionSurface({ online: true, item: {}, failure: words });
  assert.equal(refusedSurface.kind, "error");
  if (refusedSurface.kind !== "error") throw new Error("expected error");
  assert.equal(refusedSurface.reason, words);
});

test("the not-found reply is a plain 404 and every error reply has only error words", () => {
  const missing = stateNamed("Not found");
  const reply = missing.replies[itemKeyFor(missing)];
  assert.ok(reply && "status" in reply);
  assert.equal(reply.status, 404);
  assert.deepEqual(reply.body, { error: "no such record" });
  assert.equal(ITEM_READER_ERROR_TITLE, "Couldn't load the item");

  const failed = stateNamed("Couldn't load the item");
  const failedReply = failed.replies[itemKeyFor(failed)];
  assert.ok(failedReply && "status" in failedReply);
  assert.equal(failedReply.status, 500);
  assert.deepEqual(failedReply.body, { error: ITEM_READER_ERROR_REASON });

  const readable = stateNamed("A note");
  const itemReply = readable.replies[itemKeyFor(readable)];
  if (!itemReply || !("status" in itemReply)) throw new Error("expected a reply");
  assert.equal(itemReply.status, 200);
  assert.doesNotMatch(JSON.stringify(itemReply.body), /!/);
});

// An empty list, many items, signed out, something waiting for a yes and a very large number cannot happen on the item reader: it shows one item at a time, a missing number gives Not found, signing out leaves for the Sign in screen, and it has no approvals or counts.
test("the gallery covers every kind of state, one lead, unique names, the replies each screen asks for and a different picture for every state", () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "A long source");

  const kinds = new Set(Object.values(EXPECTED_KINDS));
  for (const kind of ["loading", "not-found", "one", "error", "offline"]) {
    assert.ok(kinds.has(kind), kind);
  }
  for (const special of [
    "A long source",
    "A superseded decision",
    "Replaces an old decision",
    "A confidential note",
    "A taken-back item",
    "Not found",
    "Three versions, closed",
    "Earlier versions open",
    "Earlier versions loading",
    "Earlier versions failed",
    "An old version",
    "Correcting a fact",
    "Correct, nothing changed",
    "Correction refused",
    "A promise",
    "A confidential correction",
    "Correct, another project chosen",
    "Earlier versions after a move",
    "Just marked as checked",
    "Checked refused",
  ]) {
    assert.ok(names.includes(special), special);
  }

  const failedReply = stateNamed("Couldn't load the item").replies[EXPECTED_REPLIES["Couldn't load the item"]];
  assert.ok(failedReply && "status" in failedReply && failedReply.status >= 400, "failure can be tried again");

  for (const state of states) {
    const expected = [EXPECTED_REPLIES[state.state]!, ...(EXTRA_REPLIES[state.state] ?? [])].sort();
    assert.deepEqual(Object.keys(state.replies).sort(), expected, state.state);
  }

  const pictures = states.map((state) => JSON.stringify(
    Object.entries(state.replies).sort(([a], [b]) => a.localeCompare(b)),
  ));
  assert.equal(new Set(pictures).size, states.length);
});

test("the entries draw the real reader and open the versions list and correction sheet", () => {
  const entries = readFileSync(fileURLToPath(new URL("../src/gallery/item-reader-entries.tsx", import.meta.url)), "utf8");
  assert.match(entries, /from "\.\.\/item-reader\.tsx"/);
  assert.match(entries, /<ItemReader\b/);
  assert.match(entries, /SyncOnline/);
  assert.match(entries, /requestAnimationFrame/);
  assert.match(entries, /querySelectorAll\("button"\)/);
  assert.match(entries, /Earlier versions/);
  assert.match(entries, /"Correct"/);
  assert.match(entries, /querySelector\("textarea"\)/);
  assert.match(entries, /"Save"/);
  assert.match(entries, /state\.openHistory/);
  assert.match(entries, /state\.correctText/);
  assert.match(entries, /state\.correctProjectId/);
  assert.match(entries, /state\.checked/);
  assert.match(entries, /Mark as checked/);
  assert.match(entries, /querySelector\("select"\)/);
  assert.match(entries, /setNativeSelectValue/);

  const component = readFileSync(fileURLToPath(new URL("../src/item-reader.tsx", import.meta.url)), "utf8");
  assert.match(component, /<Sheet\b/);
  assert.match(component, /max-w-reading/);
  assert.match(component, /openItem/);
  assert.match(component, /projectPageAddress\(project\.id\)/);
  assert.match(component, /ITEM_READER_PROJECT_LABEL/);
  assert.match(component, /title=\{project\.name\}/);
  assert.match(component, /ChevronRight/);
  assert.match(component, /surface\.view\.title/);
  assert.doesNotMatch(component, /<Tag>\{view\.kindWords\}<\/Tag>/);
  assert.match(component, /ITEM_READER_REPLACED_BY_LABEL/);
  assert.match(component, /ITEM_READER_REPLACES_LABEL/);
  assert.match(component, /<ErrorState[\s\S]*?onRetry=/);
  assert.match(component, /<CopyButton\b/);
  assert.match(component, /<WrongButton\b/);
  assert.match(component, /role="status" className="sr-only"/);
});

test("every made-up date is near the 20th of December 2026 and the words are plain British English", () => {
  const from = Date.parse("2026-12-14T00:00:00.000Z");
  const to = Date.parse("2026-12-27T00:00:00.000Z");
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

  const checkIso = (value: unknown, label: string) => {
    assert.equal(typeof value, "string", label);
    assert.match(String(value), iso, label);
    const time = Date.parse(String(value));
    assert.equal(Number.isFinite(time), true, label);
    assert.ok(time >= from && time <= to, `${label}: ${value}`);
  };
  const checkDay = (value: unknown, label: string) => {
    assert.equal(typeof value, "string", label);
    assert.match(String(value), dayPattern, label);
    const time = Date.parse(`${String(value)}T12:00:00.000Z`);
    assert.equal(Number.isFinite(time), true, label);
    assert.ok(time >= from && time <= to, `${label}: ${value}`);
  };

  interface CheckedItem {
    text: string;
    importedAt: string;
    validFrom: string;
    eventDate: string | null;
    validUntil: string | null;
    lastChecked: string | null;
    retractedAt: string | null;
    passage: string | null;
    source: { title: string; locator: string | null; importedAt: string };
  }

  const checkItem = (item: CheckedItem, label: string) => {
    checkIso(item.importedAt, `${label}: importedAt`);
    checkIso(item.validFrom, `${label}: validFrom`);
    checkIso(item.source.importedAt, `${label}: source importedAt`);
    if (item.eventDate !== null) checkDay(item.eventDate, `${label}: eventDate`);
    if (item.validUntil !== null) checkIso(item.validUntil, `${label}: validUntil`);
    if (item.lastChecked !== null) checkIso(item.lastChecked, `${label}: lastChecked`);
    if (item.retractedAt !== null) checkIso(item.retractedAt, `${label}: retractedAt`);
    assert.doesNotMatch(item.text, /!/, label);
    assert.doesNotMatch(item.source.title, /!/, label);
    assert.doesNotMatch(item.passage ?? "", /!/, label);
  };

  for (const state of states) {
    for (const [key, reply] of Object.entries(state.replies)) {
      if ("wait" in reply || "fail" in reply || reply.status >= 400) continue;
      const label = state.state;
      const value = reply.body as Record<string, unknown>;
      if (/^POST \/api\/records\/\d+\/checked$/.test(key)) {
        checkItem(value.item as CheckedItem, `${label}: checked item`);
        assert.doesNotMatch(JSON.stringify(value), /[$€]/, `${label}: money in pounds`);
        continue;
      }
      if (Array.isArray(value.projects)) {
        for (const project of value.projects) {
          const entry = project as { id?: unknown; name?: unknown; life?: unknown };
          assert.equal(typeof entry.id, "number", `${label}: project id`);
          assert.equal(typeof entry.name, "string", `${label}: project name`);
          assert.equal(entry.life === "work" || entry.life === "personal", true, `${label}: project life`);
          assert.doesNotMatch(String(entry.name), /!/, `${label}: project name`);
        }
        continue;
      }
      if (Array.isArray(value.history)) {
        for (const [index, entry] of value.history.entries()) {
          checkItem(entry as CheckedItem, `${label}: version ${index + 1}`);
        }
        assert.doesNotMatch(JSON.stringify(value), /[$€]/, `${label}: money in pounds`);
        continue;
      }
      const body = reply.body as {
        item: CheckedItem;
        project: { name: string } | null;
        source: { title: string; importedAt: string };
        supersedes: { text: string; importedAt: string } | null;
        supersededBy: { text: string; importedAt: string } | null;
      };
      checkItem(body.item, label);
      checkIso(body.source.importedAt, `${label}: top source importedAt`);
      for (const ref of [body.supersedes, body.supersededBy]) {
        if (ref !== null) checkIso(ref.importedAt, `${label}: ref importedAt`);
      }
      assert.doesNotMatch(body.project?.name ?? "", /!/, label);
      assert.doesNotMatch(JSON.stringify(body), /[$€]/, `${label}: money in pounds`);
    }
  }
});
