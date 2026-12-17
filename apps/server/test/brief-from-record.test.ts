import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { briefFromRecord } from "../src/brief/from-record.ts";

function clock(time: { value: number }) {
  return () => new Date(time.value).toISOString();
}

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-brief-"));
  const time = { value: Date.parse("2026-12-17T09:00:00Z") };
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: clock(time) });
  const jobs = new JobStore(store.db, clock(time));
  const done = () => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  };
  const at = (iso: string) => {
    time.value = Date.parse(iso);
  };
  return { store, jobs, at, done };
}

test("the brief names only jobs finished in the last 24 hours", () => {
  const { store, jobs, at, done } = open();
  try {
    at("2026-12-16T08:59:00Z");
    jobs.create({ id: "older", title: "Before yesterday", lane: "build", budgetPence: 100 });
    jobs.start("older");
    jobs.finish("older", "passed", "done");

    at("2026-12-16T10:00:00Z");
    jobs.create({ id: "recent", title: "Recent work", lane: "build", budgetPence: 100 });
    jobs.start("recent");
    jobs.finish("recent", "passed", "done");

    const brief = briefFromRecord(store.db, new Date("2026-12-17T09:00:00Z"));
    const text = JSON.stringify(brief);
    assert.match(text, /Recent work/);
    assert.doesNotMatch(text, /Before yesterday/);
  } finally {
    done();
  }
});

test("an empty record still gives a headline", () => {
  const { store, done } = open();
  try {
    const brief = briefFromRecord(store.db, new Date("2026-12-17T09:00:00Z"));
    assert.equal(brief.headline, "Nothing needs you this morning.");
    assert.deepEqual(brief.sections, []);
  } finally {
    done();
  }
});
