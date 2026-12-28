import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { FeedbackStore, listMisses } from "../src/record/feedback.ts";

function clock(start = "2026-12-24T09:00:00.000Z", stepMs = 60_000) {
  let t = Date.parse(start);
  return {
    now: () => {
      const value = new Date(t).toISOString();
      t += stepMs;
      return value;
    },
    set: (iso: string) => {
      t = Date.parse(iso);
    },
  };
}

function fixedClock(iso = "2026-12-24T09:00:00.000Z") {
  return { now: () => iso, set: () => {} };
}

function tempRecord(c = clock()) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-feedback-edges-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: c.now });
  const feedback = new FeedbackStore(store.db, c.now);
  return {
    dir,
    store,
    feedback,
    clock: c,
    done: () => {
      try {
        store.close();
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

function plainError(pattern: RegExp): (error: unknown) => boolean {
  return (error) =>
    error instanceof Error && !(error instanceof TypeError) && pattern.test(error.message);
}

test("an empty note keeps null fields and an empty string is the same as absent", () => {
  const t = tempRecord();
  try {
    const bare = t.feedback.add({ kind: "screen" });
    assert.equal(bare.kind, "screen");
    assert.equal(bare.about, null);
    assert.equal(bare.note, null);
    assert.equal(bare.closedAt, null);
    assert.ok(bare.createdAt);

    const blank = t.feedback.add({
      kind: "screen",
      about: "",
      note: "",
      asked: "",
      answered: "",
      model: "",
    });
    assert.equal(blank.about, null);
    assert.equal(blank.note, null);

    const misses = listMisses(t.store.db);
    assert.equal(misses.length, 2);
    for (const miss of misses) {
      assert.equal(miss.about, null);
      assert.equal(miss.note, null);
      assert.equal(miss.asked, null);
      assert.equal(miss.answered, null);
      assert.equal(miss.model, null);
    }
  } finally {
    t.done();
  }
});

test("missing fields become null while a missing kind is a plain error", () => {
  const t = tempRecord();
  try {
    assert.throws(
      () => t.feedback.add({} as never),
      plainError(/unknown feedback kind: undefined/),
    );
    const saved = t.feedback.add({ kind: "answer", note: "only a note" });
    assert.equal(saved.about, null);
    assert.equal(saved.note, "only a note");

    const [miss] = listMisses(t.store.db);
    assert.equal(miss.kind, "answer");
    assert.equal(miss.about, null);
    assert.equal(miss.asked, null);
    assert.equal(miss.answered, null);
    assert.equal(miss.model, null);
    assert.equal(miss.note, "only a note");
  } finally {
    t.done();
  }
});

test("the largest allowed fields are kept whole and one past each limit is refused", () => {
  const t = tempRecord();
  try {
    const longest = {
      kind: "answer" as const,
      about: "a".repeat(120),
      note: "n".repeat(500),
      asked: "q".repeat(4000),
      answered: "r".repeat(20000),
      model: "m".repeat(200),
    };
    const saved = t.feedback.add(longest);
    assert.equal(saved.about, longest.about);
    assert.equal(saved.note, longest.note);

    const [miss] = listMisses(t.store.db);
    assert.equal(miss.about, longest.about);
    assert.equal(miss.note, longest.note);
    assert.equal(miss.asked, longest.asked);
    assert.equal(miss.answered, longest.answered);
    assert.equal(miss.model, longest.model);

    const over: [Record<string, string>, RegExp][] = [
      [{ about: "a".repeat(121) }, /about is longer than 120 characters/],
      [{ note: "n".repeat(501) }, /note is longer than 500 characters/],
      [{ asked: "q".repeat(4001) }, /asked is longer than 4000 characters/],
      [{ answered: "r".repeat(20001) }, /answered is longer than 20000 characters/],
      [{ model: "m".repeat(201) }, /model is longer than 200 characters/],
    ];
    for (const [fields, pattern] of over) {
      assert.throws(
        () => t.feedback.add({ kind: "answer", ...fields }),
        plainError(pattern),
      );
    }
    assert.equal(t.feedback.countOpen(), 1);
  } finally {
    t.done();
  }
});

// Fault: the length check counted UTF-16 units, so an emoji counted twice and 120 emoji were refused.
test("an emoji counts as one character at each limit and one past it is refused", () => {
  const t = tempRecord();
  try {
    const emoji = "😀";
    const saved = t.feedback.add({
      kind: "answer",
      about: emoji.repeat(120),
      note: emoji.repeat(500),
    });
    assert.equal(saved.about, emoji.repeat(120));
    assert.equal(saved.note, emoji.repeat(500));

    assert.throws(
      () => t.feedback.add({ kind: "answer", about: emoji.repeat(121) }),
      plainError(/about is longer than 120 characters/),
    );
    assert.throws(
      () => t.feedback.add({ kind: "answer", note: emoji.repeat(501) }),
      plainError(/note is longer than 500 characters/),
    );
    assert.equal(t.feedback.countOpen(), 1);
  } finally {
    t.done();
  }
});

test("quotes, emoji and non-English letters are kept exactly", () => {
  const t = tempRecord();
  try {
    const about = 'He said "hi" and \'bye\' — 東京 😀';
    const note = '  "quoted" café 日本語 Привет العربية 🎉  ';
    const asked = 'Was it "this" or that? 日本語';
    const answered = "نعم، الجواب صحيح — café ✓ 😀";
    const model = 'model-日本語-😀-"1"';
    const saved = t.feedback.add({ kind: "answer", about, note, asked, answered, model });
    assert.equal(saved.about, about);
    assert.equal(saved.note, note.trim());

    const [miss] = listMisses(t.store.db);
    assert.equal(miss.about, about);
    assert.equal(miss.note, note.trim());
    assert.equal(miss.asked, asked);
    assert.equal(miss.answered, answered);
    assert.equal(miss.model, model);
  } finally {
    t.done();
  }
});

test("names such as toString and __proto__ stay plain text and never pollute objects", () => {
  const t = tempRecord();
  try {
    const parsed = JSON.parse(
      '{"kind":"screen","about":"toString","note":"__proto__",' +
        '"__proto__":{"polluted":true},"toString":"not-a-kind"}',
    );
    const first = t.feedback.add(parsed);
    assert.equal(first.kind, "screen");
    assert.equal(first.about, "toString");
    assert.equal(first.note, "__proto__");

    const keyless = Object.create(null) as Record<string, unknown>;
    keyless.kind = "answer";
    keyless.about = "__proto__";
    keyless.asked = "constructor";
    keyless.answered = "hasOwnProperty";
    keyless.model = "toString";
    const second = t.feedback.add(keyless as unknown as Parameters<FeedbackStore["add"]>[0]);

    assert.equal(({} as Record<string, unknown>).polluted, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, "polluted"), false);

    const misses = listMisses(t.store.db);
    assert.equal(misses.length, 2);
    const found = misses.find((miss) => miss.id === second.id)!;
    assert.equal(found.about, "__proto__");
    assert.equal(found.asked, "constructor");
    assert.equal(found.answered, "hasOwnProperty");
    assert.equal(found.model, "toString");
  } finally {
    t.done();
  }
});

// Fault: a field that was not text threw a TypeError from .trim() instead of a plain error.
test("wrong field types are plain errors and nothing is stored", () => {
  const t = tempRecord();
  try {
    const badValues: unknown[] = [
      null,
      42,
      true,
      {},
      [],
      new String("x"),
      Symbol("x"),
      1n,
      () => "x",
      {
        trim() {
          throw new Error("boom");
        },
        toString() {
          throw new Error("boom");
        },
      },
    ];
    for (const field of ["about", "note", "asked", "question", "answered", "answer", "model"]) {
      for (const bad of badValues) {
        assert.throws(
          () => t.feedback.add({ kind: "screen", [field]: bad } as never),
          plainError(/must be text/),
        );
      }
    }
    assert.equal(t.feedback.countOpen(), 0);
    assert.deepEqual(listMisses(t.store.db), []);
  } finally {
    t.done();
  }
});

// Fault: null, wrong shapes and hostile getters threw raw TypeErrors instead of a plain error.
test("missing or wrong-shaped input and hostile objects are refused plainly", () => {
  const t = tempRecord();
  try {
    const hostile = {
      get kind(): string {
        throw new Error("boom");
      },
    };
    const proxied = new Proxy(
      {},
      {
        get() {
          throw new Error("boom");
        },
        getOwnPropertyDescriptor() {
          throw new Error("boom");
        },
      },
    );
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const badInputs: unknown[] = [
      undefined,
      null,
      42,
      "answer",
      true,
      [],
      () => "screen",
      Symbol("x"),
      1n,
      new String("answer"),
      new Date(),
      Object.create(null),
      { kind: "other" },
      hostile,
      proxied,
      revoked.proxy,
    ];
    const add = t.feedback.add as (value: unknown) => unknown;
    for (const bad of badInputs) {
      assert.throws(
        () => add(bad),
        plainError(/feedback must be an object|unknown feedback kind/),
      );
    }
    assert.equal(t.feedback.countOpen(), 0);
  } finally {
    t.done();
  }
});

test("a kind outside answer, job and screen is refused with its name or type", () => {
  const t = tempRecord();
  try {
    for (const kind of ["other", "ANSWER", "", "toString", "__proto__"]) {
      assert.throws(
        () => t.feedback.add({ kind } as never),
        plainError(new RegExp(`unknown feedback kind: ${kind}`)),
      );
    }
    for (const kind of [null, 42, true, {}, [], Symbol("x")]) {
      assert.throws(
        () => t.feedback.add({ kind } as never),
        plainError(/unknown feedback kind:/),
      );
    }
    assert.equal(t.feedback.countOpen(), 0);
  } finally {
    t.done();
  }
});

test("text of only spaces is absent at the limit and one past it", () => {
  const t = tempRecord();
  try {
    const cases: Record<string, string>[] = [
      { about: " ".repeat(120) },
      { about: " ".repeat(121) },
      { note: " ".repeat(500) },
      { note: " ".repeat(501) },
      { asked: " ".repeat(4000) },
      { asked: " ".repeat(4001) },
      { answered: " ".repeat(20000) },
      { answered: " ".repeat(20001) },
      { model: " ".repeat(200) },
      { model: " ".repeat(201) },
    ];
    for (const fields of cases) {
      const saved = t.feedback.add({ kind: "screen", ...fields });
      assert.equal(saved.about, null);
      assert.equal(saved.note, null);
    }
    const misses = listMisses(t.store.db);
    assert.equal(misses.length, cases.length);
    for (const miss of misses) {
      assert.equal(miss.about, null);
      assert.equal(miss.note, null);
      assert.equal(miss.asked, null);
      assert.equal(miss.answered, null);
      assert.equal(miss.model, null);
    }
  } finally {
    t.done();
  }
});

test("feedback on an answer that does not exist is still kept with its own words", () => {
  const t = tempRecord();
  try {
    const saved = t.feedback.add({
      kind: "answer",
      about: "answer-that-does-not-exist-999",
      note: "this answer was wrong",
      asked: "What did I ask?",
      answered: "The wrong answer",
      model: "some-model",
    });
    assert.equal(saved.about, "answer-that-does-not-exist-999");
    assert.deepEqual(t.feedback.get(saved.id), saved);

    const job = t.feedback.add({ kind: "job", about: "no-such-job", note: "bad job" });
    const misses = listMisses(t.store.db);
    assert.equal(misses.length, 2);
    const answerMiss = misses.find((miss) => miss.id === saved.id)!;
    assert.equal(answerMiss.asked, "What did I ask?");
    assert.equal(answerMiss.answered, "The wrong answer");
    assert.equal(answerMiss.model, "some-model");

    const jobMiss = misses.find((miss) => miss.id === job.id)!;
    assert.equal(jobMiss.asked, "no-such-job");
    assert.equal(jobMiss.answered, null);
    assert.equal(jobMiss.model, null);
  } finally {
    t.done();
  }
});

test("the same feedback twice is kept as two rows in newest-first order", () => {
  const t = tempRecord(fixedClock());
  try {
    const input = { kind: "screen" as const, about: "same", note: "same note" };
    const first = t.feedback.add(input);
    const second = t.feedback.add(input);
    assert.notEqual(first.id, second.id);
    assert.equal(first.note, second.note);
    assert.deepEqual(t.feedback.open().map((f) => f.id), [second.id, first.id]);
    assert.equal(listMisses(t.store.db).length, 2);
  } finally {
    t.done();
  }
});

test("repeated reads give the same answer and do not share returned lists or objects", () => {
  const t = tempRecord();
  try {
    t.feedback.add({ kind: "answer", about: "first", note: "one" });
    const saved = t.feedback.add({ kind: "answer", about: "second", note: "two" });

    const firstList = listMisses(t.store.db);
    const secondList = listMisses(t.store.db);
    assert.deepEqual(secondList, firstList);
    firstList[0].note = "changed";
    firstList.pop();
    assert.deepEqual(listMisses(t.store.db), secondList);

    const firstOpen = t.feedback.open();
    const secondOpen = t.feedback.open();
    assert.deepEqual(secondOpen, firstOpen);
    firstOpen[0].note = "changed";
    firstOpen.pop();
    assert.deepEqual(t.feedback.open(), secondOpen);

    const firstGet = t.feedback.get(saved.id)!;
    const secondGet = t.feedback.get(saved.id)!;
    assert.deepEqual(secondGet, firstGet);
    firstGet.note = "changed";
    assert.deepEqual(t.feedback.get(saved.id), secondGet);
    assert.equal(t.feedback.countOpen(), 2);
  } finally {
    t.done();
  }
});

test("text with Markdown and HTML is kept and returned as plain text", () => {
  const t = tempRecord();
  try {
    const about = "# Heading **bold**";
    const note = "# Heading\n\n- **bold** and _italic_ [link](https://example.com) `code`";
    const asked = "What about [click](https://example.com) and `code`?";
    const answered = '<script>alert("x")</script> <b>bold</b> &amp;';
    const model = "<b>model</b>";
    const saved = t.feedback.add({ kind: "answer", about, note, asked, answered, model });
    assert.equal(saved.about, about);
    assert.equal(saved.note, note);

    const [miss] = listMisses(t.store.db);
    assert.equal(miss.about, about);
    assert.equal(miss.note, note);
    assert.equal(miss.asked, asked);
    assert.equal(miss.answered, answered);
    assert.equal(miss.model, model);
    assert.ok(miss.answered.includes("<b>bold</b>"));
    assert.ok(miss.answered.includes("<script>"));
  } finally {
    t.done();
  }
});

test("five thousand kept entries list newest first while open lists only open ones newest first", () => {
  const t = tempRecord();
  try {
    const insert = t.store.db.prepare(
      "INSERT INTO feedback (kind, about, note, created_at, closed_at) VALUES ('screen', ?, ?, ?, ?)",
    );
    const base = Date.parse("2026-11-01T00:00:00.000Z");
    t.store.db.exec("BEGIN");
    try {
      for (let i = 0; i < 5000; i++) {
        const at = new Date(base + i * 1000).toISOString();
        insert.run(`entry ${i}`, `note ${i}`, at, i % 2 === 0 ? at : null);
      }
      t.store.db.exec("COMMIT");
    } catch (error) {
      t.store.db.exec("ROLLBACK");
      throw error;
    }

    const all = listMisses(t.store.db);
    assert.equal(all.length, 5000);
    assert.equal(all[0].id, 5000);
    assert.equal(all[4999].id, 1);
    for (let i = 1; i < all.length; i++) {
      assert.ok(all[i - 1].id > all[i].id);
    }

    const open = t.feedback.open();
    assert.equal(open.length, 2500);
    assert.equal(open[0].id, 5000);
    assert.equal(open[open.length - 1].id, 2);
    for (let i = 1; i < open.length; i++) {
      assert.ok(open[i - 1].id > open[i].id);
    }
    assert.ok(open.every((feedback) => feedback.closedAt === null));
  } finally {
    t.done();
  }
});

test("every text field has its own limit named in the error", () => {
  const t = tempRecord();
  try {
    const cases: [Record<string, string>, RegExp][] = [
      [{ about: "a".repeat(121) }, /about is longer than 120 characters/],
      [{ note: "n".repeat(501) }, /note is longer than 500 characters/],
      [{ asked: "q".repeat(4001) }, /asked is longer than 4000 characters/],
      [{ question: "q".repeat(4001) }, /asked is longer than 4000 characters/],
      [{ answered: "r".repeat(20001) }, /answered is longer than 20000 characters/],
      [{ answer: "r".repeat(20001) }, /answered is longer than 20000 characters/],
      [{ model: "m".repeat(201) }, /model is longer than 200 characters/],
    ];
    for (const [fields, pattern] of cases) {
      assert.throws(
        () => t.feedback.add({ kind: "answer", ...fields }),
        plainError(pattern),
      );
    }
    assert.equal(t.feedback.countOpen(), 0);
  } finally {
    t.done();
  }
});

test("question and answer are kept as aliases for asked and answered", () => {
  const t = tempRecord();
  try {
    t.feedback.add({
      kind: "answer",
      about: "subject",
      question: "Alias question",
      answer: "Alias answer",
    });
    const own = t.feedback.add({
      kind: "answer",
      asked: "Own question",
      question: "Ignored question",
      answered: "Own answer",
      answer: "Ignored answer",
    });
    const misses = listMisses(t.store.db);
    const alias = misses.find((miss) => miss.id !== own.id)!;
    assert.equal(alias.asked, "Alias question");
    assert.equal(alias.answered, "Alias answer");
    const ownMiss = misses.find((miss) => miss.id === own.id)!;
    assert.equal(ownMiss.asked, "Own question");
    assert.equal(ownMiss.answered, "Own answer");
  } finally {
    t.done();
  }
});

test("the hundred and first note in a day is refused with the FeedbackLimit error", () => {
  const t = tempRecord(fixedClock());
  try {
    for (let i = 0; i < 100; i++) {
      t.feedback.add({ kind: "answer", about: "chat-1", note: `note ${i}` });
    }
    assert.throws(
      () => t.feedback.add({ kind: "answer", about: "chat-1", note: "one too many" }),
      (error: unknown) =>
        error instanceof Error &&
        !(error instanceof TypeError) &&
        error.name === "FeedbackLimit" &&
        error.message === "100 notes today is the limit",
    );
    assert.equal(t.feedback.countOpen(), 100);
    assert.equal(listMisses(t.store.db).length, 100);
  } finally {
    t.done();
  }
});

test("reading or closing a note that does not exist answers null and closing is idempotent", () => {
  const t = tempRecord();
  try {
    assert.equal(t.feedback.get(999), null);
    assert.equal(t.feedback.close(999), null);
    const saved = t.feedback.add({ kind: "screen", about: "screen-1", note: "wrong" });
    assert.equal(t.feedback.close(0), null);
    assert.equal(t.feedback.close(-1), null);
    assert.equal(t.feedback.close(1.5), null);
    assert.equal(t.feedback.close("1" as unknown as number), null);
    assert.equal(t.feedback.get("1" as unknown as number), null);

    const closed = t.feedback.close(saved.id)!;
    assert.ok(closed.closedAt);
    const again = t.feedback.close(saved.id)!;
    assert.equal(again.closedAt, closed.closedAt);
    assert.equal(t.feedback.countOpen(), 0);
  } finally {
    t.done();
  }
});

// Fault: listing an empty record without a feedback table threw a raw SQLite error, and null options threw a TypeError.
test("listing an empty record or one without a feedback table answers empty, and missing options are safe", () => {
  const t = tempRecord();
  try {
    assert.deepEqual(listMisses(t.store.db), []);
    assert.deepEqual(listMisses(t.store.db, null as never), []);
    assert.deepEqual(listMisses(t.store.db, undefined), []);
    t.feedback.add({ kind: "screen", note: "a note" });
    assert.equal(listMisses(t.store.db, null as never).length, 1);
    assert.equal(listMisses(t.store.db, { since: 42 as never }).length, 1);
    assert.deepEqual(listMisses(t.store.db, { since: "not-a-day" }), []);
    t.store.db.exec("DROP TABLE feedback");
    assert.deepEqual(listMisses(t.store.db), []);
  } finally {
    t.done();
  }
});

// Fault: listing misses from a wrong database shape threw a raw TypeError instead of a plain error.
test("the record database must be a usable shape and wrong shapes are plain errors", () => {
  const badDbs: unknown[] = [
    undefined,
    null,
    42,
    "db",
    true,
    {},
    [],
    () => {},
    new String("db"),
    { prepare: 42 },
    {
      get prepare(): never {
        throw new Error("boom");
      },
    },
  ];
  for (const bad of badDbs) {
    assert.throws(
      () => listMisses(bad as never),
      plainError(/not available/),
    );
    assert.throws(
      () => new FeedbackStore(bad as never),
      plainError(/not available/),
    );
  }
});

// Fault: adding detail to a record whose feedback_context table lacked the model column failed after writing the feedback row.
test("detail is still kept on a record whose feedback_context table is from an older schema", () => {
  const t = tempRecord();
  try {
    t.store.db.exec(`
      CREATE TABLE feedback_context (
        feedback_id INTEGER PRIMARY KEY,
        asked TEXT,
        answered TEXT
      );
    `);
    const saved = t.feedback.add({
      kind: "answer",
      about: "old record",
      asked: "Old question",
      answered: "Old answer",
      model: "old-model",
    });
    assert.equal(saved.id, 1);
    const [miss] = listMisses(t.store.db);
    assert.equal(miss.asked, "Old question");
    assert.equal(miss.answered, "Old answer");
    assert.equal(miss.model, "old-model");
  } finally {
    t.done();
  }
});
