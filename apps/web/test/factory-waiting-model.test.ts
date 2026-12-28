import test from "node:test";
import assert from "node:assert/strict";
import { when } from "../src/dates.ts";
import { getFactory } from "../src/factory-api.ts";
import type { FetchLike } from "../src/factory-api.ts";
import {
  MAX_PATH,
  MAX_PATHS,
  MAX_WAITING,
  changeCounts,
  formatCount,
  parseWaiting,
  waitingFromReply,
  waitingView,
  waitingWords,
} from "../src/factory-waiting-model.ts";
import type { FactoryWaiting } from "../src/factory-waiting-model.ts";

const UPDATED = "2026-12-18T19:30:00Z";

function validChange(overrides: Partial<FactoryWaiting["changes"][number]> = {}): FactoryWaiting["changes"][number] {
  return {
    task: "T52-01",
    at: "20:03",
    files: 2,
    added: 30,
    removed: 4,
    paths: ["apps/server/src/factory/status.ts", "tools/factory-status.mjs"],
    closed: false,
    ...overrides,
  };
}

function validWaiting(overrides: Partial<FactoryWaiting> = {}): FactoryWaiting {
  return {
    total: 2,
    files: 3,
    added: 40,
    removed: 5,
    changes: [
      validChange(),
      validChange({
        task: "T52-02",
        at: "20:10",
        files: 1,
        added: 10,
        removed: 1,
        paths: ["apps/gateway/run.mjs"],
        closed: true,
      }),
    ],
    ...overrides,
  };
}

function status(waiting?: unknown): Record<string, unknown> {
  return {
    updatedAt: UPDATED,
    loop: "running",
    today: { passed: 12, failed: 3 },
    tasks: [{ id: "T22-01", title: "Chat keeps its conversation", state: "waiting" }],
    ...(waiting === undefined ? {} : { waiting }),
  };
}

function replyFetch(body: unknown): FetchLike {
  return async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
}

test("valid waiting is kept and unknown inner fields are dropped", () => {
  const raw = {
    ...validWaiting(),
    extra: "drop me",
    changes: validWaiting().changes.map((change) => ({ ...change, extra: "drop me" })),
  };
  assert.deepEqual(parseWaiting(raw), validWaiting());
  assert.equal(JSON.stringify(parseWaiting(raw)).includes("drop me"), false);
});

test("malformed waiting is dropped and never throws", () => {
  const valid = validChange();
  const cases: unknown[] = [
    undefined,
    null,
    "none",
    [],
    { ...validWaiting(), total: -1 },
    { ...validWaiting(), files: 1.5 },
    { ...validWaiting(), added: "3" },
    { ...validWaiting(), removed: undefined },
    { ...validWaiting(), changes: {} },
    { ...validWaiting(), changes: Array.from({ length: MAX_WAITING + 1 }, () => valid) },
    { ...validWaiting(), changes: [{ ...valid, task: "" }] },
    { ...validWaiting(), changes: [{ ...valid, task: "x".repeat(161) }] },
    { ...validWaiting(), changes: [{ ...valid, at: "" }] },
    { ...validWaiting(), changes: [{ ...valid, at: "x".repeat(41) }] },
    { ...validWaiting(), changes: [{ ...valid, files: -1 }] },
    { ...validWaiting(), changes: [{ ...valid, added: 1.5 }] },
    { ...validWaiting(), changes: [{ ...valid, removed: "1" }] },
    { ...validWaiting(), changes: [{ ...valid, paths: "a.ts" }] },
    { ...validWaiting(), changes: [{ ...valid, paths: Array.from({ length: MAX_PATHS + 1 }, () => "a.ts") }] },
    { ...validWaiting(), changes: [{ ...valid, paths: ["/absolute/a.ts"] }] },
    { ...validWaiting(), changes: [{ ...valid, paths: ["../up.ts"] }] },
    { ...validWaiting(), changes: [{ ...valid, paths: [""] }] },
    { ...validWaiting(), changes: [{ ...valid, paths: ["x".repeat(MAX_PATH + 1)] }] },
    { ...validWaiting(), changes: [{ ...valid, closed: "yes" }] },
    { ...validWaiting(), changes: [null] },
  ];
  for (const value of cases) {
    assert.equal(parseWaiting(value), null, JSON.stringify(value));
  }
  assert.equal(parseWaiting(validWaiting())?.changes.length, 2);
});

test("the totals sentence uses thousands separators and the right number words", () => {
  assert.equal(
    waitingWords(190, 1204),
    "190 changes touching 1,204 files are waiting to be applied.",
  );
  assert.equal(
    waitingWords(1, 3),
    "1 change touching 3 files is waiting to be applied.",
  );
  assert.equal(
    waitingWords(1, 1),
    "1 change touching 1 file is waiting to be applied.",
  );
  assert.equal(formatCount(1204), "1,204");
  assert.equal(waitingView(validWaiting())?.words, "2 changes touching 3 files are waiting to be applied.");
  assert.equal(waitingView(validWaiting())?.sentence, waitingView(validWaiting())?.words);
});

