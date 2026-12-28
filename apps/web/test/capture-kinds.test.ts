// T66-11: one list of the kinds a person can add, used by Chat's composer and the Add a note sheet.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ADDABLE_KINDS, KIND_LABEL, recordKind } from "../src/kinds.ts";
import { CAPTURE_KINDS, checkCapture, normalizeCaptureDraft } from "../src/capture-model.ts";
import type { CaptureDraft } from "../src/capture-model.ts";

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

test("the one list has the four kinds in order with their words and record kinds", () => {
  assert.deepEqual(
    ADDABLE_KINDS.map((item) => [item.value, item.label, item.record]),
    [
      ["note", "Note", "note"],
      ["decision", "Decision", "decision"],
      ["fact", "Fact", "fact"],
      ["promise", "Promise", "commitment"],
    ],
  );
  assert.deepEqual(KIND_LABEL, {
    note: "Note",
    decision: "Decision",
    fact: "Fact",
    commitment: "Promise",
  });
  assert.equal(recordKind("promise"), "commitment");
  assert.equal(recordKind("fact"), "fact");
  assert.deepEqual(CAPTURE_KINDS, ADDABLE_KINDS.map((item) => ({ value: item.value, label: item.label })));
});

test("Chat's composer and the Add a note sheet both use the one list", () => {
  const chat = source("screens/Chat.tsx");
  assert.match(chat, /import \{ ADDABLE_KINDS, KIND_LABEL \} from "\.\.\/kinds\.ts";/);
  assert.match(chat, /const KINDS = ADDABLE_KINDS\.map\(\(item\) => \(\{ value: item\.record, label: item\.label \}\)\);/);
  assert.doesNotMatch(chat, /export const KIND_LABEL: Record<Kind, string> = \{/);

  const capture = source("capture.tsx");
  assert.match(capture, /import \{ ADDABLE_KINDS \} from "\.\/kinds\.ts";/);
  assert.match(capture, /options=\{\[\.\.\.ADDABLE_KINDS\]\}/);
  assert.doesNotMatch(capture, /kind is Note, Decision or Promise/);

  const model = source("capture-model.ts");
  assert.match(model, /import \{ ADDABLE_KINDS, recordKind \} from "\.\/kinds\.ts";/);
  assert.match(model, /ADDABLE_KINDS\.map/);
});

test("the sheet's four choices stay on one row at 320 px with shorter padding and small text", () => {
  const capture = source("capture.tsx");
  assert.match(capture, /\[&_button\]:px-1/);
  assert.match(capture, /<Segmented[\s\S]*?options=\{\[\.\.\.ADDABLE_KINDS\]\}/);
  assert.doesNotMatch(capture, /<Segmented[^>]*\bsmall\b/);
});

test("a fact from the sheet is checked and sent as kind fact the way Chat sends one", () => {
  const draft: CaptureDraft = {
    text: "The stopcock is under the sink.",
    kind: "fact",
    projectId: 3,
    projectName: "Kitchen refit",
    due: "",
  };
  assert.equal(normalizeCaptureDraft(draft).kind, "fact");
  const checked = checkCapture(draft);
  assert.equal(checked.ok, true);
  if (checked.ok) {
    assert.deepEqual(checked.body, {
      text: "The stopcock is under the sink.",
      kind: "fact",
      projectId: 3,
      projectName: "Kitchen refit",
    });
  }

  const capture = source("capture.tsx");
  assert.match(capture, /const reply = await api\.save\(current\.body\.text, current\.body\.kind, current\.body\.confidential === true\);/);
  const chat = source("screens/Chat.tsx");
  assert.match(chat, /const r = await keepRecord\(words, k, project\?\.id \?\? null\);/);
  assert.match(capture, /const current = checkCapture\(draft, undefined, confidential\);/);
});
