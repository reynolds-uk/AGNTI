// T66-35: sharing to AGNTI keeps the same kind and project as Add a note, and Don't keep leaves nothing behind.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ADDABLE_KINDS, recordKind } from "../src/kinds.ts";
import { CAPTURE_DUE_MISSING, captureRequestBody, checkCapture } from "../src/capture-model.ts";
import type { CaptureDraft } from "../src/capture-model.ts";
import {
  SHARE_DONT_KEEP_LABEL,
  SHARE_EMPTY_BODY,
  SHARE_EMPTY_TITLE,
  SHARE_LEAVE_PATH,
  SHARE_NOTHING_KEPT_LINE,
  SHARE_TITLE,
  shareDontKeep,
  shareKeptLine,
  shareRequestBody,
  shareStartDraft,
  shareState,
} from "../src/share-model.ts";

const NOW = new Date("2026-12-27T09:00:00.000Z");

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

function draft(over: Partial<CaptureDraft> = {}): CaptureDraft {
  return {
    text: "Order the grey kitchen tiles.",
    kind: "note",
    projectId: null,
    projectName: "",
    due: "",
    ...over,
  };
}

test("the share screen starts as a note first with the last project used", () => {
  const ready = shareState({ text: "  Ring the joiner.  ", url: "https://example.test/page" });
  const start = shareStartDraft(ready, { id: 3, name: "Kitchen refit" });
  assert.deepEqual(start, {
    text: "Ring the joiner.",
    kind: "note",
    projectId: 3,
    projectName: "Kitchen refit",
    due: "",
  });
  assert.deepEqual(draft().kind, ADDABLE_KINDS[0]?.value);

  const noProject = shareStartDraft(ready, null);
  assert.equal(noProject.kind, "note");
  assert.equal(noProject.projectId, null);
  assert.equal(noProject.text, "Ring the joiner.");

  const empty = shareStartDraft({ kind: "empty", title: SHARE_EMPTY_TITLE, body: SHARE_EMPTY_BODY });
  assert.equal(empty.text, "");
  assert.equal(empty.kind, "note");
});

test("the share request carries the same kind and project as Add a note", () => {
  const note = shareRequestBody(draft({ text: "  The tiles are in stock.  ", kind: "note" }), NOW);
  assert.equal(note.ok, true);
  if (note.ok) {
    assert.deepEqual(note.request, { text: "The tiles are in stock.", kind: "note" });
    assert.equal("projectId" in note.request, false);
  }

  const decision = shareRequestBody(draft({
    text: "Use the grey tiles.",
    kind: "decision",
    projectId: 3,
    projectName: "Kitchen refit",
  }), NOW);
  assert.equal(decision.ok, true);
  if (decision.ok) {
    assert.deepEqual(decision.request, {
      text: "Use the grey tiles.",
      kind: "decision",
      projectId: 3,
    });
    assert.deepEqual(decision.body, {
      text: "Use the grey tiles.",
      kind: "decision",
      projectId: 3,
      projectName: "Kitchen refit",
    });
  }

  const fact = shareRequestBody(draft({
    text: "The stopcock is under the sink.",
    kind: "fact",
  }), NOW);
  assert.equal(fact.ok, true);
  if (fact.ok) assert.equal(fact.request.kind, "fact");

  const promise = shareRequestBody(draft({
    text: "Send the quote.",
    kind: "promise",
    due: "2026-12-31",
    projectId: 7,
    projectName: "Half-term week",
  }), NOW);
  assert.equal(promise.ok, true);
  if (promise.ok) {
    assert.equal(promise.request.kind, "commitment");
    assert.equal(promise.request.projectId, 7);
    assert.equal(promise.request.text, "Send the quote. By the 31st");
  }
});

test("the share request is exactly the one Add a note sends", () => {
  for (const item of ADDABLE_KINDS) {
    const input = draft({
      text: "A shared item.",
      kind: item.value,
      due: item.value === "promise" ? "2026-12-31" : "",
      projectId: 3,
      projectName: "Kitchen refit",
    });
    const shared = shareRequestBody(input, NOW);
    const captured = checkCapture(input, NOW);
    assert.equal(shared.ok, true, item.value);
    assert.equal(captured.ok, true, item.value);
    if (shared.ok && captured.ok) {
      assert.equal(shared.request.kind, item.record);
      assert.equal(shared.request.kind, recordKind(item.value));
      assert.deepEqual(shared.request, captureRequestBody(captured.body));
    }
  }
});

test("the shared draft is refused like Add a note when text is missing or a promise has no due day", () => {
  const blank = shareRequestBody(draft({ text: "   " }), NOW);
  assert.equal(blank.ok, false);
  const missingDue = shareRequestBody(draft({ text: "Send the quote.", kind: "promise" }), NOW);
  assert.deepEqual(missingDue, { ok: false, errors: { due: CAPTURE_DUE_MISSING } });
});

test("Don't keep leaves without saving and says nothing was kept", () => {
  const left = shareDontKeep();
  assert.deepEqual(left, {
    kept: false,
    line: SHARE_NOTHING_KEPT_LINE,
    path: SHARE_LEAVE_PATH,
  });
  assert.equal(left.line, "Nothing was kept");
  assert.equal(left.path, "/today");
  assert.equal(SHARE_DONT_KEEP_LABEL, "Don't keep");
});

test("the kept line is plain sentence case with the kind and project", () => {
  assert.equal(shareKeptLine("note", ""), "Kept as a note in your record");
  assert.equal(shareKeptLine("decision", "Kitchen refit"), "Kept as a decision in Kitchen refit");
  assert.equal(shareKeptLine("commitment", "  Half-term week  "), "Kept as a promise in Half-term week");
  assert.equal(shareKeptLine("fact", null), "Kept as a fact in your record");
  assert.doesNotMatch(shareKeptLine("note", ""), /!/);
});

test("the share screen uses the one kind control, the project choice, wide Keep and quiet Don't keep", () => {
  const component = source("share-note.tsx");
  assert.match(component, /from "\.\/capture\.tsx"/);
  assert.match(component, /saveCaptureBody/);
  assert.match(component, /from "\.\/kinds\.ts"/);
  assert.match(component, /ADDABLE_KINDS/);
  assert.match(component, /<Segmented[\s\S]*?label=\{CAPTURE_KIND_LABEL\}[\s\S]*?options=\{\[\.\.\.ADDABLE_KINDS\]\}/);
  assert.match(component, /<select[\s\S]*?CAPTURE_NO_PROJECT_LABEL/);
  assert.match(component, /shareRequestBody\(draft\)/);
  assert.match(component, /<Button type="submit" look="primary" wide/);
  assert.match(component, /look="quiet"\s+wide/);
  assert.match(component, /SHARE_DONT_KEEP_LABEL/);
  assert.match(component, /SHARE_UNDO_LABEL/);
  assert.match(component, /SHARE_OPEN_ITEM_LABEL/);
  assert.match(component, /From <span className="break-all">\{state\.source\}<\/span>/);
  assert.doesNotMatch(component, /api\.save\(checked\.text, "note"\)/);
  assert.match(source("capture.tsx"), /export async function saveCaptureBody/);
  const app = source("App.tsx");
  assert.match(app, /shareDontKeep/);
  assert.match(app, /onDontKeep=\{dontKeepShared\}/);
  assert.match(app, /onOpenItem=\{openSharedItem\}/);
  assert.match(app, /<ShareNote\s+state=\{frame\.content\.state\}/);
  assert.equal(SHARE_TITLE, "Share to AGNTI");
});