test("each change row carries its task, date words, counts line and paths", () => {
  assert.equal(changeCounts(3, 40, 2), "3 files, 40 lines added, 2 removed");
  assert.equal(changeCounts(1, 1, 0), "1 file, 1 line added, 0 removed");
  assert.equal(changeCounts(1204, 2000, 3), "1,204 files, 2,000 lines added, 3 removed");

  const at = "2026-12-18T20:03:00Z";
  const view = waitingView(validWaiting({
    changes: [
      validChange({ at, closed: true }),
    ],
  }));
  assert.ok(view);
  const row = view.rows[0];
  assert.equal(row.task, "T52-01");
  assert.equal(row.when, when(new Date(at)));
  assert.equal(row.counts, "2 files, 30 lines added, 4 removed");
  assert.deepEqual(row.paths, ["apps/server/src/factory/status.ts", "tools/factory-status.mjs"]);
  assert.equal(row.closed, true);
});

test("rows come newest first in both clock and full date forms", () => {
  const view = waitingView(validWaiting({
    changes: [
      validChange({ task: "oldest", at: "20:03" }),
      validChange({ task: "middle", at: "20:07" }),
      validChange({ task: "newest", at: "20:10" }),
    ],
  }));
  assert.ok(view);
  assert.deepEqual(view.rows.map((row) => row.task), ["newest", "middle", "oldest"]);
  assert.deepEqual(view.rows.map((row) => row.when), ["20:10", "20:07", "20:03"]);

  const dates = waitingView(validWaiting({
    changes: [
      validChange({ task: "first", at: "2026-12-18T19:00:00Z" }),
      validChange({ task: "second", at: "2026-12-18T19:30:00Z" }),
    ],
  }));
  assert.ok(dates);
  assert.deepEqual(dates.rows.map((row) => row.task), ["second", "first"]);
  assert.equal(dates.rows[0].when, when(new Date("2026-12-18T19:30:00Z")));
});

test("getFactory keeps valid waiting and drops a malformed waiting field on its own", async () => {
  const expected = { on: true, status: status(validWaiting()) };
  assert.deepEqual(
    await getFactory(replyFetch(expected)),
    expected,
  );

  const good = await getFactory(replyFetch({ on: true, status: status(validWaiting()) }));
  assert.equal(good.on, true);
  if (!good.on || !("status" in good)) throw new Error("expected a status");
  assert.deepEqual(good.status.waiting, validWaiting());

  const bad = await getFactory(replyFetch({
    on: true,
    status: status({ ...validWaiting(), changes: [{ ...validChange(), closed: "yes" }] }),
  }));
  assert.equal(bad.on, true);
  if (!bad.on || !("status" in bad)) throw new Error("expected a status");
  assert.equal("waiting" in bad.status, false);
  assert.equal(bad.status.tasks.length, 1);
});

test("waiting from a reply is null when the reply is off, a problem, or has no valid field", () => {
  assert.equal(waitingFromReply(null), null);
  assert.equal(waitingFromReply({ on: false }), null);
  assert.equal(waitingFromReply({ on: true, problem: "The factory status file is not valid JSON." }), null);
  assert.equal(
    waitingFromReply({ on: true, status: status() as never }),
    null,
  );

  const view = waitingFromReply({ on: true, status: status(validWaiting()) as never });
  assert.ok(view);
  assert.equal(view.rows.length, 2);
  assert.equal(view.rows[0].task, "T52-02");
  assert.equal(view.rows[0].closed, true);
});

test("the waiting component draws the group, real opening rows, reader words and twenty-row limit", async () => {
  const { readFileSync } = await import("node:fs");
  const waitingSource = readFileSync(new URL("../src/factory-waiting.tsx", import.meta.url), "utf8");
  const factorySource = readFileSync(new URL("../src/factory.tsx", import.meta.url), "utf8");
  assert.match(waitingSource, /SectionHeader title="Waiting to be applied"/);
  assert.match(waitingSource, /<ListGroup label="Waiting to be applied">/);
  assert.match(waitingSource, /<button\b/);
  assert.match(waitingSource, /min-h-tap/);
  assert.match(waitingSource, /onClick=\{\(\) => onOpen\?\.\(row\.task\)\}/);
  assert.match(waitingSource, /<ChevronRight\b/);
  assert.match(waitingSource, /Needs a reader/);
  assert.match(waitingSource, /WAITING_ROW_LIMIT/);
  assert.match(waitingSource, /Show all/);
  assert.doesNotMatch(waitingSource, /<details>/);
  assert.match(factorySource, /<StatusSummary view=\{view\} \/>[\s\S]*?<FactoryWaiting reply=\{reply\}[\s\S]*?onOpen=\{onOpenChange\}/);
  assert.match(factorySource, /<ChangeOpenSheet\b/);
});
