import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { buildContext } from "../src/record/context.ts";
import {
  isFramingWord,
  questionWords,
  tokenize,
  wordForms,
} from "../src/chat/question-words.ts";

function tempRecord(): { dir: string; rec: RecordStore } {
  const dir = mkdtempSync(join(tmpdir(), "agnti-question-words-edges-"));
  const rec = new RecordStore({ path: join(dir, "record.sqlite") });
  return { dir, rec };
}

function addNotes(rec: RecordStore, texts: string[]) {
  const sourceId = rec.addSource({
    kind: "conversation",
    title: "The owner's notes",
    content: "Notes kept for the edge tests.",
  });
  return texts.map((text) =>
    rec.save({ kind: "note", text, origin: "said", sourceId })
  );
}

function closeRecord(rec: RecordStore, dir: string): void {
  rec.close();
  rmSync(dir, { recursive: true, force: true });
}

test("an empty question gives no words and no notes", () => {
  assert.deepEqual(tokenize(""), []);
  assert.deepEqual(questionWords(""), []);
  assert.deepEqual(wordForms(""), []);

  const { dir, rec } = tempRecord();
  try {
    addNotes(rec, ["What did we do about the?"]);
    const pack = buildContext(rec, "");
    assert.deepEqual(pack.sources, []);
    assert.equal(pack.text, "");
    assert.equal(pack.words, 0);
    assert.equal(pack.budget, 600);
  } finally {
    closeRecord(rec, dir);
  }
});

test("a question of only stop words gives no words and no notes", () => {
  assert.deepEqual(questionWords("What did we do about the?"), []);
  assert.deepEqual(questionWords("please tell me how it happened"), []);

  const { dir, rec } = tempRecord();
  try {
    addNotes(rec, ["What did we do about the?", "The roof is here."]);
    const pack = buildContext(rec, "What did we do about the?");
    assert.deepEqual(pack.sources, []);
    assert.equal(pack.text, "");
  } finally {
    closeRecord(rec, dir);
  }
});

test("punctuation only gives no words", () => {
  assert.deepEqual(tokenize("?!.,;:—…()[]{}\"'"), []);
  assert.deepEqual(questionWords("... --- ??? !!!"), []);
  assert.deepEqual(wordForms("!!!"), []);
});

test("numbers and dates keep their digits as separate words and find their note", () => {
  assert.deepEqual(
    tokenize("The 5th of May 2026 at 14:30."),
    ["the", "5th", "of", "may", "2026", "at", "14", "30"],
  );
  assert.deepEqual(questionWords("5th of May 2026"), ["5th", "may", "2026"]);
  assert.deepEqual(questionWords("2026-12-19"), ["2026", "12", "19"]);
  assert.deepEqual(questionWords("count 42"), ["count", "42"]);
  assert.deepEqual(questionWords("route 5"), ["route"]);

  const { dir, rec } = tempRecord();
  try {
    const [inspection, code] = addNotes(rec, [
      "The inspection is on the 5th of May 2026.",
      "The code is 2026-12-19 and the count is 42.",
    ]);
    const datePack = buildContext(rec, "5th of May 2026");
    assert.equal(datePack.sources[0].id, inspection.id);
    const codePack = buildContext(rec, "2026-12-19");
    assert.equal(codePack.sources[0].id, code.id);
    const numberPack = buildContext(rec, "42");
    assert.equal(numberPack.sources[0].id, code.id);
  } finally {
    closeRecord(rec, dir);
  }
});

test("accented and non-English words survive lowercasing and find their note", () => {
  assert.deepEqual(
    tokenize("Café RÉSUMÉ 日本語 Привет"),
    ["café", "résumé", "日本語", "привет"],
  );
  assert.deepEqual(questionWords("Where is the café 日本語?"), ["café", "日本語"]);

  const { dir, rec } = tempRecord();
  try {
    const [cafe] = addNotes(rec, [
      "We met at the café to review the résumé.",
      "A different note about the roof.",
    ]);
    const pack = buildContext(rec, "Where is the café?");
    assert.equal(pack.sources[0].id, cafe.id);
  } finally {
    closeRecord(rec, dir);
  }
});

test("quotes around words are dropped and both plain and curly quoted words are found", () => {
  assert.deepEqual(
    tokenize("\"roof\" and 'garden' and “budget”"),
    ["roof", "and", "garden", "and", "budget"],
  );
  assert.deepEqual(
    questionWords("\"roof\" and 'garden' and “budget”"),
    ["roof", "garden", "budget"],
  );
  assert.equal(wordForms("\"café\"")[0], "café");

  const { dir, rec } = tempRecord();
  try {
    const [sign] = addNotes(rec, ['The sign says "roof" by the garden.']);
    const quotedRoof = buildContext(rec, '"roof"');
    assert.ok(quotedRoof.sources.some((s) => s.id === sign.id));
    const quotedGarden = buildContext(rec, "'garden'");
    assert.ok(quotedGarden.sources.some((s) => s.id === sign.id));
  } finally {
    closeRecord(rec, dir);
  }
});

