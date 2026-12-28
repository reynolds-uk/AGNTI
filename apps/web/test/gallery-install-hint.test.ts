import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/install-hint-data.ts";
import { installOutcome } from "../src/install-model.ts";

type GalleryState = (typeof states)[number];

const EXPECTED: Record<string, { kind: string; visible: boolean; open: boolean }> = {
  "On an iPhone in Safari": { kind: "ios-steps", visible: true, open: false },
  "On an Android phone that can install": { kind: "android-steps", visible: true, open: false },
  "On a desk browser that can install": { kind: "one-tap", visible: true, open: false },
  "iPhone steps opened": { kind: "ios-steps", visible: true, open: true },
  "Android steps opened": { kind: "android-steps", visible: true, open: true },
  "Install button opened": { kind: "one-tap", visible: true, open: true },
  "Already on the home screen": { kind: "installed", visible: false, open: false },
  "A desk browser that cannot install": { kind: "desk", visible: false, open: false },
};

function stateNamed(name: string): GalleryState {
  const found = states.find((state) => state.state === name);
  if (!found) throw new Error(`missing install hint gallery state: ${name}`);
  return found;
}

test("the install hint gallery lists its named states with one lead and a plain note each", () => {
  assert.equal(states.every((state) => state.surface === "The home-screen hint"), true);
  assert.deepEqual(states.map((state) => state.state), Object.keys(EXPECTED));
  assert.equal(new Set(states.map((state) => state.state)).size, states.length);

  const leads = states.filter((state) => state.lead === true);
  assert.equal(leads.length, 1);
  assert.equal(leads[0]?.state, "On an iPhone in Safari");

  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note, /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note, /!/, state.state);
    assert.deepEqual(state.replies, {}, state.state);
  }
});

test("each state's data reaches the state its name says, and no two are the same", () => {
  for (const state of states) {
    const expected = EXPECTED[state.state];
    assert.ok(expected, state.state);
    const outcome = installOutcome(state.input);
    assert.equal(outcome.kind, expected.kind, state.state);
    assert.equal(outcome.visible, expected.visible, state.state);
    assert.equal(state.open, expected.open, state.state);
    if (!expected.visible) assert.match(state.note, /^Nothing shows because /, state.state);
    else assert.doesNotMatch(state.note, /^Nothing shows/, state.state);
  }

  const pictures = states.map((state) => JSON.stringify({
    input: state.input,
    open: state.open,
  }));
  assert.equal(new Set(pictures).size, states.length);
});

test("the entries draw the real hint and sheet from the made-up controls", () => {
  const entries = readFileSync(
    fileURLToPath(new URL("../src/gallery/install-hint-entries.tsx", import.meta.url)),
    "utf8",
  );
  assert.match(entries, /from "\.\.\/install-hint\.tsx"/);
  assert.match(entries, /import \{ InstallHint, InstallHintSheet \} from "\.\.\/install-hint\.tsx"/);
  assert.match(entries, /from "\.\.\/install-model\.ts"/);
  assert.match(entries, /from "\.\/install-hint-data\.ts"/);
  assert.match(entries, /installOutcome\(state\.input\)/);
  assert.match(entries, /<InstallHint control=\{control\} \/>/);
  assert.match(entries, /<InstallHintSheet control=\{control\} \/>/);
  assert.match(entries, /open: state\.open/);
  assert.match(entries, /\{state\.note\}/);
  assert.doesNotMatch(entries, /useInstallHint/);
});
