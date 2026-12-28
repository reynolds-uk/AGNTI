import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drafts, projects, states } from "../src/gallery/capture-data.ts";
import {
  CAPTURE_CHECK_TITLE,
  CAPTURE_DUE_MISSING,
  CAPTURE_EMPTY_TITLE,
  CAPTURE_ERROR_REASON,
  CAPTURE_ERROR_TITLE,
  CAPTURE_OFFLINE_BODY,
  CAPTURE_OFFLINE_TITLE,
  CAPTURE_SAVING_LABEL,
  CAPTURE_TEXT_LIMIT,
  CAPTURE_TEXT_TOO_LONG,
  captureSurface,
  checkCapture,
  parseCaptureDue,
  savedToLine,
} from "../src/capture-model.ts";
import type { CaptureSurfaceState } from "../src/capture-model.ts";

type GalleryState = (typeof states)[number];

const NOW = new Date("2026-12-20T10:00:00.000Z");

const STATE_NAMES = [
  "Empty",
  "Typing a decision",
  "Typing a promise with a due day",
  "Promise without a due day",
  "Note past the limit",
  "Saving",
  "Saved with Undo",
  "Saved to your record",
  "Long project name",
  "Refused",
  "Offline",
];

const EXPECTED_KINDS: Record<string, CaptureSurfaceState["kind"]> = {
  Empty: "empty",
  "Typing a decision": "ready",
  "Typing a promise with a due day": "ready",
  "Promise without a due day": "check",
  "Note past the limit": "check",
  Saving: "loading",
  "Saved with Undo": "saved",
  "Saved to your record": "saved",
  "Long project name": "saved",
  Refused: "error",
  Offline: "offline",
};