test("emoji are ignored while letters beside them stay", () => {
  assert.deepEqual(
    tokenize("roof🚀garden ☕ 日本語"),
    ["roof", "garden", "日本語"],
  );
  assert.deepEqual(questionWords("🚀 roof 🎉 roof"), ["roof"]);
  assert.deepEqual(questionWords("🚀🎉☕"), []);
  assert.deepEqual(wordForms("🎉"), []);
});

test("the same word many times counts once and finds its note", () => {
  assert.deepEqual(
    questionWords("Roof budget roof ROOF budget garden roof"),
    ["roof", "budget", "garden"],
  );

  const { dir, rec } = tempRecord();
  try {
    const [roof] = addNotes(rec, [
      "The roof budget is fixed.",
      "Plant the garden in spring.",
    ]);
    const pack = buildContext(rec, "roof roof ROOF roof");
    assert.deepEqual(pack.sources.map((s) => s.id), [roof.id]);
  } finally {
    closeRecord(rec, dir);
  }
});

test("sixteen different words are kept and a seventeenth is left out", () => {
  const words = [
    "alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel",
    "india", "juliet", "kilo", "lima", "mike", "november", "oscar", "papa",
    "quebec",
  ];
  assert.equal(questionWords(words.slice(0, 16).join(" ")).length, 16);
  assert.deepEqual(questionWords(words.slice(0, 16).join(" ")), words.slice(0, 16));
  assert.deepEqual(questionWords(words.join(" ")), words.slice(0, 16));
});

test("a 2,000-character question and one of 2,001 characters both pick their words", () => {
  const base = "roof garden";
  const atMax = base + " ".repeat(2000 - base.length);
  const onePast = base + " ".repeat(2001 - base.length);
  assert.equal(atMax.length, 2000);
  assert.equal(onePast.length, 2001);
  assert.deepEqual(questionWords(atMax), ["roof", "garden"]);
  assert.deepEqual(questionWords(onePast), ["roof", "garden"]);

  const { dir, rec } = tempRecord();
  try {
    const [note] = addNotes(rec, ["The roof garden opens in spring."]);
    assert.equal(buildContext(rec, atMax).sources[0].id, note.id);
    assert.equal(buildContext(rec, onePast).sources[0].id, note.id);
  } finally {
    closeRecord(rec, dir);
  }
});

test("a 5,000-character question finds a note by its words", () => {
  const question = "roof ".repeat(1000);
  assert.equal(question.length, 5000);
  assert.deepEqual(questionWords(question), ["roof"]);

  const { dir, rec } = tempRecord();
  try {
    const [note] = addNotes(rec, ["The roof budget is fixed."]);
    const pack = buildContext(rec, question);
    assert.equal(pack.sources[0].id, note.id);
  } finally {
    closeRecord(rec, dir);
  }
});

// Fault fixed: wordForms made 16 long forms for a 5,000-character word ending in "ly", so the joined query passed the record's LIKE limit and buildContext threw.
test("a single 5,000-character word does not overflow the search", () => {
  const longWord = "ly".repeat(2500);
  assert.equal(longWord.length, 5000);
  assert.deepEqual(questionWords(longWord), [longWord]);
  assert.deepEqual(wordForms(longWord), [longWord]);

  const { dir, rec } = tempRecord();
  try {
    addNotes(rec, ["The roof budget is fixed."]);
    const pack = buildContext(rec, longWord);
    assert.deepEqual(pack.sources, []);
    assert.equal(pack.text, "");
  } finally {
    closeRecord(rec, dir);
  }
});

test("wordForms puts the word itself first and includes close forms", () => {
  const decided = wordForms("decided");
  assert.equal(decided[0], "decided");
  assert.ok(decided.includes("decision"));
  assert.ok(decided.length <= 16);

  const agreed = wordForms("agreed");
  assert.equal(agreed[0], "agreed");
  assert.ok(agreed.includes("agreement"));

  assert.deepEqual(wordForms(""), []);
  assert.deepEqual(wordForms("a"), []);
  assert.deepEqual(wordForms("!!!"), []);
});

