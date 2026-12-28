import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { drafts, projects, states } from "../src/gallery/capture-data.ts";
import {
  CAPTURE_EMPTY_TITLE,
  CAPTURE_ERROR_TITLE,
  CAPTURE_OFFLINE_BODY,
  CAPTURE_OFFLINE_TITLE,
  CAPTURE_SAVING_LABEL,
  captureSurface,
  checkCapture,
  parseCaptureDue,
  savedToLine,
} from "../src/capture-model.ts";
import type { CaptureSurfaceState } from "../src/capture-model.ts";

type GalleryState = (typeof states)[number];
type Reply = GalleryState["replies"][string];

const REQUIRED_STATES = [
  "Empty",
  "Typing a promise with a due day",
  "Saving",
  "Saved with Undo",
  "Refused",
  "Offline",
];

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
  if (state.state === "Empty" || state.state === "Typing a promise with a due day") {
    return captureSurface({ online: true, draft });
  }
  const reply = state.replies["POST /api/records"];
  if (!reply || "fail" in reply) return captureSurface({ online: false, draft });
  if ("wait" in reply) return captureSurface({ online: true, draft, saving: true });
  if (reply.status >= 400) {
    return captureSurface({
      online: true,
      draft,
      failure: (reply.body as { error: string }).error,
    });
  }
  const body = reply.body as { item: { id: number } };
  return captureSurface({
    online: true,
    draft,
    saved: { id: body.item.id, projectName: draft.projectName, undo: true },
  });
}

test("the gallery lists the Add a note sheet in its six named states with plain notes", () => {
  assert.deepEqual(states.map((state) => state.state), REQUIRED_STATES);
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
  const undoReply = stateNamed("Saved with Undo").replies["POST /api/records/43/undo"];
  assert.ok(undoReply && !("fail" in undoReply) && !("wait" in undoReply));
  if (undoReply && !("fail" in undoReply) && !("wait" in undoReply)) {
    assert.equal(undoReply.status, 200);
    assert.deepEqual(undoReply.body, { undone: true });
  }
});

test("each draft checks and reaches the state it is named for", () => {
  const expected: Record<string, CaptureSurfaceState["kind"]> = {
    Empty: "empty",
    "Typing a promise with a due day": "ready",
    Saving: "loading",
    "Saved with Undo": "saved",
    Refused: "error",
    Offline: "offline",
  };
  for (const state of states) {
    const surface = surfaceFor(state);
    assert.equal(surface.kind, expected[state.state], state.state);
  }

  const emptyDraft = drafts.Empty;
  assert.equal(emptyDraft.text, "");
  const promise = drafts["Typing a promise with a due day"];
  assert.equal(promise.kind, "promise");
  assert.ok(parseCaptureDue(promise.due) !== null);
  const checked = checkCapture(promise, new Date());
  assert.equal(checked.ok, true);
  if (checked.ok) {
    assert.equal(checked.body.kind, "commitment");
    assert.match(checked.body.text, /by /);
  }
  const promiseSurface = surfaceFor(stateNamed("Typing a promise with a due day"));
  assert.equal(promiseSurface.kind, "ready");
  if (promiseSurface.kind === "ready") {
    assert.match(promiseSurface.dueLine ?? "", /^Due /);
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

  const refused = surfaceFor(stateNamed("Refused"));
  assert.equal(refused.kind, "error");
  if (refused.kind === "error") assert.equal(refused.title, CAPTURE_ERROR_TITLE);

  const offline = surfaceFor(stateNamed("Offline"));
  assert.equal(offline.kind, "offline");
  if (offline.kind === "offline") {
    assert.equal(offline.title, CAPTURE_OFFLINE_TITLE);
    assert.equal(offline.body, CAPTURE_OFFLINE_BODY);
    assert.equal(offline.draft.text, drafts.Offline.text);
  }

  const empty = surfaceFor(stateNamed("Empty"));
  assert.equal(empty.kind, "empty");
  if (empty.kind === "empty") assert.equal(empty.title, CAPTURE_EMPTY_TITLE);
});

test("the gallery entries draw the real capture sheet and the data stays its own", () => {
  const entriesPath = fileURLToPath(new URL("../src/gallery/capture-entries.tsx", import.meta.url));
  const entries = readFileSync(entriesPath, "utf8");
  assert.match(entries, /export const entries/);
  assert.match(entries, /from "\.\.\/capture\.tsx"/);
  assert.match(entries, /<CaptureSheet/);
  assert.match(entries, /initialDraft=\{drafts\[state\.state\]/);
  assert.match(entries, /<SyncOnline online=\{isOnline\(state\)\}/);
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
