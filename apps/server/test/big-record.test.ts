// A big record is asked for by what is wanted, not read from end to end. Judged by the way the database says it will go, not by time.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { activitySince } from "../src/attention/activity.ts";
import { promiseTodayBody } from "../src/record/promise-actions.ts";
import { RecordStore } from "../src/record/record.ts";

test("a project's notes, its conversations and what came out of one file are looked up", () => {
  const store = new RecordStore({ path: ":memory:" });
  const way = (sql: string): string => (store.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((r) => r.detail).join("; ");
  assert.match(way("SELECT COUNT(*) FROM records WHERE project_id = 1 AND id > 5"), /records_by_project/);
  assert.match(way("SELECT COUNT(*) FROM chat_turns WHERE project_id = 1 AND id > 5"), /chat_turns_by_project/);
  assert.match(way("SELECT 1 FROM records r WHERE r.source_id = 1 AND r.confidential = 1"), /records_by_source/);
  store.close();
});

test("the lookups are no step in the shape: a record without them gets them, and keeps its number", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-big-"));
  try {
    const path = join(dir, "record.sqlite");
    const first = new RecordStore({ path });
    const shape = first.schemaVersion();
    first.db.exec("DROP INDEX records_by_project; DROP INDEX records_by_source; DROP INDEX chat_turns_by_project");
    first.close();
    const again = new RecordStore({ path });
    assert.equal(again.schemaVersion(), shape);
    assert.equal(Number((again.db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'index' AND name IN ('records_by_project', 'records_by_source', 'chat_turns_by_project')").get() as { n: number }).n), 3);
    again.close();
    // The number is what a version from before looks at, and it opens on this one.
    const plain = new DatabaseSync(path);
    assert.equal(Number((plain.prepare("PRAGMA user_version").get() as { user_version: number }).user_version), shape);
    plain.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("what changed since a moment is exact, however the time of a note was written", () => {
  let at = "2026-07-10T00:30:00+05:30"; // 19:00 on the 9th in UTC
  const store = new RecordStore({ path: ":memory:", now: () => at });
  const project = store.addProject("Harbour");
  const add = (text: string, when: string): void => { at = when; store.save({ projectId: project, kind: "note", text, origin: "said", sourceId: store.addSource({ kind: "person", title: "You", locator: "app" }) }); };
  add("East of here", "2026-07-10T00:30:00+05:30");
  add("West of here", "2026-07-08T20:00:00-07:00"); // 03:00 on the 9th
  add("Long before", "2026-07-01T09:00:00.000Z");
  const told = activitySince(store.db, "2026-07-09T04:00:00.000Z", "2026-07-10T09:00:00.000Z").map((e) => e.title);
  assert.deepEqual(told, ["East of here"]);
  const more = activitySince(store.db, "2026-07-09T02:00:00.000Z", "2026-07-10T09:00:00.000Z").map((e) => e.title);
  assert.deepEqual(more, ["East of here", "West of here"]);
  store.close();
});

test("Today says how many promises there are beside the ones it lists, and a list of projects does not end without a word", () => {
  const store = new RecordStore({ path: ":memory:", now: () => "2026-07-08T09:00:00.000Z" });
  const project = store.addProject("Harbour"), sourceId = store.addSource({ kind: "person", title: "You", locator: "app" });
  const add = (text: string) => store.save({ projectId: project, kind: "commitment", text, origin: "said", sourceId });
  const body = () => promiseTodayBody(store.db, new Date("2026-07-08T10:00:00.000Z")).body as { commitments: unknown[]; more?: number };
  add("Call the yard");
  assert.equal(body().more, undefined);
  for (let i = 0; i < 13; i++) add(`Look at shelf ${i + 1}`);
  assert.deepEqual([body().commitments.length, body().more], [10, 4]);
  for (let i = 0; i < 260; i++) store.addProject(`Venture ${i + 1}`);
  assert.equal(store.listProjectSummaries().length, 261);
  store.close();
});
