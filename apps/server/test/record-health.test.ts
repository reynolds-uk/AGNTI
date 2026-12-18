import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { recordHealth } from "../src/record/health.ts";
import { MIGRATIONS, TABLES } from "../src/record/schema.ts";

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-health-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock() });
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { store, done };
}

test("a fresh record is healthy with every count at zero", () => {
  const { store, done } = open();
  try {
    const health = recordHealth(store.db);
    assert.equal(health.ok, true);
    assert.deepEqual(health.problems, []);
    assert.equal(health.schema, MIGRATIONS.length);
    assert.deepEqual(Object.keys(health.rows).sort(), [...TABLES].sort());
    for (const name of TABLES) {
      assert.equal(health.rows[name], 0, `${name} should be empty`);
    }
  } finally {
    done();
  }
});

test("health counts a saved record without revealing its words", () => {
  const { store, done } = open();
  try {
    const project = store.addProject("Garden Room", "personal");
    const chat = store.addSource({
      kind: "conversation", title: "Chat with Robin, 14th December",
      locator: "thread/42#m7", content: "Robin: let's use cedar cladding, not larch.",
    });
    store.save({
      kind: "decision", text: "Use cedar cladding for the garden room, not larch.",
      origin: "said", sourceId: chat, projectId: project,
      passage: "let's use cedar cladding, not larch",
    });

    const health = recordHealth(store.db);
    assert.equal(health.ok, true);
    assert.equal(health.rows.records, 1);

    const body = JSON.stringify(health);
    assert.equal(body.includes("cedar"), false);
    assert.equal(body.includes("cladding"), false);
    assert.equal(body.includes("larch"), false);
  } finally {
    done();
  }
});
