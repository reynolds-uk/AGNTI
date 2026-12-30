import test from "node:test";
import assert from "node:assert/strict";
import {
  CAPTURE_DUE_MISSING,
  CAPTURE_EMPTY_TITLE,
  CAPTURE_ERROR_REASON,
  CAPTURE_ERROR_TITLE,
  CAPTURE_OFFLINE_BODY,
  CAPTURE_OFFLINE_TITLE,
  CAPTURE_OFFLINE_WHY,
  CAPTURE_SAVING_LABEL,
  CAPTURE_SAVING_WHY,
  CAPTURE_TEXT_EMPTY,
  CAPTURE_TEXT_LIMIT,
  CAPTURE_TEXT_TOO_LONG,
  CAPTURE_TITLE,
  captureAnnouncement,
  captureDueLine,
  captureProjects,
  captureRecordText,
  captureRequestBody,
  captureStartDraft,
  captureSurface,
  captureTextRows,
  checkCapture,
  clearCaptureDraft,
  emptyCaptureDraft,
  loadCaptureDraft,
  loadLastProject,
  normalizeCaptureDraft,
  parseCaptureDue,
  saveCaptureDraft,
  saveLastProject,
  savedToLine,
} from "../src/capture-model.ts";
import type { CaptureDraft } from "../src/capture-model.ts";

const NOW = new Date(2026, 11, 25, 10, 0);

function draft(over: Partial<CaptureDraft> = {}): CaptureDraft {
  return {
    text: "Ring the joiner about the worktop template",
    kind: "note",
    projectId: 3,
    projectName: "Kitchen refit",
    due: "",
    ...over,
  };
}

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem(key: string): string | null {
      return items.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      items.set(key, value);
    },
    removeItem(key: string): void {
      items.delete(key);
    },
  };
}

test("the draft starts as a note on the chosen project and checks each kind plainly", () => {
  const blank = emptyCaptureDraft({ id: 3, name: "Kitchen refit" });
  assert.deepEqual(blank, {
    text: "",
    kind: "note",
    projectId: 3,
    projectName: "Kitchen refit",
    due: "",
  });
  assert.deepEqual(checkCapture(blank), { ok: false, errors: { text: CAPTURE_TEXT_EMPTY } });

  const note = checkCapture(draft({ text: "  The tiles are in stock.  " }));
  assert.equal(note.ok, true);
  if (note.ok) {
    assert.deepEqual(note.body, {
      text: "The tiles are in stock.",
      kind: "note",
      projectId: 3,
      projectName: "Kitchen refit",
    });
  }

  const decision = checkCapture(draft({ kind: "decision", text: "Use cedar cladding." }));
  assert.equal(decision.ok, true);
  if (decision.ok) assert.equal(decision.body.kind, "decision");

  const fact = checkCapture(draft({ kind: "fact", text: "The stopcock is under the sink." }));
  assert.equal(fact.ok, true);
  if (fact.ok) {
    assert.deepEqual(fact.body, {
      text: "The stopcock is under the sink.",
      kind: "fact",
      projectId: 3,
      projectName: "Kitchen refit",
    });
  }

  const missing = checkCapture(draft({ kind: "promise" }));
  assert.deepEqual(missing, { ok: false, errors: { due: CAPTURE_DUE_MISSING } });
  // Fault: "Call her today" was refused until the same day was picked again below it.
  const said = checkCapture(draft({ kind: "promise", text: "Call the glazier today" }), NOW);
  assert.equal(said.ok && said.body.text, "Call the glazier today", "words that name their day need no other");
  for (const bad of ["", "2026-02-30", "31-12-2026", "tomorrow", "2026-13-01"]) {
    assert.equal(parseCaptureDue(bad), null, bad);
  }
  assert.equal(parseCaptureDue("2026-12-31")?.key, "2026-12-31");

  const promise = checkCapture(draft({ kind: "promise", text: "Send the quote.", due: "2026-12-31" }), NOW);
  assert.equal(promise.ok, true);
  if (promise.ok) {
    assert.equal(promise.body.kind, "commitment");
    assert.equal(promise.body.text, "Send the quote. By the 31st");
  }

  const tooLong = checkCapture(draft({ text: "a".repeat(CAPTURE_TEXT_LIMIT + 1) }));
  assert.deepEqual(tooLong, { ok: false, errors: { text: CAPTURE_TEXT_TOO_LONG } });
});