const EXPECTED_UNDO: Record<string, string> = {
  "Saved with Undo": "POST /api/records/43/undo",
  "Saved to your record": "POST /api/records/44/undo",
  "Long project name": "POST /api/records/45/undo",
};

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing capture gallery state: ${name}`);
  return found;
}

function exactKeys(value: unknown, expected: string[], label: string): void {
  assert.ok(typeof value === "object" && value !== null && !Array.isArray(value), label);
  assert.deepEqual(Object.keys(value as Record<string, unknown>).sort(), [...expected].sort(), label);
}

function surfaceFor(state: GalleryState): CaptureSurfaceState {
  const draft = drafts[state.state];
  if (!draft) throw new Error(`missing draft: ${state.state}`);
  const online = !Object.values(state.replies).some((reply) => "fail" in reply);
  if (!online) return captureSurface({ online: false, draft, now: NOW });
  if (draft.text.trim() === "") return captureSurface({ online: true, draft, now: NOW });
  if (!checkCapture(draft, NOW).ok) return captureSurface({ online: true, draft, now: NOW });
  const reply = state.replies["POST /api/records"];
  if (!reply || "fail" in reply) return captureSurface({ online: false, draft, now: NOW });
  if ("wait" in reply) return captureSurface({ online: true, draft, saving: true, now: NOW });
  if (reply.status >= 400) {
    return captureSurface({
      online: true,
      draft,
      failure: (reply.body as { error: string }).error,
      now: NOW,
    });
  }
  const hasUndo = Object.keys(state.replies).some((key) => /^POST \/api\/records\/\d+\/undo$/.test(key));
  if (hasUndo) {
    const body = reply.body as { item: { id: number } };
    return captureSurface({
      online: true,
      draft,
      saved: { id: body.item.id, projectName: draft.projectName, undo: true },
      now: NOW,
    });
  }
  return captureSurface({ online: true, draft, now: NOW });
}

test("the gallery lists the Add a note sheet in every named state with plain notes", () => {
  assert.deepEqual(states.map((state) => state.state), STATE_NAMES);
  assert.equal(states.every((state) => state.surface === "Add a note"), true);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    assert.ok(Object.hasOwn(drafts, state.state), state.state);
    assert.ok(state.replies["GET /api/projects"], state.state);
    assert.ok(state.replies["POST /api/records"], state.state);
  }
});

test("the made-up project and note replies have the fields their readers need", () => {
  assert.equal(projects.length > 0, true);
  for (const project of projects) {
    assert.equal(typeof project.id, "number", project.name);
    assert.equal(typeof project.name, "string", project.name);
    assert.ok(project.life === "work" || project.life === "personal", project.name);
  }
  for (const state of states) {
    const projectReply = state.replies["GET /api/projects"];
    if (projectReply && !("fail" in projectReply)) {
      assert.equal("wait" in projectReply, false, state.state);
      assert.equal(projectReply.status, 200, state.state);
      exactKeys(projectReply.body, ["projects"], state.state);
      assert.ok(Array.isArray((projectReply.body as { projects: unknown[] }).projects), state.state);
    }
    const reply = state.replies["POST /api/records"];
    if (!reply || "fail" in reply || "wait" in reply) continue;
    assert.equal(typeof reply.status, "number", state.state);
    if (reply.status >= 400) {
      exactKeys(reply.body, ["error"], state.state);
      const reason = (reply.body as { error: unknown }).error;
      assert.equal(typeof reason, "string", state.state);
      assert.ok(typeof reason === "string" && reason.length > 0, state.state);
      assert.doesNotMatch(String(reason), /!/, state.state);
      continue;
    }
    assert.equal(reply.status, 201, state.state);
    exactKeys(reply.body, ["item", "undoUntil"], state.state);
    const body = reply.body as { item: Record<string, unknown>; undoUntil: unknown };
    assert.ok(Number.isFinite(Date.parse(String(body.undoUntil))), state.state);
    exactKeys(body.item, [
      "id", "kind", "text", "origin", "passage", "importedAt", "retractedAt", "source",
    ], state.state);
    assert.equal(typeof body.item.id, "number", state.state);
    assert.ok(["note", "decision", "commitment"].includes(String(body.item.kind)), state.state);
    assert.equal(body.item.origin, "said", state.state);
    assert.equal(body.item.passage, null, state.state);
    assert.equal(body.item.retractedAt, null, state.state);
    assert.ok(Number.isFinite(Date.parse(String(body.item.importedAt))), state.state);
    exactKeys(body.item.source, ["title", "locator", "kind"], state.state);
  }
  for (const [name, key] of Object.entries(EXPECTED_UNDO)) {
    const undoReply = stateNamed(name).replies[key];
    assert.ok(undoReply && !("fail" in undoReply) && !("wait" in undoReply), name);
    if (undoReply && !("fail" in undoReply) && !("wait" in undoReply)) {
      assert.equal(undoReply.status, 200, name);
      assert.deepEqual(undoReply.body, { undone: true }, name);
    }
  }
});

test("each draft checks and reaches the state it is named for", () => {
  for (const state of states) {
    const surface = surfaceFor(state);
    assert.equal(surface.kind, EXPECTED_KINDS[state.state], state.state);
  }

  const empty = surfaceFor(stateNamed("Empty"));
  assert.equal(empty.kind, "empty");
  if (empty.kind === "empty") {
    assert.equal(empty.title, CAPTURE_EMPTY_TITLE);
    assert.equal(drafts.Empty.text, "");
  }

  const decision = drafts["Typing a decision"];
  assert.equal(decision.kind, "decision");
  const decisionCheck = checkCapture(decision, NOW);
  assert.equal(decisionCheck.ok, true);
  if (decisionCheck.ok) assert.equal(decisionCheck.body.kind, "decision");
  const decisionSurface = surfaceFor(stateNamed("Typing a decision"));
  assert.equal(decisionSurface.kind, "ready");
  if (decisionSurface.kind === "ready") assert.equal(decisionSurface.dueLine, null);

  const promise = drafts["Typing a promise with a due day"];
  assert.equal(promise.kind, "promise");
  assert.ok(parseCaptureDue(promise.due) !== null);
  const checked = checkCapture(promise, NOW);
  assert.equal(checked.ok, true);
  if (checked.ok) {
    assert.equal(checked.body.kind, "commitment");
    assert.match(checked.body.text, /by /);
  }
  const promiseSurface = surfaceFor(stateNamed("Typing a promise with a due day"));
  assert.equal(promiseSurface.kind, "ready");
  if (promiseSurface.kind === "ready") {
    assert.match(promiseSurface.dueLine ?? "", /^Due /);
    assert.equal(promiseSurface.dueLine, "Due the 23rd");
  }

  const missingDue = drafts["Promise without a due day"];
  assert.equal(missingDue.kind, "promise");
  assert.equal(parseCaptureDue(missingDue.due), null);
  const missingCheck = checkCapture(missingDue, NOW);
  assert.equal(missingCheck.ok, false);
  if (!missingCheck.ok) assert.equal(missingCheck.errors.due, CAPTURE_DUE_MISSING);
  const missingSurface = surfaceFor(stateNamed("Promise without a due day"));
  assert.equal(missingSurface.kind, "check");
  if (missingSurface.kind === "check") {
    assert.equal(missingSurface.title, CAPTURE_CHECK_TITLE);
    assert.equal(missingSurface.reason, CAPTURE_DUE_MISSING);
    assert.equal(missingSurface.errors.due, CAPTURE_DUE_MISSING);
  }

  const tooLong = drafts["Note past the limit"];
  assert.ok(tooLong.text.length > CAPTURE_TEXT_LIMIT);
  const tooLongCheck = checkCapture(tooLong, NOW);
  assert.equal(tooLongCheck.ok, false);
  if (!tooLongCheck.ok) assert.equal(tooLongCheck.errors.text, CAPTURE_TEXT_TOO_LONG);
  const tooLongSurface = surfaceFor(stateNamed("Note past the limit"));
  assert.equal(tooLongSurface.kind, "check");
  if (tooLongSurface.kind === "check") {
    assert.equal(tooLongSurface.title, CAPTURE_CHECK_TITLE);
    assert.equal(tooLongSurface.reason, CAPTURE_TEXT_TOO_LONG);
    assert.equal(tooLongSurface.errors.text, CAPTURE_TEXT_TOO_LONG);
  }

  const saving = surfaceFor(stateNamed("Saving"));
  assert.equal(saving.kind, "loading");
  if (saving.kind === "loading") assert.equal(saving.label, CAPTURE_SAVING_LABEL);

  const saved = surfaceFor(stateNamed("Saved with Undo"));
  assert.equal(saved.kind, "saved");
  if (saved.kind === "saved") {
    assert.equal(saved.line, savedToLine(drafts["Saved with Undo"].projectName));
    assert.equal(saved.undo, true);
    assert.match(saved.line, /^Saved to Kitchen refit$/);
  }

  const savedNoProject = surfaceFor(stateNamed("Saved to your record"));
  assert.equal(savedNoProject.kind, "saved");
  if (savedNoProject.kind === "saved") {
    assert.equal(drafts["Saved to your record"].projectId, null);
    assert.equal(savedNoProject.line, "Saved to your record");
    assert.equal(savedNoProject.projectName, "");
    assert.equal(savedNoProject.undo, true);
  }

  const longName = surfaceFor(stateNamed("Long project name"));
  assert.equal(longName.kind, "saved");
  if (longName.kind === "saved") {
    assert.ok(longName.projectName.length > 60, "the project name must be long enough to wrap");
    assert.equal(longName.line, savedToLine(longName.projectName));
    assert.equal(longName.undo, true);
  }

  const refused = surfaceFor(stateNamed("Refused"));
  assert.equal(refused.kind, "error");
  if (refused.kind === "error") {
    assert.equal(refused.title, CAPTURE_ERROR_TITLE);
    assert.equal(refused.reason, CAPTURE_ERROR_REASON);
  }
  assert.equal(checkCapture(drafts.Refused, NOW).ok, true, "the refused note can be tried again");

  const offline = surfaceFor(stateNamed("Offline"));
  assert.equal(offline.kind, "offline");
  if (offline.kind === "offline") {
    assert.equal(offline.title, CAPTURE_OFFLINE_TITLE);
    assert.equal(offline.body, CAPTURE_OFFLINE_BODY);
    assert.equal(offline.draft.text, drafts.Offline.text);
  }
});

// One item, many items, nothing found, signed out and something waiting for a yes cannot happen here: the sheet edits one note at a time, has no list, search or approvals, and signing out leaves for the Sign in surface.
test("the gallery covers every kind of state, one lead, unique names, the replies each screen asks for and a different picture for every state", () => {
  const names = states.map((state) => state.state);
  assert.equal(new Set(names).size, names.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "Saved with Undo");

  const kinds = new Set(Object.values(EXPECTED_KINDS));
  for (const kind of ["loading", "empty", "error", "offline"]) {
    assert.ok(kinds.has(kind as CaptureSurfaceState["kind"]), kind);
  }
  for (const special of [
    "Typing a decision",
    "Typing a promise with a due day",
    "Promise without a due day",
    "Note past the limit",
    "Saved with Undo",
    "Saved to your record",
    "Long project name",
  ]) {
    assert.ok(names.includes(special), special);
  }

  for (const state of states) {
    const undoKey = EXPECTED_UNDO[state.state];
    const expected = ["GET /api/projects", "POST /api/records"];
    if (undoKey) expected.push(undoKey);
    assert.deepEqual(Object.keys(state.replies).sort(), expected.sort(), state.state);
  }

  for (const state of states) {
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    const surface = surfaceFor(state);
    assert.equal(surface.kind, EXPECTED_KINDS[state.state], state.state);
  }

  const pictures = states.map((state) => JSON.stringify({
    replies: Object.entries(state.replies)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, reply]) => [key, "status" in reply ? [reply.status, reply.body] : reply]),
    draft: drafts[state.state],
  }));
  assert.equal(new Set(pictures).size, states.length);
});

test("the gallery entries draw the real capture sheet and the data stays its own", () => {
  const entriesPath = fileURLToPath(new URL("../src/gallery/capture-entries.tsx", import.meta.url));
  const entries = readFileSync(entriesPath, "utf8");
  assert.match(entries, /export const entries/);
  assert.match(entries, /from "\.\.\/capture\.tsx"/);
  assert.match(entries, /<CaptureSheet/);
  assert.match(entries, /initialDraft=\{drafts\[state\.state\]/);
  assert.match(entries, /<SyncOnline online=\{isOnline\(state\)\}/);
  assert.match(entries, /"Saved to your record"/);
  assert.match(entries, /"Long project name"/);
  assert.equal(typeof drafts["Saved with Undo"], "object");

  const dataPath = fileURLToPath(new URL("../src/gallery/capture-data.ts", import.meta.url));
  const data = readFileSync(dataPath, "utf8");
  assert.match(data, /from "\.\.\/capture-model\.ts"/);
  assert.doesNotMatch(data, /from "\.\/(?!capture-data\.ts)[a-z-]+-data\.ts"/);
});

test("the sheet and frame carry the two-tap controls, draft saving and ten-second undo", () => {
  const sheetPath = fileURLToPath(new URL("../src/capture.tsx", import.meta.url));
  const sheet = readFileSync(sheetPath, "utf8");
  assert.match(sheet, /<Sheet\b/);
  assert.match(sheet, /title=\{CAPTURE_TITLE\}/);
  assert.match(sheet, /event\.metaKey \|\| event\.ctrlKey/);
  assert.match(sheet, /CAPTURE_UNDO_MS/);
  assert.match(sheet, /saveCaptureDraft/);
  assert.match(sheet, /api\.save\(/);
  assert.match(sheet, /api\.undo\(/);
  assert.match(sheet, /look="primary"/);

  const appPath = fileURLToPath(new URL("../src/App.tsx", import.meta.url));
  const app = readFileSync(appPath, "utf8");
  assert.match(app, /from "\.\/capture\.tsx"/);
  assert.match(app, /frame\.header\.addNote\.label/);
  assert.match(app, /<ScreenGuard[^>]*>\s*<CaptureSheet\b/);
});

test("every made-up date is an ISO string near the 20th of December 2026 and the words are plain British English", () => {
  const from = Date.parse("2026-12-14T00:00:00.000Z");
  const to = Date.parse("2026-12-27T00:00:00.000Z");
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const inside = (value: string, label: string) => {
    const time = Date.parse(value);
    assert.equal(Number.isFinite(time), true, label);
    assert.ok(time >= from && time <= to, label);
  };
  for (const state of states) {
    const draft = drafts[state.state];
    assert.doesNotMatch(draft.text, /!/, state.state);
    assert.doesNotMatch(draft.projectName, /!/, state.state);
    if (draft.due !== "") {
      assert.match(draft.due, day, state.state);
      inside(`${draft.due}T00:00:00.000Z`, `${state.state}: due`);
    }
    const reply = state.replies["POST /api/records"];
    if (!reply || "fail" in reply || "wait" in reply || reply.status >= 400) continue;
    const body = reply.body as {
      item: { importedAt: string; text: string; source: { title: string } };
      undoUntil: string;
    };
    assert.match(body.item.importedAt, iso, state.state);
    inside(body.item.importedAt, `${state.state}: importedAt`);
    assert.match(body.undoUntil, iso, state.state);
    inside(body.undoUntil, `${state.state}: undoUntil`);
    assert.doesNotMatch(body.item.text, /!/, state.state);
    assert.doesNotMatch(body.item.source.title, /!/, state.state);
  }
  for (const project of projects) assert.doesNotMatch(project.name, /!/, project.name);
});
