import test from "node:test";
import assert from "node:assert/strict";
import { conversations } from "../src/gallery/chat-data.ts";
import { shortDay } from "../src/dates.ts";
import { createChatStore } from "../src/chat-store.ts";
import type { Said } from "../src/chat-store.ts";
import type { AnswerSource } from "../src/answer.tsx";
import {
  CHAT_SOURCES_CLOSED_KEY,
  CHAT_SOURCES_CLOSE_LABEL,
  CHAT_SOURCES_OPEN_LABEL,
  CHAT_SOURCES_TITLE,
  chatSources,
  citationFromMarkLabel,
  citedIn,
  readSourcesClosed,
  shortPlace,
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
  const model = chatSources(conversations["A long thread"] ?? []);
  const rows = model.rows;
  assert.deepEqual(rows.map((row) => row.id), [101, 102, 103, 104]);
  assert.deepEqual(rows.map((row) => row.n), [1, 2, 3, 4]);
  assert.deepEqual(rows.map((row) => row.name), [
    "Roof repair",
    "Roof repair quotes",
    "Roof repair notes",
    "Family week",
  ]);
  assert.deepEqual(rows.map((row) => row.kindLabel), ["Decision", "Fact", "Note", "Promise"]);
  assert.equal(new Set(rows.map((row) => row.n)).size, rows.length);
  assert.equal(model.answers.get(5)?.text, "Keep Wednesday morning free for the boiler service [4].");
  assert.equal(
    model.answers.get(6)?.text,
    "Keep Wednesday morning for the boiler service [4], ring the builder on Thursday, and take the library books back on Friday.",
  );
  assert.deepEqual(model.answers.get(5)?.sources.map((source) => source.id), [104]);
  assert.deepEqual(model.answers.get(6)?.sources.map((source) => source.id), [104]);
});

function answerSource(id: number, title: string): AnswerSource {
  return {
    n: 1,
    id,
    kind: "note",
    text: `${title} text`,
    origin: "said",
    source: { title, locator: null, kind: "conversation" },
    passage: null,
    at: "2026-12-20T09:00:00.000Z",
  };
}

function answerTurn(key: number, source: AnswerSource | null, text: string): Said {
  return {
    key,
    text: `Question ${key}`,
    kind: "note",
    state: "kept",
    answer: {
      text,
      sources: source ? [source] : [],
      used: source ? [1] : [],
      writing: false,
      error: null,
    },
  };
}

// Fault: each answer's sources restarted at 1, so the Sources panel showed a number twice; they now share one number per conversation.
test("sources keep one conversation number in first-cited order across answers", () => {
  const first = answerSource(201, "First");
  const turns = [
    answerTurn(1, first, "First answer [1]."),
    answerTurn(2, answerSource(202, "Second"), "Second answer [1]."),
    answerTurn(3, answerSource(203, "Third"), "Third answer [1]."),
  ];
  const three = chatSources(turns);
  assert.deepEqual(three.rows.map((row) => [row.id, row.n]), [[201, 1], [202, 2], [203, 3]]);
  assert.equal(three.answers.get(2)?.text, "Second answer [2].");

  const fourth = answerTurn(4, answerSource(204, "Fourth"), "Fourth answer [1].");
  const four = chatSources([...turns, fourth]);
  assert.deepEqual(four.rows.map((row) => row.n), [1, 2, 3, 4]);
  assert.equal(four.rows[3]?.id, 204);
  assert.equal(four.answers.get(4)?.text, "Fourth answer [4].");
  assert.deepEqual(four.answers.get(4)?.sources.map((source) => source.n), [4]);
  assert.deepEqual(four.answers.get(4)?.used, [4]);

  const again = answerTurn(5, first, "Again the first [1].");
  const repeated = chatSources([...turns, fourth, again]);
  assert.equal(repeated.rows.length, 4);
  assert.deepEqual(repeated.rows.map((row) => row.n), [1, 2, 3, 4]);
  assert.equal(new Set(repeated.rows.map((row) => row.n)).size, repeated.rows.length);
  assert.equal(repeated.answers.get(5)?.text, "Again the first [1].");
  assert.deepEqual(repeated.answers.get(5)?.sources.map((source) => source.n), [1]);
  assert.deepEqual(repeated.answers.get(5)?.used, [1]);

  const none = answerTurn(6, null, "No sources here.");
  const unchanged = chatSources([...turns, fourth, again, none]);
  assert.deepEqual(unchanged.rows, repeated.rows);
  assert.deepEqual(unchanged.answers.get(6), { text: "No sources here.", sources: [], used: [] });

  const next = chatSources([...turns, fourth, again, none, answerTurn(7, answerSource(205, "Fifth"), "Fifth answer [1].")]);
  assert.deepEqual(next.rows.map((row) => row.n), [1, 2, 3, 4, 5]);
  assert.equal(next.answers.get(7)?.text, "Fifth answer [5].");
});

test("a conversation kept on the device shows the same source numbers when opened again", () => {
  const saved = new Map<string, string>();
  const storage = {
    getItem(key: string) { return saved.get(key) ?? null; },
    setItem(key: string, value: string) { saved.set(key, value); },
  };
  const turns = conversations["A long thread"] ?? [];
  const store = createChatStore(storage);
  store.set((snap) => ({ ...snap, said: turns }));
  const reopened = createChatStore(storage);
  const before = chatSources(turns);
  const after = chatSources(reopened.get().said);
  assert.deepEqual(after.rows.map((row) => [row.id, row.n]), before.rows.map((row) => [row.id, row.n]));
  assert.deepEqual(after.rows.map((row) => row.n), [1, 2, 3, 4]);
  assert.equal(after.answers.get(5)?.text, before.answers.get(5)?.text);
  assert.equal(after.answers.get(6)?.text, before.answers.get(6)?.text);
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
  assert.equal(rows[0]?.n, 1);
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

test("an answer that was stopped keeps the notes that its words name", () => {
  assert.deepEqual(citedIn("The window [3] waits [1], [3]. Nothing on [9] or [ 2 ].", [{ n: 1 }, { n: 2 }, { n: 3 }]), [1, 3]);
  assert.deepEqual(citedIn("No numbers.", [{ n: 1 }]), []);
});

test("a file in a folder with a long name goes by its own name", () => {
  assert.equal(shortPlace("Sample garden project with measurements, supplier quotes and joinery notes/promises.md"), "promises.md");
  for (const as of ["cafe-plan.md", "notes/plan.md", "A long title of a page that has no folder in it at all, only words", ""]) assert.equal(shortPlace(as), as);
});
