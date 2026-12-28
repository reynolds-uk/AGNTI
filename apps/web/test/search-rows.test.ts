import { test } from "node:test";
import assert from "node:assert/strict";
import { initialSearchState, resultView, searchReducer, searchView } from "../src/search-model.ts";
import type { Hit, Item, Kind } from "../src/api.ts";

const now = new Date(2026, 11, 16, 12, 0);

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: 1,
    kind: "note",
    text: "The roof budget is two thousand pounds.",
    origin: "said",
    passage: null,
    importedAt: new Date(2026, 11, 16, 9, 0).toISOString(),
    retractedAt: null,
    source: { title: "Said in AGNTI", locator: null, kind: "conversation" },
    ...overrides,
  };
}

function hit(overrides: Partial<Item> = {}): Hit {
  return { item: item(overrides), match: "exact" };
}

test("each kind is shown in words", () => {
  const expected: [Kind, string][] = [
    ["note", "Note"],
    ["decision", "Decision"],
    ["fact", "Fact"],
    ["commitment", "Promise"],
  ];
  for (const [kind, words] of expected) {
    assert.equal(resultView(hit({ kind }), now).kindWords, words);
  }
});

test("a pack item shows its pack's name", () => {
  const view = resultView(hit({
    source: { title: "Garden Room/notes.md", locator: null, kind: "pack" },
  }), now);
  assert.equal(view.kindWords, "Garden Room");
  assert.equal(view.sourceTitle, "Garden Room/notes.md");
});

test("an unknown kind is shown as Note", () => {
  const view = resultView({
    item: { ...item(), kind: "mystery" as Kind },
    match: "exact",
  }, now);
  assert.equal(view.kindWords, "Note");
});

test("a result with no date shows no date and no placeholder", () => {
  const missing = resultView({
    item: { ...item(), importedAt: undefined as unknown as string },
    match: "exact",
  }, now);
  const bad = resultView(hit({ importedAt: "not a date" }), now);
  for (const view of [missing, bad]) {
    assert.equal(view.dateWords, "");
    assert.equal(view.label.includes("not known"), false);
    assert.equal(view.label.startsWith("Note, The roof budget"), true);
  }
});

test("a result's date reads today, yesterday, the 5th, another month and another year", () => {
  const at = (date: Date) => resultView(hit({ importedAt: date.toISOString() }), now).dateWords;
  assert.equal(at(new Date(2026, 11, 16, 0, 5)), "today");
  assert.equal(at(new Date(2026, 11, 15, 23, 59)), "yesterday");
  assert.equal(at(new Date(2026, 11, 5, 9, 0)), "the 5th");
  assert.equal(at(new Date(2026, 10, 5, 9, 0)), "5th November");
  assert.equal(at(new Date(2025, 10, 5, 9, 0)), "5th November 2025");
});

test("a row's screen-reader name includes its kind and date", () => {
  const view = resultView(hit({
    kind: "decision",
    importedAt: new Date(2026, 11, 16, 9, 0).toISOString(),
    source: { title: "Roof conversation", locator: null, kind: "conversation" },
  }), now);
  assert.equal(view.label, "Decision, Imported today, The roof budget is two thousand pounds., Roof conversation");
});

test("results stay in the server's order", () => {
  let state = searchReducer(initialSearchState(), { type: "start" });
  state = searchReducer(state, {
    type: "found",
    hits: [hit({ id: 30 }), hit({ id: 10 }), hit({ id: 20 })],
  });
  const view = searchView(state, now);
  assert.equal(view.kind, "found");
  if (view.kind !== "found") return;
  assert.deepEqual(view.results.map((result) => result.id), [30, 10, 20]);
});
