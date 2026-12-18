import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { todayBody, briefBody } from "../src/http/today-routes.ts";

function clock(time: { value: number }) {
  return () => new Date(time.value).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-today-"));
  const time = { value: Date.parse("2026-12-17T09:00:00Z") };
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock(time) });
  const done = () => {
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, done };
}

test("today and the brief return 200 on an empty record", () => {
  const { store, done } = open();
  try {
    const now = new Date("2026-12-17T09:00:00Z");
    const today = todayBody(store.db, now);
    assert.equal(today.status, 200);
    assert.deepEqual(today.body, {
      approvals: [],
      needsYou: [],
      failed: [],
      running: [],
      stuck: [],
      commitments: [],
    });

    const brief = briefBody(store.db, now);
    assert.equal(brief.status, 200);
    assert.equal(
      (brief.body as { headline: string }).headline,
      "Nothing needs you this morning.",
    );
    assert.deepEqual((brief.body as { sections: unknown }).sections, []);
  } finally {
    store.close();
    done();
  }
});

test("the brief gives madeAt as the given time", () => {
  const { store, done } = open();
  try {
    const now = new Date("2026-12-17T09:00:00Z");
    const brief = briefBody(store.db, now);
    assert.equal((brief.body as { madeAt: string }).madeAt, "2026-12-17T09:00:00.000Z");
  } finally {
    store.close();
    done();
  }
});

test("a closed record gives the 500 body", () => {
  const { store, done } = open();
  try {
    const now = new Date("2026-12-17T09:00:00Z");
    store.close();

    const today = todayBody(store.db, now);
    assert.equal(today.status, 500);
    assert.deepEqual(today.body, { error: "the record cannot be read" });

    const brief = briefBody(store.db, now);
    assert.equal(brief.status, 500);
    assert.deepEqual(brief.body, { error: "the record cannot be read" });
  } finally {
    done();
  }
});
