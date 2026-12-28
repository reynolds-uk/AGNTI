import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { states } from "../src/gallery/guard-data.ts";

const source = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");

test("the gallery has When something breaks with both states", () => {
  assert.equal(states.length, 2);
  assert.equal(states.every((state) => state.surface === "When something breaks"), true);
  assert.deepEqual(states.map((state) => state.state), ["Screen breaks", "Unknown address"]);
  for (const state of states) {
    assert.equal(typeof state.note, "string", state.state);
    assert.match(state.note ?? "", /^[A-Z].*\.$/, state.state);
    assert.doesNotMatch(state.note ?? "", /!/, state.state);
    assert.deepEqual(state.replies, {}, state.state);
  }
});

test("the guard entries draw the real guard and unknown-address page inside the frame", () => {
  const entries = source("gallery/guard-entries.tsx");
  assert.match(entries, /export const entries/);
  assert.match(entries, /from "\.\/guard-data\.ts"/);
  assert.match(entries, /from "\.\.\/screen-guard\.tsx"/);
  assert.match(entries, /import \{ FramePreview, NotFoundScreen \} from "\.\.\/App\.tsx"/);
  assert.match(entries, /import \{ NOT_FOUND_TITLE \} from "\.\.\/route-model\.ts"/);
  assert.match(entries, /function BrokenScreen\(\): ReactNode \{\s*throw new Error/);
  assert.match(entries, /<ScreenGuard onToday=\{\(\) => undefined\}>/);
  assert.match(entries, /<BrokenScreen \/>/);
  assert.match(entries, /<NotFoundScreen onToday=\{\(\) => undefined\} \/>/);
  assert.match(entries, /<FramePreview tab="today"/);
  assert.match(entries, /state\.state === "Unknown address"/);
  assert.doesNotMatch(entries, /from "\.\/(?!guard-data\.ts)[a-z-]+-data\.ts"/);
});

test("the gallery finds the new entries file and the route model names the page", () => {
  const index = source("gallery/index.tsx");
  assert.match(index, /import\.meta\.glob<[^>]*>\("\.\/\*-entries\.tsx"/);
  assert.match(source("gallery/guard-data.ts"), /surface: "When something breaks"/);
});
