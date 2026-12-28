import test from "node:test";
import assert from "node:assert/strict";
import { conversations } from "../src/gallery/chat-data.ts";
import { shortDay } from "../src/dates.ts";
import type { Said } from "../src/chat-store.ts";
import {
  CHAT_SOURCES_CLOSED_KEY,
  CHAT_SOURCES_CLOSE_LABEL,
  CHAT_SOURCES_OPEN_LABEL,
  CHAT_SOURCES_TITLE,
  chatSources,
  citationFromMarkLabel,
  readSourcesClosed,
  sourceIdFor,
  sourceKindLabel,
  writeSourcesClosed,
} from "../src/chat-sources-model.ts";

test("an answer with three sources has a row for each with its number, kind, name and date", () => {
  const turns = conversations["Answer with three sources"] ?? [];
  const rows = chatSources(turns).rows;
  assert.deepEqual(rows.map((row) => row.n), [1, 2, 3]);
  assert.deepEqual(rows.map((row) => row.id), [101, 102, 103]);
  assert.deepEqual(rows.map((row) => row.kindLabel), ["Decision", "Fact", "Note"]);
  assert.deepEqual(rows.map((row) => row.name), ["Roof repair", "Roof repair quotes", "Roof repair notes"]);
  const sources = turns[0]?.answer?.sources ?? [];
  for (const [index, row] of rows.entries()) {
    const source = sources.find((entry) => entry.n === row.n);
    assert.ok(source);
    assert.equal(row.date, shortDay(new Date(source.at)));
    assert.ok(row.date.length > 0);
  }
});

test("a long thread lists the sources from every answer in view, oldest first, once per item", () => {
  const rows = chatSources(conversations["A long thread"] ?? []).rows;
  assert.deepEqual(rows.map((row) => row.id), [101, 102, 103, 104]);
  assert.deepEqual(rows.map((row) => row.n), [1, 2, 3, 1]);
  assert.deepEqual(rows.map((row) => row.name), [
    "Roof repair",
    "Roof repair quotes",
    "Roof repair notes",
    "Family week",
  ]);
  assert.deepEqual(rows.map((row) => row.kindLabel), ["Decision", "Fact", "Note", "Promise"]);
});

test("no answer yet and an answer on its way have no rows, and an unused or repeated source is left out", () => {
  assert.deepEqual(chatSources([]).rows, []);
  assert.deepEqual(chatSources(conversations["New conversation"] ?? []).rows, []);
  assert.deepEqual(chatSources(conversations["Answer on its way"] ?? []).rows, []);
  assert.deepEqual(chatSources(conversations["Answer marked unsupported"] ?? []).rows, []);

  const base = conversations["Answer with three sources"]?.[0];
  assert.ok(base?.answer);
  const chosen = { ...base.answer.sources[1]!, n: 9, kind: "custom", id: 202 };
  const turn: Said = {
    ...base,
    answer: { ...base.answer, sources: [base.answer.sources[0]!, chosen], used: [9] },
  };
  const rows = chatSources([turn, turn]).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.n, 9);
  assert.equal(rows[0]?.id, 202);
  assert.equal(rows[0]?.kindLabel, "Source");
});

test("a citation mark names its number and finds the row of the turn it sits in", () => {
  assert.equal(citationFromMarkLabel("Source 2: Fact, Roof repair quotes, the 20th"), 2);
  assert.equal(citationFromMarkLabel("Source 10: Note, Family week, 1st January"), 10);
  for (const label of ["", "Source: 1", "Source 0: Note", "Else 1: Note", "Source x: Note"]) {
    assert.equal(citationFromMarkLabel(label), null, label);
  }
  const turns = conversations["A long thread"] ?? [];
  assert.equal(sourceIdFor(turns[0], 1), 101);
  assert.equal(sourceIdFor(turns[4], 1), 104);
  assert.equal(sourceIdFor(turns[0], 2), null);
  assert.equal(sourceIdFor(turns[3], 1), null);
  assert.equal(sourceIdFor(turns[0], 0), null);
});

test("the closed panel choice is kept on the device and a refused storage never breaks it", () => {
  const saved = new Map<string, string>();
  const storage = {
    getItem(key: string) { return saved.get(key) ?? null; },
    setItem(key: string, value: string) { saved.set(key, value); },
  };
  assert.equal(readSourcesClosed(storage), false);
  writeSourcesClosed(true, storage);
  assert.equal(saved.get(CHAT_SOURCES_CLOSED_KEY), "1");
  assert.equal(readSourcesClosed(storage), true);
  writeSourcesClosed(false, storage);
  assert.equal(readSourcesClosed(storage), false);

  const refused = {
    getItem(): string | null { throw new Error("Storage is blocked."); },
    setItem(): void { throw new Error("Storage is blocked."); },
  };
  assert.equal(readSourcesClosed(refused), false);
  assert.doesNotThrow(() => writeSourcesClosed(true, refused));
  assert.equal(readSourcesClosed(null), false);
  assert.doesNotThrow(() => writeSourcesClosed(true, null));
});

test("the panel words and kind names are plain and in sentence case", () => {
  assert.equal(CHAT_SOURCES_TITLE, "Sources");
  assert.equal(CHAT_SOURCES_CLOSE_LABEL, "Close sources");
  assert.equal(CHAT_SOURCES_OPEN_LABEL, "Show sources");
  assert.equal(sourceKindLabel("commitment"), "Promise");
  assert.equal(sourceKindLabel("fact"), "Fact");
  assert.equal(sourceKindLabel("other"), "Source");
  assert.doesNotMatch(`${CHAT_SOURCES_TITLE}. ${CHAT_SOURCES_CLOSE_LABEL}. ${CHAT_SOURCES_OPEN_LABEL}`, /!/);
});
