// T73-02: a note can be kept confidential from Add a note and Share to AGNTI.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  CAPTURE_CONFIDENTIAL_DRAFT_LINE,
  CAPTURE_CONFIDENTIAL_LABEL,
  CAPTURE_CONFIDENTIAL_LINE,
  CAPTURE_CONFIDENTIAL_OPEN_LABEL,
  CAPTURE_CONFIDENTIAL_SAVED_LINE,
  captureAnnouncement,
  captureRequestBody,
  captureStartDraft,
  captureSurface,
  checkCapture,
  clearCaptureDraft,
  emptyCaptureDraft,
  loadCaptureDraft,
  normalizeCaptureDraft,
  saveCaptureDraft,
  savedToLine,
} from "../src/capture-model.ts";
import type { CaptureDraft } from "../src/capture-model.ts";
import { shareRequestBody } from "../src/share-model.ts";

const NOW = new Date(2026, 11, 27, 10, 0);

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

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

test("the confidential words are plain and say exactly what it means", () => {
  assert.equal(CAPTURE_CONFIDENTIAL_LABEL, "Confidential");
  assert.equal(
    CAPTURE_CONFIDENTIAL_LINE,
    "When this is on, no AI ever sees it. It is left out of search too, and of exports unless you ask for it.",
  );
  assert.equal(CAPTURE_CONFIDENTIAL_SAVED_LINE, "Saved as confidential");
  assert.equal(CAPTURE_CONFIDENTIAL_OPEN_LABEL, "Open it");
  assert.equal(CAPTURE_CONFIDENTIAL_DRAFT_LINE, "The draft keeps the words, not this switch.");
  for (const line of [
    CAPTURE_CONFIDENTIAL_LABEL,
    CAPTURE_CONFIDENTIAL_LINE,
    CAPTURE_CONFIDENTIAL_SAVED_LINE,
    CAPTURE_CONFIDENTIAL_OPEN_LABEL,
    CAPTURE_CONFIDENTIAL_DRAFT_LINE,
  ]) {
    assert.ok(line.length > 0);
    assert.doesNotMatch(line, /!/);
  }
});

test("the saved request carries confidential only when the switch is on", () => {
  const base = draft();
  const off = checkCapture(base, NOW);
  assert.equal(off.ok, true);
  if (!off.ok) throw new Error("expected the note to check");
  assert.deepEqual(off.body, {
    text: "Ring the joiner about the worktop template",
    kind: "note",
    projectId: 3,
    projectName: "Kitchen refit",
  });
  assert.equal("confidential" in off.body, false);
  const offRequest = captureRequestBody(off.body);
  assert.deepEqual(offRequest, {
    text: "Ring the joiner about the worktop template",
    kind: "note",
    projectId: 3,
  });
  assert.equal("confidential" in offRequest, false);

  const on = checkCapture(base, NOW, true);
  assert.equal(on.ok, true);
  if (!on.ok) throw new Error("expected the confidential note to check");
  assert.equal(on.body.confidential, true);
  assert.deepEqual(captureRequestBody(on.body), {
    text: "Ring the joiner about the worktop template",
    kind: "note",
    projectId: 3,
    confidential: true,
  });

  const noProject = draft({ text: "A private note.", projectId: null, projectName: "" });
  const noProjectOn = checkCapture(noProject, NOW, true);
  assert.equal(noProjectOn.ok, true);
  if (noProjectOn.ok) {
    assert.deepEqual(captureRequestBody(noProjectOn.body), {
      text: "A private note.",
      kind: "note",
      confidential: true,
    });
  }
  const noProjectOff = checkCapture(noProject, NOW);
  assert.equal(noProjectOff.ok, true);
  if (noProjectOff.ok) {
    const request = captureRequestBody(noProjectOff.body);
    assert.deepEqual(request, { text: "A private note.", kind: "note" });
    assert.equal("confidential" in request, false);
  }

  const explicitOff = captureRequestBody({
    text: "A public note.",
    kind: "note",
    projectId: null,
    projectName: "",
    confidential: false,
  });
  assert.equal("confidential" in explicitOff, false);
});

test("the share request carries the same confidential switch", () => {
  const base = draft({ text: "  The tiles are in stock.  " });
  const off = shareRequestBody(base, NOW);
  assert.equal(off.ok, true);
  if (off.ok) {
    assert.equal("confidential" in off.body, false);
    assert.equal("confidential" in off.request, false);
    assert.deepEqual(off.request, { text: "The tiles are in stock.", kind: "note", projectId: 3 });
  }
  const on = shareRequestBody(base, NOW, true);
  assert.equal(on.ok, true);
  if (on.ok) {
    assert.equal(on.body.confidential, true);
    assert.deepEqual(on.request, {
      text: "The tiles are in stock.",
      kind: "note",
      projectId: 3,
      confidential: true,
    });
  }
});

