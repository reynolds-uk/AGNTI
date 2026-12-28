import { test } from "node:test";
import assert from "node:assert/strict";
import { RecordStore } from "../src/index.ts";
import { buildContext } from "../src/record/context.ts";

function open(): RecordStore {
  return new RecordStore({ path: ":memory:" });
}

function addSource(rec: RecordStore, title = "Context edge notes"): number {
  return rec.addSource({
    kind: "conversation",
    title,
    content: "Notes kept for the context edge tests.",
  });
}

function addNotes(rec: RecordStore, texts: string[], sourceId?: number) {
  const source = sourceId ?? addSource(rec);
  return texts.map((text) =>
    rec.save({ kind: "note", text, origin: "said", sourceId: source })
  );
}

function fakeStore(hits: unknown): RecordStore {
  return { search: () => hits } as unknown as RecordStore;
}

test("an empty question gives an empty pack with the default budget", () => {
  const rec = open();
  try {
    addNotes(rec, ["The roof budget is fixed."]);
    const empty = { text: "", sources: [], words: 0, budget: 600 };
    assert.deepEqual(buildContext(rec, ""), empty);
    assert.deepEqual(buildContext(rec, "   \n\t "), empty);
  } finally {
    rec.close();
  }
});

test("a question of one letter finds nothing even when the note has that letter", () => {
  const rec = open();
  try {
    addNotes(rec, ["A note about a cat."]);
    for (const question of ["a", "A", "é", "1"]) {
      const pack = buildContext(rec, question);
      assert.deepEqual(pack.sources, []);
      assert.equal(pack.text, "");
    }
  } finally {
    rec.close();
  }
});

test("a question of only punctuation or emoji gives no sources", () => {
  const rec = open();
  try {
    addNotes(rec, ['The note has "quotes", commas, and a full stop.']);
    for (const question of [
      "...", "?!.,;:—…()[]{}\"'", "🚀🎉☕", "--- ??? !!!",
    ]) {
      const pack = buildContext(rec, question);
      assert.deepEqual(pack.sources, []);
      assert.equal(pack.text, "");
      assert.equal(pack.words, 0);
    }
  } finally {
    rec.close();
  }
});

test("a question at the 2,000-character limit and one character past it both find their note", () => {
  const rec = open();
  try {
    const [note] = addNotes(rec, ["The roof budget is fixed."]);
    const base = "roof";
    const atLimit = base + " ".repeat(2000 - base.length);
    const onePast = base + " ".repeat(2001 - base.length);
    assert.equal(atLimit.length, 2000);
    assert.equal(onePast.length, 2001);
    assert.equal(buildContext(rec, atLimit).sources[0].id, note.id);
    assert.equal(buildContext(rec, onePast).sources[0].id, note.id);
  } finally {
    rec.close();
  }
});

test("a note at the 20,000-character record limit is found and one past it is refused", () => {
  const rec = open();
  try {
    const sourceId = addSource(rec);
    const prefix = "The roof is fixed. ";
    const atMax = prefix + "x".repeat(20_000 - prefix.length);
    assert.equal(atMax.length, 20_000);
    const note = rec.save({
      kind: "note",
      text: atMax,
      origin: "said",
      sourceId,
    });
    const pack = buildContext(rec, "roof");
    assert.equal(pack.sources[0].id, note.id);
    assert.equal(pack.sources[0].text, atMax);
    assert.ok(pack.text.includes("The roof is fixed."));

    const tooLong = prefix + "x".repeat(20_001 - prefix.length);
    assert.equal(tooLong.length, 20_001);
    assert.throws(
      () => rec.save({ kind: "note", text: tooLong, origin: "said", sourceId }),
      /CHECK|constraint|length/i,
    );
    assert.equal(buildContext(rec, "roof").sources.length, 1);
  } finally {
    rec.close();
  }
});

test("a question that is not text is refused with a plain TypeError", () => {
  const rec = open();
  try {
    addNotes(rec, ["The roof budget is fixed."]);
    for (const bad of [null, undefined, 42, true, {}, [], Symbol("q"), 1n]) {
      assert.throws(
        () => buildContext(rec, bad as unknown as string),
        TypeError,
      );
    }
  } finally {
    rec.close();
  }
});

