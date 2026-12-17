import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { FeedbackStore } from "../src/record/feedback.ts";

function clock() {
  let t = Date.parse("2026-12-15T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function tempRecord() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-feedback-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite") });
  return {
    store,
    feedback: new FeedbackStore(store.db, clock()),
    done: () => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("adds a note of each kind, trimmed", () => {
  const t = tempRecord();
  try {
    for (const kind of ["answer", "job", "screen"] as const) {
      const saved = t.feedback.add({ kind, about: `  ${kind}-1  `, note: "  not what I meant  " });
      assert.equal(saved.kind, kind);
      assert.equal(saved.about, `${kind}-1`);
      assert.equal(saved.note, "not what I meant");
      assert.equal(saved.closedAt, null);
      assert.ok(saved.createdAt);
    }
    assert.equal(t.feedback.add({ kind: "screen" }).about, null);
    assert.equal(t.feedback.add({ kind: "screen", note: "   " }).note, null);
  } finally {
    t.done();
  }
});

test("refuses a note or subject that is too long or a kind it does not know", () => {
  const t = tempRecord();
  try {
    assert.throws(() => t.feedback.add({ kind: "answer", about: "x".repeat(121) }), /about/);
    assert.throws(() => t.feedback.add({ kind: "answer", note: "x".repeat(501) }), /note/);
    assert.throws(() => t.feedback.add({ kind: "other" as never }), /unknown feedback kind/);
    assert.equal(t.feedback.countOpen(), 0);
  } finally {
    t.done();
  }
});

test("open lists newest first, and a close is kept once", () => {
  const t = tempRecord();
  try {
    const first = t.feedback.add({ kind: "answer", about: "chat-1", note: "wrong total" });
    const second = t.feedback.add({ kind: "job", about: "job-7" });
    assert.deepEqual(t.feedback.open().map((f) => f.id), [second.id, first.id]);
    assert.equal(t.feedback.countOpen(), 2);

    const closed = t.feedback.close(first.id)!;
    assert.ok(closed.closedAt);
    assert.equal(t.feedback.open().length, 1);
    assert.equal(t.feedback.countOpen(), 1);

    const again = t.feedback.close(first.id)!;
    assert.equal(again.closedAt, closed.closedAt);
    assert.equal(t.feedback.countOpen(), 1);
  } finally {
    t.done();
  }
});

test("the database refuses deletes, whoever asks", () => {
  const t = tempRecord();
  try {
    const saved = t.feedback.add({ kind: "screen", about: "screen-2", note: "the figure is wrong" });
    assert.throws(
      () => t.store.db.prepare("DELETE FROM feedback WHERE id = ?").run(saved.id),
      /never deleted/,
    );
    assert.equal(t.feedback.open().length, 1);
  } finally {
    t.done();
  }
});