test("the device draft keeps the words only and never the confidential switch", () => {
  const storage = memoryStorage();
  const base = draft({ text: "The tiles are in stock." });
  const withSwitch = { ...base, confidential: true } as unknown as CaptureDraft;
  saveCaptureDraft(withSwitch, storage);
  const raw = storage.items.get("agnti.capture.draft");
  assert.ok(raw);
  assert.doesNotMatch(raw, /confidential/i);
  assert.deepEqual(JSON.parse(raw), base);
  assert.deepEqual(loadCaptureDraft(storage), base);
  assert.equal("confidential" in loadCaptureDraft(storage), false);
  assert.equal("confidential" in normalizeCaptureDraft(withSwitch), false);
  assert.equal("confidential" in emptyCaptureDraft(null), false);

  storage.setItem("agnti.capture.draft", JSON.stringify({ ...base, confidential: true }));
  const loaded = loadCaptureDraft(storage);
  assert.deepEqual(loaded, base);
  assert.equal("confidential" in loaded, false);
  const started = captureStartDraft({ ...base, confidential: true }, null, null);
  assert.deepEqual(started, base);
  assert.equal("confidential" in started, false);

  clearCaptureDraft(storage);
  assert.equal(storage.items.has("agnti.capture.draft"), false);
});

test("saving as confidential says so, keeps Undo and offers the way back", () => {
  const base = draft();
  const saved = captureSurface({
    online: true,
    draft: base,
    saved: { id: 9, projectName: "Kitchen refit", undo: true, confidential: true },
  });
  assert.equal(saved.kind, "saved");
  if (saved.kind === "saved") {
    assert.equal(saved.line, "Saved as confidential");
    assert.equal(saved.line, savedToLine("Kitchen refit", true));
    assert.equal(saved.undo, true);
  }
  assert.equal(captureAnnouncement(saved), "Saved as confidential");

  const plain = captureSurface({
    online: true,
    draft: base,
    saved: { id: 9, projectName: "Kitchen refit", undo: true },
  });
  assert.equal(plain.kind, "saved");
  if (plain.kind === "saved") assert.equal(plain.line, "Saved to Kitchen refit");
  assert.equal(savedToLine(""), "Saved to your record");
  assert.equal(savedToLine("Kitchen refit"), "Saved to Kitchen refit");
});

test("the sheets put the switch under the project choice and the saved line opens the item reader", () => {
  const capture = source("capture.tsx");
  assert.match(capture, /const \[confidential, setConfidential\] = useState\(false\);/);
  assert.match(capture, /if \(!open\) return;\s*setConfidential\(false\);/);
  assert.match(capture, /confidential: confidential === true,[\s\S]*?setConfidential\(false\);/);
  assert.doesNotMatch(capture, /role="switch"/);
  assert.match(capture, /<Segmented[\s\S]*?label=\{CAPTURE_CONFIDENTIAL_LABEL\}[\s\S]*?value=\{checked \? "on" : "off"\}[\s\S]*?options=\{\[[\s\S]*?\{ value: "off", label: "Off" \}[\s\S]*?\{ value: "on", label: "On" \}/);
  assert.match(capture, /disabled=\{disabled\}/);
  assert.match(capture, /if \(!disabled\) onChange\(value === "on"\)/);
  assert.match(capture, /CAPTURE_CONFIDENTIAL_LABEL/);
  assert.match(capture, /CAPTURE_CONFIDENTIAL_LINE/);
  assert.match(capture, /CAPTURE_CONFIDENTIAL_DRAFT_LINE/);
  assert.match(capture, /CAPTURE_CONFIDENTIAL_OPEN_LABEL/);
  assert.match(capture, /openItem\(id\)/);
  assert.match(capture, /checkCapture\(draft, undefined, confidential\)/);
  assert.match(capture, /api\.save\(current\.body\.text, current\.body\.kind, current\.body\.confidential === true\)/);
  assert.ok(capture.indexOf("</select>") < capture.indexOf("<ConfidentialSwitch"),
    "the switch sits under the project choice");
  assert.doesNotMatch(capture, /saveCaptureDraft\(\{[^}]*confidential/);

  const share = source("share-note.tsx");
  assert.match(share, /import \{ ConfidentialSwitch, saveCaptureBody \} from "\.\/capture\.tsx";/);
  assert.match(share, /const \[confidential, setConfidential\] = useState\(false\);/);
  assert.match(share, /<ConfidentialSwitch checked=\{confidential\} onChange=\{setConfidential\} disabled=\{busy\} \/>/);
  assert.match(share, /shareRequestBody\(draft, undefined, true\)/);
  assert.ok(share.indexOf("</select>") < share.indexOf("<ConfidentialSwitch"),
    "the switch sits under the project choice");
});