// Fault: non-finite or wrong-type words and limit produced a NaN budget or sliced every note away.
test("missing or malformed option values fall back to safe numbers", () => {
  const rec = open();
  try {
    addNotes(rec, ["The roof budget is fixed."]);
    const withWords = (words: unknown) =>
      buildContext(rec, "roof", { words: words as number });
    const withLimit = (limit: unknown) =>
      buildContext(rec, "roof", { limit: limit as number });

    assert.equal(buildContext(rec, "roof").budget, 600);
    assert.equal(buildContext(rec, "roof", {}).budget, 600);
    assert.equal(buildContext(rec, "roof", { words: undefined }).budget, 600);
    for (const words of [NaN, "not a number", "500", null, {}, true]) {
      assert.equal(withWords(words).budget, 600);
    }
    assert.equal(withWords(Infinity).budget, 4000);
    assert.equal(withWords(-Infinity).budget, 50);
    assert.equal(withWords(100.9).budget, 100);
    assert.equal(withWords(-100).budget, 50);
    assert.equal(withWords(1_000_000).budget, 4000);

    for (const limit of [NaN, "not a number", null, {}, true]) {
      assert.equal(withLimit(limit).sources.length, 1);
    }
    assert.equal(withLimit(0).sources.length, 1);
  } finally {
    rec.close();
  }
});

test("null options and a missing or failing store give plain errors", () => {
  const rec = open();
  try {
    addNotes(rec, ["The roof budget is fixed."]);
    assert.throws(
      () => buildContext(rec, "roof", null as unknown as { words?: number }),
      TypeError,
    );
    assert.throws(
      () => buildContext(null as unknown as RecordStore, "roof"),
      TypeError,
    );
    assert.throws(
      () => buildContext({} as unknown as RecordStore, "roof"),
      TypeError,
    );

    const failing = {
      search() {
        throw new Error("search failed");
      },
    } as unknown as RecordStore;
    assert.throws(() => buildContext(failing, "roof"), /search failed/);
    assert.deepEqual(buildContext(failing, ""), {
      text: "",
      sources: [],
      words: 0,
      budget: 600,
    });
  } finally {
    rec.close();
  }
});

test("quotes, emoji and non-English letters in a note and question are kept exactly", () => {
  const rec = open();
  try {
    const noteText = 'She said "café" 🚀 and \'single\' — 日本語 Привет.';
    const [note] = addNotes(rec, [noteText]);
    const question = 'What about "café" 🚀 \'single\' — 日本語 Привет?';
    const pack = buildContext(rec, question);
    assert.equal(pack.sources[0].id, note.id);
    assert.equal(pack.sources[0].text, noteText);
    assert.ok(pack.text.includes(noteText));
    assert.ok(pack.text.includes('"café"'));
    assert.ok(pack.text.includes("🚀"));
    assert.ok(pack.text.includes("日本語"));
    assert.ok(pack.text.includes("Привет"));
  } finally {
    rec.close();
  }
});

test("words with accents and words in another script find their notes", () => {
  const rec = open();
  try {
    const [cafe] = addNotes(rec, [
      "We met at the café to review the résumé in München.",
    ]);
    const [mountain] = addNotes(rec, [
      "The mountain Эльбрус is near Привет and 日本語.",
    ]);

    const accented = buildContext(rec, "Where is the CAFÉ and résumé?");
    assert.ok(accented.sources.some((source) => source.id === cafe.id));

    const otherScript = buildContext(rec, "Что такое Эльбрус 日本語?");
    assert.ok(otherScript.sources.some((source) => source.id === mountain.id));
  } finally {
    rec.close();
  }
});

test("names such as toString and __proto__ stay plain words and do not pollute objects", () => {
  const rec = open();
  try {
    const sourceId = rec.addSource({
      kind: "conversation",
      title: "__proto__",
      content: "Edge names.",
    });
    const note = rec.save({
      kind: "note",
      text: "The __proto__ and toString constructor are plain names.",
      origin: "said",
      sourceId,
    });
    const pack = buildContext(rec, "toString __proto__ constructor");
    assert.equal(pack.sources[0].id, note.id);
    assert.equal(pack.sources[0].source.title, "__proto__");
    assert.ok(pack.text.includes("__proto__"));
    assert.ok(pack.text.includes("toString"));
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.getPrototypeOf(pack), Object.prototype);
    assert.equal(Object.getPrototypeOf(pack.sources[0]), Object.prototype);
  } finally {
    rec.close();
  }
});

