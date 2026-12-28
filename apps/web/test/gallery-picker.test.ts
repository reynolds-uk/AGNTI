import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  PICKER_EMPTY_ANNOUNCEMENT,
  PICKER_NEXT_LABEL,
  PICKER_PREVIOUS_LABEL,
  PICKER_STATE_LABEL,
  PICKER_SURFACE_LABEL,
  pickerAnnouncement,
  pickerItems,
  pickerKeyStep,
  pickerNeighbours,
  pickerPlace,
  pickerStep,
  pickerTitle,
} from "../src/gallery/picker-model.ts";
import type { PickerItem, PickerSurface } from "../src/gallery/picker-model.ts";

const SURFACES: PickerSurface[] = [
  { name: "Today", entries: [{ state: "Loading" }, { state: "Quiet day" }] },
  { name: "Work", entries: [{ state: "One job" }, { state: "Nothing yet" }] },
];

const ITEMS: PickerItem[] = [
  { surface: "Today", state: "Loading" },
  { surface: "Today", state: "Quiet day" },
  { surface: "Work", state: "One job" },
  { surface: "Work", state: "Nothing yet" },
];

test("the walk lists every state of every surface in order", () => {
  assert.deepEqual(pickerItems(SURFACES), ITEMS);
  assert.deepEqual(pickerItems([]), []);
  assert.deepEqual(
    pickerItems([
      { name: "Brief", entries: [{ state: "Loading" }, { state: "Error" }] },
      { name: "Chat", entries: [{ state: "Offline" }] },
    ]),
    [
      { surface: "Brief", state: "Loading" },
      { surface: "Brief", state: "Error" },
      { surface: "Chat", state: "Offline" },
    ],
  );
});

test("choosing a surface picks its first state and an unknown choice falls back to the first", () => {
  assert.deepEqual(pickerPlace(SURFACES, "Work", ""), { surface: "Work", state: "One job" });
  assert.deepEqual(pickerPlace(SURFACES, "Work", "Nothing yet"), { surface: "Work", state: "Nothing yet" });
  assert.deepEqual(pickerPlace(SURFACES, "Work", "Quiet day"), { surface: "Work", state: "One job" });
  assert.deepEqual(pickerPlace(SURFACES, "Missing", "Missing"), { surface: "Today", state: "Loading" });
  assert.equal(pickerPlace([], "Today", "Loading"), null);
  assert.equal(pickerPlace([{ name: "Empty", entries: [] }], "Empty", ""), null);
});

test("previous and next step through states across surfaces and around the ends", () => {
  assert.deepEqual(pickerStep(ITEMS, ITEMS[0], 1), ITEMS[1]);
  assert.deepEqual(pickerStep(ITEMS, ITEMS[1], 1), ITEMS[2]);
  assert.deepEqual(pickerStep(ITEMS, ITEMS[2], 1), ITEMS[3]);
  assert.deepEqual(pickerStep(ITEMS, ITEMS[3], 1), ITEMS[0]);
  assert.deepEqual(pickerStep(ITEMS, ITEMS[0], -1), ITEMS[3]);
  assert.deepEqual(pickerStep(ITEMS, ITEMS[2], -1), ITEMS[1]);
  assert.deepEqual(pickerStep(ITEMS, ITEMS[3], -1), ITEMS[2]);
  assert.equal(pickerStep([], ITEMS[0], 1), null);
  assert.deepEqual(pickerStep([ITEMS[0]], ITEMS[0], 1), ITEMS[0]);
});

test("the current place and its position count agree with the walk", () => {
  const middle = pickerNeighbours(ITEMS, ITEMS[2]);
  assert.deepEqual(middle.current, ITEMS[2]);
  assert.deepEqual(middle.previous, ITEMS[1]);
  assert.deepEqual(middle.next, ITEMS[3]);
  assert.equal(middle.position, 3);
  assert.equal(middle.total, 4);

  const first = pickerNeighbours(ITEMS, ITEMS[0]);
  assert.deepEqual(first.previous, ITEMS[3]);
  assert.equal(first.position, 1);

  const last = pickerNeighbours(ITEMS, ITEMS[3]);
  assert.deepEqual(last.next, ITEMS[0]);
  assert.equal(last.position, 4);

  const unknown = pickerNeighbours(ITEMS, { surface: "Missing", state: "Missing" });
  assert.deepEqual(unknown.current, ITEMS[0]);
  assert.equal(unknown.position, 1);
  assert.equal(unknown.total, 4);

  assert.deepEqual(pickerNeighbours([], ITEMS[0]), {
    current: null,
    previous: null,
    next: null,
    position: 0,
    total: 0,
  });
});