test("repeated calls give the same words and leave no state behind", () => {
  const first = questionWords("Roof budget roof");
  const second = questionWords("Roof budget roof");
  assert.deepEqual(first, second);
  first.push("changed");
  assert.deepEqual(questionWords("Roof budget roof"), ["roof", "budget"]);

  const forms = wordForms("decided");
  const sameForms = wordForms("decided");
  assert.deepEqual(forms, sameForms);
  forms.length = 0;
  assert.deepEqual(wordForms("decided"), sameForms);

  assert.deepEqual(tokenize("Café 42"), tokenize("Café 42"));

  const { dir, rec } = tempRecord();
  try {
    addNotes(rec, ["The roof budget is fixed."]);
    assert.deepEqual(buildContext(rec, "roof budget"), buildContext(rec, "roof budget"));
  } finally {
    closeRecord(rec, dir);
  }
});

test("isFramingWord recognises framing words and refuses wrong types without throwing", () => {
  assert.equal(isFramingWord("decided"), true);
  assert.equal(isFramingWord("decision"), true);
  assert.equal(isFramingWord("agreed"), true);
  assert.equal(isFramingWord("roof"), false);
  assert.equal(isFramingWord(""), false);
  assert.equal(isFramingWord("café"), false);
  for (const bad of [null, undefined, 42, {}, []]) {
    assert.equal(isFramingWord(bad as unknown as string), false);
  }
});

test("tokenize throws TypeError for wrong input types", () => {
  for (const bad of [null, undefined, 42, true, {}, [], Symbol("x")]) {
    assert.throws(() => tokenize(bad as unknown as string), TypeError);
  }
});

test("questionWords throws TypeError for wrong input types", () => {
  for (const bad of [null, undefined, 42, true, {}, [], Symbol("x")]) {
    assert.throws(() => questionWords(bad as unknown as string), TypeError);
  }
});

test("wordForms throws TypeError for wrong input types", () => {
  for (const bad of [null, undefined, 42, true, {}, [], Symbol("x")]) {
    assert.throws(() => wordForms(bad as unknown as string), TypeError);
  }
});

test("buildContext throws TypeError for a question that is not a string", () => {
  const { dir, rec } = tempRecord();
  try {
    addNotes(rec, ["The roof budget is fixed."]);
    for (const bad of [null, undefined, 42, {}, []]) {
      assert.throws(
        () => buildContext(rec, bad as unknown as string),
        TypeError,
      );
    }
  } finally {
    closeRecord(rec, dir);
  }
});

test("buildContext throws TypeError for null options and accepts missing options", () => {
  const { dir, rec } = tempRecord();
  try {
    addNotes(rec, ["The roof budget is fixed."]);
    assert.throws(
      () => buildContext(rec, "roof", null as unknown as { words?: number }),
      TypeError,
    );
    assert.equal(buildContext(rec, "roof", undefined).budget, 600);
  } finally {
    closeRecord(rec, dir);
  }
});

test("buildContext does not search for an empty question and passes on a search error", () => {
  const failingStore = {
    search() {
      throw new Error("search failed");
    },
  } as unknown as RecordStore;
  const empty = buildContext(failingStore, "");
  assert.deepEqual(empty.sources, []);
  assert.equal(empty.text, "");
  assert.throws(() => buildContext(failingStore, "roof"), /search failed/);
  assert.throws(
    () => buildContext(null as unknown as RecordStore, "roof"),
    TypeError,
  );
});

test("buildContext clamps the word budget between 50 and 4,000 words", () => {
  const { dir, rec } = tempRecord();
  try {
    addNotes(rec, ["The roof budget is fixed."]);
    assert.equal(buildContext(rec, "roof", { words: -100 }).budget, 50);
    assert.equal(buildContext(rec, "roof", { words: 49 }).budget, 50);
    assert.equal(buildContext(rec, "roof", { words: 50 }).budget, 50);
    assert.equal(buildContext(rec, "roof", { words: 4000 }).budget, 4000);
    assert.equal(buildContext(rec, "roof", { words: 4001 }).budget, 4000);
    assert.equal(buildContext(rec, "roof", { words: 1_000_000 }).budget, 4000);
  } finally {
    closeRecord(rec, dir);
  }
});

test("buildContext clamps the number of notes between 1 and 200", () => {
  const { dir, rec } = tempRecord();
  try {
    addNotes(rec, ["The roof budget is fixed.", "The roof gutter is clean."]);
    assert.equal(buildContext(rec, "roof", { limit: -5 }).sources.length, 1);
    assert.equal(buildContext(rec, "roof", { limit: 0 }).sources.length, 1);
    assert.equal(buildContext(rec, "roof", { limit: 999 }).sources.length, 2);
  } finally {
    closeRecord(rec, dir);
  }
});