test("repeated calls give the same pack and changing one result leaves the next alone", () => {
  const rec = open();
  try {
    addNotes(rec, [
      "The roof budget is fixed.",
      "The garage roof needs a new gutter.",
    ]);
    const first = buildContext(rec, "roof budget");
    const second = buildContext(rec, "roof budget");
    assert.deepEqual(first, second);
    assert.ok(first.sources.length > 0);

    first.text = "changed";
    first.sources[0].text = "changed";
    first.sources[0].source.title = "changed";
    first.sources.push(first.sources[0]);
    assert.deepEqual(buildContext(rec, "roof budget"), second);
  } finally {
    rec.close();
  }
});

test("search engine operators in a question are treated as plain words", () => {
  const rec = open();
  try {
    const [roof] = addNotes(rec, ["The roof budget is fixed."]);
    const [near] = addNotes(rec, ["The near side of the roof is dry."]);

    for (const question of [
      "roof OR budget",
      "roof AND budget NOT hidden",
      "roof* NEAR/2 budget",
      '"roof" (budget) -hidden word:roof',
      'roof OR "unmatched"',
      "roof NEAR budget",
    ]) {
      const pack = buildContext(rec, question);
      assert.ok(
        pack.sources.some((source) => source.id === roof.id),
        `${question} should find the roof note`,
      );
    }

    const nearPack = buildContext(rec, "NEAR roof");
    assert.equal(nearPack.sources[0].id, near.id);
  } finally {
    rec.close();
  }
});

// Fault: a search hit with missing fields, a wrong shape or a hostile getter threw instead of being skipped.
test("malformed, hostile or non-list search hits are skipped without throwing", () => {
  const rec = open();
  try {
    const sourceId = addSource(rec);
    const item = rec.save({
      kind: "note",
      text: "The roof is fixed.",
      origin: "said",
      sourceId,
    });
    const good = { item, match: "exact" };
    const hostileHit = {
      get item(): unknown {
        throw new Error("item read");
      },
      get match(): unknown {
        throw new Error("match read");
      },
    };
    const hostileText = {
      ...item,
      get text(): unknown {
        throw new Error("text read");
      },
    };
    const hostileSource = {
      ...item,
      source: {
        get title(): unknown {
          throw new Error("title read");
        },
      },
    };
    const badHits = [
      null,
      undefined,
      {},
      { item: null, match: "words" },
      { item: "not an item", match: "exact" },
      { item: { ...item, text: undefined }, match: "exact" },
      { item: { ...item, text: 42 }, match: "exact" },
      { item: { ...item, source: null }, match: "exact" },
      { item: { ...item, source: { ...item.source, title: undefined } }, match: "exact" },
      { item: { ...item, kind: "__proto__" }, match: "exact" },
      { item: { ...item, origin: "toString" }, match: "exact" },
      { item: { ...item, id: "toString" }, match: "exact" },
      hostileHit,
      { item: hostileText, match: "exact" },
      { item: hostileSource, match: "exact" },
    ];

    const pack = buildContext(fakeStore([...badHits, good]), "roof");
    assert.equal(pack.sources.length, 1);
    assert.equal(pack.sources[0].id, item.id);
    assert.ok(pack.text.includes("The roof is fixed."));

    for (const raw of [null, undefined, {}, "hits", 42]) {
      assert.deepEqual(buildContext(fakeStore(raw), "roof"), {
        text: "",
        sources: [],
        words: 0,
        budget: 600,
      });
    }

    const { proxy, revoke } = Proxy.revocable([good], {});
    revoke();
    assert.doesNotThrow(() => buildContext(fakeStore(proxy), "roof"));
    assert.deepEqual(buildContext(fakeStore(proxy), "roof"), {
      text: "",
      sources: [],
      words: 0,
      budget: 600,
    });
  } finally {
    rec.close();
  }
});