test("due days and long text are shown in plain words and safe shapes", () => {
  assert.equal(captureDueLine("2026-12-31", NOW), "Due the 31st");
  assert.equal(captureDueLine("2027-01-05", NOW), "Due 5th January");
  assert.equal(captureDueLine("2026-02-30", NOW), null);
  assert.equal(captureDueLine(null), null);

  assert.equal(
    captureRecordText(draft({ kind: "promise", text: "Book the scaffold", due: "2026-12-31" }), NOW),
    "Book the scaffold, by the 31st",
  );
  assert.equal(captureRecordText(draft({ text: "  Plain note  " }), NOW), "Plain note");
  assert.equal(captureRecordText(draft({ kind: "promise", due: "" }), NOW), "Ring the joiner about the worktop template");

  assert.equal(captureTextRows(""), 3);
  assert.equal(captureTextRows("One line"), 3);
  assert.equal(captureTextRows("a".repeat(220)), 5);
  assert.equal(captureTextRows("line\n".repeat(20)), 12);
  assert.equal(captureTextRows(null), 3);

  assert.deepEqual(normalizeCaptureDraft(null), emptyCaptureDraft(null));
  assert.deepEqual(normalizeCaptureDraft({
    text: 42,
    kind: "fact",
    projectId: -2,
    projectName: "Ignored",
    due: null,
  }), { ...emptyCaptureDraft(null), kind: "fact" });
  assert.deepEqual(normalizeCaptureDraft({
    text: "Kept",
    kind: "commitment",
    projectId: 3,
    projectName: "Kitchen refit",
    due: "",
  }), { text: "Kept", kind: "note", projectId: 3, projectName: "Kitchen refit", due: "" });
});

test("the sheet states follow online, saving, saved, refused, empty and ready", () => {
  const filled = draft({ kind: "promise", text: "Ring the joiner", due: "2026-12-31" });

  const offline = captureSurface({ online: false, draft: filled, saving: true, saved: { id: 1, projectName: "Kitchen refit", undo: true } });
  assert.equal(offline.kind, "offline");
  if (offline.kind === "offline") {
    assert.equal(offline.title, CAPTURE_OFFLINE_TITLE);
    assert.equal(offline.body, CAPTURE_OFFLINE_BODY);
    assert.equal(offline.why, CAPTURE_OFFLINE_WHY);
    assert.equal(offline.draft.text, "Ring the joiner");
  }
  assert.equal(captureAnnouncement(offline), "You're offline.");

  const saving = captureSurface({ online: true, draft: filled, saving: true });
  assert.deepEqual(saving, {
    kind: "loading",
    label: CAPTURE_SAVING_LABEL,
    why: CAPTURE_SAVING_WHY,
    draft: filled,
  });
  assert.equal(captureAnnouncement(saving), CAPTURE_SAVING_LABEL);

  const saved = captureSurface({
    online: true,
    draft: filled,
    saved: { id: 9, projectName: "Kitchen refit", undo: true },
  });
  assert.deepEqual(saved, {
    kind: "saved",
    line: "Saved to Kitchen refit",
    undo: true,
    projectName: "Kitchen refit",
  });
  assert.equal(captureAnnouncement(saved), "Saved to Kitchen refit");

  const refused = captureSurface({ online: true, draft: filled, failure: "The note could not be saved. Try again." });
  assert.equal(refused.kind, "error");
  if (refused.kind === "error") {
    assert.equal(refused.title, CAPTURE_ERROR_TITLE);
    assert.equal(refused.reason, "The note could not be saved. Try again.");
  }
  const blankFailure = captureSurface({ online: true, draft: filled, failure: "  " });
  assert.equal(blankFailure.kind, "error");
  if (blankFailure.kind === "error") assert.equal(blankFailure.reason, CAPTURE_ERROR_REASON);

  const empty = captureSurface({ online: true, draft: draft({ text: "   " }) });
  assert.equal(empty.kind, "empty");
  if (empty.kind === "empty") assert.equal(empty.title, CAPTURE_EMPTY_TITLE);

  const missingDue = captureSurface({ online: true, draft: draft({ kind: "promise", due: "" }) });
  assert.equal(missingDue.kind, "check");
  if (missingDue.kind === "check") assert.equal(missingDue.errors.due, CAPTURE_DUE_MISSING);

  const ready = captureSurface({ online: true, draft: filled, now: NOW });
  assert.equal(ready.kind, "ready");
  if (ready.kind === "ready") {
    assert.equal(ready.title, CAPTURE_TITLE);
    assert.equal(ready.dueLine, "Due the 31st");
    assert.equal(ready.body.kind, "commitment");
    assert.match(ready.body.text, /by the 31st$/);
  }
  assert.equal(captureAnnouncement(ready), "");
  assert.equal(captureAnnouncement(null as never), "");
  assert.equal(savedToLine("Kitchen refit"), "Saved to Kitchen refit");
  assert.equal(savedToLine("  Kitchen refit  "), "Saved to Kitchen refit");
  assert.equal(savedToLine(""), "Saved to your record");
  assert.equal(savedToLine(null), "Saved to your record");
  assert.doesNotMatch(savedToLine("Kitchen refit"), /!/);
});