test("left and right arrows step only on a desk, outside fields and without modifiers", () => {
  assert.equal(pickerKeyStep({ key: "ArrowLeft" }, { desk: true }), -1);
  assert.equal(pickerKeyStep({ key: "ArrowRight" }, { desk: true }), 1);
  assert.equal(pickerKeyStep({ key: "ArrowLeft" }, { desk: false }), 0);
  assert.equal(pickerKeyStep({ key: "ArrowRight" }, { desk: true, typing: true }), 0);
  assert.equal(pickerKeyStep({ key: "ArrowRight", mod: true }, { desk: true }), 0);
  assert.equal(pickerKeyStep({ key: "ArrowLeft", alt: true }, { desk: true }), 0);
  assert.equal(pickerKeyStep({ key: "ArrowLeft", shift: true }, { desk: true }), 0);
  assert.equal(pickerKeyStep({ key: "ArrowRight", defaultPrevented: true }, { desk: true }), 0);
  assert.equal(pickerKeyStep({ key: "Enter" }, { desk: true }), 0);
  assert.equal(pickerKeyStep({ key: "a" }, { desk: true }), 0);
});

test("the title and live announcement name the current surface and state", () => {
  assert.equal(pickerTitle(ITEMS[1]), "Today: Quiet day");
  assert.equal(pickerAnnouncement(ITEMS[1]), "Today, Quiet day.");
  assert.equal(pickerTitle(null), PICKER_EMPTY_ANNOUNCEMENT);
  assert.equal(pickerAnnouncement(null), PICKER_EMPTY_ANNOUNCEMENT);
  assert.equal(PICKER_EMPTY_ANNOUNCEMENT, "No surfaces yet.");
  assert.equal(PICKER_SURFACE_LABEL, "Surface");
  assert.equal(PICKER_STATE_LABEL, "State");
  assert.equal(PICKER_PREVIOUS_LABEL, "Previous");
  assert.equal(PICKER_NEXT_LABEL, "Next");
});

test("the gallery keeps two pickers at the phone top, the lists on the desk and a live region", () => {
  const path = fileURLToPath(new URL("../src/gallery/index.tsx", import.meta.url));
  const source = readFileSync(path, "utf8");
  assert.match(source, /from "\.\/picker-model\.ts"/);
  assert.match(source, /<header className="sticky top-0[^"]*"/);
  assert.match(source, /className="grid grid-cols-2 gap-2[^"]*lg:hidden"/);
  assert.match(source, /<select value=\{resolved\.surface\}/);
  assert.match(source, /<select value=\{resolved\.state\}/);
  assert.match(source, /\{PICKER_SURFACE_LABEL\}/);
  assert.match(source, /\{PICKER_STATE_LABEL\}/);
  assert.match(source, /<aside aria-label="Surfaces and states"[\s\S]*?hidden[^"]*lg:flex/);
  assert.match(source, /\{PICKER_PREVIOUS_LABEL\}/);
  assert.match(source, /\{PICKER_NEXT_LABEL\}/);
  assert.match(source, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(source, /\{pickerAnnouncement\(walk\.current\)\}/);
  assert.match(source, /pickerKeyStep\(/);
  assert.match(source, /isTypingTarget\(event\.target\)/);
  assert.match(source, /window\.addEventListener\("keydown", onKey\)/);
  assert.doesNotMatch(source, /<Sheet\b/);
  assert.doesNotMatch(source, /setMenuOpen/);
});

test("the phone frame hugs the screen and drops its vertical bands", () => {
  const path = fileURLToPath(new URL("../src/gallery/index.tsx", import.meta.url));
  const source = readFileSync(path, "utf8");
  const css = readFileSync(fileURLToPath(new URL("../src/styles.css", import.meta.url)), "utf8");
  assert.match(source, /"gallery-state-frame"/);
  assert.match(css, /\.gallery-state-frame-phone \{[^}]*width: 400px;[^}]*max-width: 100%;[^}]*height: 844px;/);
  assert.match(source, /"\[&_main\]:min-h-0 \[&_main\]:py-0"/);
  assert.doesNotMatch(source, /bg-canvas p-gutter"\s*,\s*width/);
  assert.doesNotMatch(source, /min-h-\[calc\(100dvh/);
});