// Fault: a search hit missing its optional passage or locator returned undefined instead of null.
test("missing optional passage and locator fields are returned as null", () => {
  const rec = open();
  try {
    const sourceId = addSource(rec);
    const item = rec.save({
      kind: "note",
      text: "The roof is fixed.",
      origin: "said",
      sourceId,
    });
    const thin = {
      ...item,
      passage: undefined,
      source: { ...item.source, locator: undefined },
    };
    const pack = buildContext(fakeStore([{ item: thin, match: "exact" }]), "roof");
    assert.equal(pack.sources.length, 1);
    assert.equal(pack.sources[0].passage, null);
    assert.equal(pack.sources[0].source.locator, null);
  } finally {
    rec.close();
  }
});

test("superseded and undone notes are never returned", () => {
  const rec = open();
  try {
    const sourceId = addSource(rec);
    const old = rec.save({
      kind: "note",
      text: "The roof quote is old.",
      origin: "said",
      sourceId,
    });
    const current = rec.supersede(old.id, {
      kind: "note",
      text: "The roof quote is current.",
      origin: "said",
      sourceId,
    });
    const undone = rec.save({
      kind: "note",
      text: "The roof colour is blue.",
      origin: "said",
      sourceId,
    });
    assert.equal(rec.retract(undone.id, 300), true);

    const pack = buildContext(rec, "roof quote colour blue");
    const returned = pack.sources.map((source) => source.id);
    assert.ok(returned.includes(current.id));
    assert.ok(!returned.includes(old.id));
    assert.ok(!returned.includes(undone.id));
    assert.ok(!pack.sources.some((source) => source.text === old.text));
    assert.ok(!pack.sources.some((source) => source.text === undone.text));
  } finally {
    rec.close();
  }
});

test("ten thousand notes answer quickly and respect the note limits", () => {
  const rec = open();
  try {
    const sourceId = addSource(rec, "Large record");
    rec.db.exec("BEGIN");
    try {
      const insert = rec.db.prepare(
        `INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at)
         VALUES ('note', ?, 'said', ?, ?, ?)`,
      );
      const tick = Date.parse("2026-01-01T00:00:00Z");
      for (let i = 0; i < 10_000; i++) {
        const at = new Date(tick + i * 1000).toISOString();
        insert.run(`Note ${i} about the roof and the garden.`, sourceId, at, at);
      }
      rec.db.exec("COMMIT");
    } catch (error) {
      rec.db.exec("ROLLBACK");
      throw error;
    }

    const started = performance.now();
    const pack = buildContext(rec, "What did we decide about the roof?");
    const elapsed = performance.now() - started;
    assert.ok(elapsed < 500, `ten thousand notes took ${elapsed.toFixed(1)} ms`);
    assert.equal(pack.sources.length, 40);

    const capped = buildContext(rec, "roof", { limit: 999, words: 4000 });
    assert.equal(capped.sources.length, 200);
    assert.equal(buildContext(rec, "roof", { limit: 0 }).sources.length, 1);
  } finally {
    rec.close();
  }
});

// Fault: a question word past the record's LIKE pattern limit made buildContext throw; a word longer than the record text limit cannot match, so it is skipped.
test("a question word longer than any note is skipped while the other words still search", () => {
  const rec = open();
  try {
    const [note] = addNotes(rec, ["The roof budget is fixed."]);
    const longWord = "z".repeat(50_000);

    const pack = buildContext(rec, `roof ${longWord}`);
    assert.equal(pack.sources.length, 1);
    assert.equal(pack.sources[0].id, note.id);

    const onlyLong = buildContext(rec, longWord);
    assert.deepEqual(onlyLong, {
      text: "",
      sources: [],
      words: 0,
      budget: 600,
    });
  } finally {
    rec.close();
  }
});

test("a long note over the word budget is skipped while a shorter note after it still fits", () => {
  let time = Date.parse("2026-12-24T09:00:00Z");
  const rec = new RecordStore({
    path: ":memory:",
    now: () => new Date((time += 1000)).toISOString(),
  });
  try {
    const sourceId = addSource(rec);
    const short = rec.save({
      kind: "note",
      text: "A short roof note.",
      origin: "said",
      sourceId,
    });
    rec.save({
      kind: "note",
      text: "roof " + "word ".repeat(700),
      origin: "said",
      sourceId,
    });

    const pack = buildContext(rec, "roof", { words: 50, limit: 5 });
    assert.equal(pack.sources.length, 1);
    assert.equal(pack.sources[0].id, short.id);
    assert.equal(pack.sources[0].n, 1);
    assert.ok(pack.words <= 50);
  } finally {
    rec.close();
  }
});