test("a draft survives closing and bad or blocked storage never throws", () => {
  const storage = memoryStorage();
  const kept = draft({ kind: "decision", text: "Use cedar cladding.", due: "" });
  saveCaptureDraft(kept, storage);
  assert.deepEqual(loadCaptureDraft(storage), kept);

  clearCaptureDraft(storage);
  assert.deepEqual(loadCaptureDraft(storage), emptyCaptureDraft(null));

  storage.setItem("agnti.capture.draft", "{not json");
  assert.deepEqual(loadCaptureDraft(storage), emptyCaptureDraft(null));

  saveCaptureDraft(draft({ text: "   ", kind: "note", due: "" }), storage);
  assert.equal(storage.items.has("agnti.capture.draft"), false);

  saveLastProject({ id: 3, name: "Kitchen refit" }, storage);
  assert.deepEqual(loadLastProject(storage), { id: 3, name: "Kitchen refit" });
  saveLastProject(null, storage);
  assert.equal(loadLastProject(storage), null);

  const blocked = {
    getItem(): string | null { throw new Error("blocked"); },
    setItem(): void { throw new Error("blocked"); },
    removeItem(): void { throw new Error("blocked"); },
  };
  assert.doesNotThrow(() => saveCaptureDraft(kept, blocked));
  assert.doesNotThrow(() => clearCaptureDraft(blocked));
  assert.deepEqual(loadCaptureDraft(blocked), emptyCaptureDraft(null));
  assert.doesNotThrow(() => saveLastProject({ id: 3, name: "Kitchen refit" }, blocked));
  assert.equal(loadLastProject(blocked), null);
  assert.deepEqual(loadCaptureDraft(null), emptyCaptureDraft(null));
});

test("the project list keeps the stored project when the loaded list leaves it out", () => {
  const stored = draft({ projectId: 9, projectName: "Roof repair" });
  const options = captureProjects([
    null,
    { id: 3, name: "Kitchen refit" },
    { id: 3, name: "Kitchen refit again" },
    { id: 0, name: "No number" },
    { id: 4, name: "   " },
  ] as never, stored);
  assert.deepEqual(options, [
    { id: 9, name: "Roof repair" },
    { id: 3, name: "Kitchen refit" },
  ]);

  const listed = captureProjects([{ id: 9, name: "Roof repair" }], stored);
  assert.deepEqual(listed, [{ id: 9, name: "Roof repair" }]);
  assert.deepEqual(captureProjects(null, emptyCaptureDraft(null)), []);
});

test("a new sheet starts on the chosen project unless a draft is already being written", () => {
  const kitchen = { id: 3, name: "Kitchen refit" };
  const roof = { id: 9, name: "Roof repair" };
  const writing = draft({
    text: "The tiles are in stock.",
    kind: "decision",
    projectId: roof.id,
    projectName: roof.name,
  });

  assert.deepEqual(captureStartDraft(writing, kitchen, roof), writing,
    "a draft being written for another project is kept with its own project");
  assert.deepEqual(captureStartDraft(writing, roof, kitchen), writing);

  const chosenKind = draft({ text: "", kind: "decision", due: "", projectId: roof.id, projectName: roof.name });
  assert.deepEqual(captureStartDraft(chosenKind, kitchen, roof), chosenKind,
    "a chosen kind is part of a draft being written");
  const chosenDue = draft({ text: "", kind: "promise", due: "2026-12-31", projectId: roof.id, projectName: roof.name });
  assert.deepEqual(captureStartDraft(chosenDue, kitchen, roof), chosenDue,
    "a due day is part of a draft being written");

  const blankOnRoof = draft({ text: "", kind: "note", due: "", projectId: roof.id, projectName: roof.name });
  assert.deepEqual(captureStartDraft(blankOnRoof, kitchen, roof), emptyCaptureDraft(kitchen),
    "a blank sheet starts on the project the action names");
  assert.deepEqual(captureStartDraft(blankOnRoof, null, roof), blankOnRoof,
    "opening from the frame keeps a remembered project");
  assert.deepEqual(captureStartDraft(null, null, roof), emptyCaptureDraft(roof));
  assert.deepEqual(captureStartDraft(null, kitchen, roof), emptyCaptureDraft(kitchen));
});

test("the saved body carries the chosen project only when there is one", () => {
  assert.deepEqual(captureRequestBody({
    text: "The tiles are in stock.",
    kind: "fact",
    projectId: 3,
    projectName: "Kitchen refit",
  }), {
    text: "The tiles are in stock.",
    kind: "fact",
    projectId: 3,
  });
  assert.deepEqual(captureRequestBody({
    text: "A note with no project.",
    kind: "note",
    projectId: null,
    projectName: "",
  }), {
    text: "A note with no project.",
    kind: "note",
  });
  assert.equal("projectId" in captureRequestBody({
    text: "A note with no project.",
    kind: "note",
    projectId: 0,
    projectName: "Not a project",
  }), false);
});
