// T52-01: checks the fuller factory status file on the server side, from the desk tool to the route.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildStatus } from "../../../tools/factory-status.mjs";
import {
  checkFactoryStatus,
  readFactoryStatus,
  MAX_HELD,
  MAX_QUEUE,
  MAX_REASON,
  MAX_RECENT,
  MAX_RUNNING,
  MAX_SECONDS,
} from "../src/factory/status.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const HEADER = "time|task|model|result|model seconds|tokens|reason|run folder";
const NOW = new Date("2026-12-19T10:00:00Z");

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-full-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const codeIn = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: codeIn(data) }),
  });
  assert.equal(response.status, 200);
  await response.text();
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

function oldStatus() {
  return {
    updatedAt: "2026-12-18T19:30:00Z",
    loop: "running",
    today: { passed: 12, failed: 3 },
    tasks: [
      { id: "T22-01", title: "Chat keeps its conversation", state: "waiting" },
      { id: "T22-07", title: "Reads a factory file", state: "running" },
    ],
  };
}

function readThroughReader(
  t: { after: (fn: () => void) => void },
  value: unknown,
) {
  const dir = tempDir(t);
  const file = join(dir, "status.json");
  writeFileSync(file, JSON.stringify(value));
  const result = readFactoryStatus(file);
  assert.equal(result.on, true);
  if (!result.on || !("status" in result)) assert.fail("expected a status reply");
  return result.status;
}

test("an old-shape status file still reads with exactly the old fields", (t) => {
  const old = oldStatus();
  const checked = checkFactoryStatus(old);
  assert.equal(checked.ok, true);
  assert.deepEqual(checked, { ok: true, status: old });
  assert.deepEqual(readThroughReader(t, old), old);
  assert.deepEqual(Object.keys(readThroughReader(t, old)).sort(), ["loop", "tasks", "today", "updatedAt"]);
});

test("the route returns the fuller status the desk tool writes, including usage and recent failures", async (t) => {
  const ledgerText = [
    HEADER,
    "2026-12-19T09:00:00Z|T60-01-first|vendor/model|PASS|10|input 1 output 2||/run",
    "2026-12-19T09:05:00Z|T60-02-second|vendor/model|FAIL|10|input 1 output 2|Tests failed|/run",
    "2026-12-19T09:06:00Z|T60-03-third|vendor/model|RUNNING|30|input 1 output 2||/run",
    "2026-12-19T09:07:00Z|T60-02-second|vendor/model|HEAT|0||rate limit|/run",
  ].join("\n") + "\n";
  const taskFiles = [
    { name: "T60-01-first.md", firstLine: "# T60-01: First" },
    { name: "T60-02-second.md", firstLine: "# T60-02: Second" },
    { name: "T60-03-third.md", firstLine: "# T60-03: Third" },
    { name: "T60-04-fourth.md", firstLine: "# T60-04: Fourth" },
    { name: "HOLD-T60-05-fifth.md", firstLine: "# T60-05: Fifth" },
  ];
  const expected = buildStatus({
    ledgerText,
    taskFiles,
    loop: "running",
    now: NOW,
    usageText: "week 40% month 12%\n",
  });

  assert.equal(checkFactoryStatus(expected).ok, true);
  assert.deepEqual(expected.running, [{ lane: 1, task: "T60-03", seconds: 30 }]);
  assert.deepEqual(expected.queue, { tasks: [{ id: "T60-04", title: "Fourth" }], rest: 0 });
  assert.deepEqual(expected.held, [{ id: "T60-05", title: "Fifth" }]);
  assert.equal(expected.heatStopsToday, 1);
  assert.equal(expected.passesAllTime, 1);
  assert.deepEqual(expected.usage, { week: 40, month: 12 });
  assert.deepEqual(expected.recent, [
    { task: "T60-01", passed: true, when: "2026-12-19T09:00:00Z" },
    { task: "T60-02", passed: false, when: "2026-12-19T09:05:00Z", reason: "Tests failed" },
  ]);

  const dir = tempDir(t);
  const file = join(dir, "factory.json");
  writeFileSync(file, JSON.stringify(expected));
  const dataDir = join(dir, "data");
  const server = await startServer({ dataDir, port: 0, factoryFile: file });
  try {
    const cookie = await signIn(server.url, dataDir);
    const response = await fetch(`${server.url}/api/factory`, {
      headers: { ...H, cookie },
    });
    const text = await response.text();
    const body = JSON.parse(text) as { on?: boolean; status?: unknown };
    assert.equal(response.status, 200);
    assert.equal(body.on, true);
    assert.deepEqual(body.status, expected);
    assert.equal(text.includes(file), false);
    assert.equal(text.includes(dir), false);
  } finally {
    await server.close();
  }
});

test("malformed optional fields are dropped without failing the whole status file", (t) => {
  const base = oldStatus();
  const validSummary = { id: "T60-01", title: "Task" };
  const cases: Array<[string, unknown]> = [
    ["running", "none"],
    ["running", [{ lane: 0, task: "T60-01", seconds: 1 }]],
    ["running", [{ lane: 1, task: "", seconds: 1 }]],
    ["running", [{ lane: 1, task: "T60-01", seconds: -1 }]],
    ["running", [{ lane: 1, task: "T60-01", seconds: 1.5 }]],
    ["running", [{ lane: 1, task: "T60-01", seconds: MAX_SECONDS + 1 }]],
    ["running", Array.from({ length: MAX_RUNNING + 1 }, (_, i) => ({ lane: i + 1, task: "T60-01", seconds: 1 }))],
    ["queue", null],
    ["queue", { tasks: [], rest: -1 }],
    ["queue", { tasks: [{ id: "T60-01", title: "x".repeat(121) }], rest: 0 }],
    ["queue", { tasks: Array.from({ length: MAX_QUEUE + 1 }, () => validSummary), rest: 0 }],
    ["recent", { task: "T60-01" }],
    ["recent", [{ task: "T60-01", passed: "yes", when: "09:00" }]],
    ["recent", [{ task: "T60-01", passed: false, when: "09:00" }]],
    ["recent", [{ task: "T60-01", passed: false, when: "09:00", reason: "x".repeat(MAX_REASON + 1) }]],
    ["recent", [{ task: "T60-01", passed: true, when: "x".repeat(41) }]],
    ["recent", Array.from({ length: MAX_RECENT + 1 }, () => ({ task: "T60-01", passed: true, when: "09:00" }))],
    ["held", [{ id: "", title: "Task" }]],
    ["held", Array.from({ length: MAX_HELD + 1 }, () => validSummary)],
    ["heatStopsToday", -1],
    ["heatStopsToday", 1.5],
    ["heatStopsToday", "2"],
    ["usage", { week: 101, month: 0 }],
    ["usage", { week: 40 }],
    ["usage", { week: "40", month: 12 }],
    ["usage", null],
    ["passesAllTime", -1],
    ["passesAllTime", 1.5],
    ["passesAllTime", "3"],
  ];

  for (const [field, value] of cases) {
    const checked = checkFactoryStatus({ ...base, [field]: value });
    assert.equal(checked.ok, true, `${field} should not fail the file`);
    if (!checked.ok) continue;
    assert.deepEqual(checked.status, base, `${field} should be dropped`);
    assert.equal(field in checked.status, false);
  }

  const mixed = checkFactoryStatus({
    ...base,
    running: [{ lane: 1, task: "T60-01", seconds: 5 }],
    usage: { week: "bad", month: 12 },
  });
  assert.equal(mixed.ok, true);
  if (mixed.ok) {
    assert.deepEqual(mixed.status.running, [{ lane: 1, task: "T60-01", seconds: 5 }]);
    assert.equal("usage" in mixed.status, false);
  }

  assert.deepEqual(
    readThroughReader(t, { ...base, held: [{ id: "", title: "Bad" }] }),
    base,
  );
});

test("valid optional fields keep their full bounds and drop unknown inner fields", (t) => {
  const base = oldStatus();
  const summary = (i: number) => ({ id: `T61-${String(i).padStart(3, "0")}`, title: `Task ${i}` });
  const input = {
    ...base,
    running: Array.from({ length: MAX_RUNNING }, (_, i) => ({
      lane: i + 1,
      task: `T61-${i}`,
      seconds: MAX_SECONDS,
      note: "drop me",
    })),
    queue: {
      tasks: Array.from({ length: MAX_QUEUE }, (_, i) => ({ ...summary(i), note: "drop me" })),
      rest: 4,
      note: "drop me",
    },
    recent: Array.from({ length: MAX_RECENT }, (_, i) => (
      i % 2 === 0
        ? { task: "T61-000", passed: true, when: "2026-12-19T09:00:00Z", note: "drop me" }
        : {
            task: "T61-001",
            passed: false,
            when: "2026-12-19T09:00:00Z",
            reason: "r".repeat(MAX_REASON),
            note: "drop me",
          }
    )),
    held: Array.from({ length: MAX_HELD }, (_, i) => ({ ...summary(i), note: "drop me" })),
    heatStopsToday: 0,
    usage: { week: 0, month: 100, note: "drop me" },
    passesAllTime: 0,
  };

  const checked = checkFactoryStatus(input);
  assert.equal(checked.ok, true);
  if (!checked.ok) return;
  const status = checked.status;
  assert.equal(status.running?.length, MAX_RUNNING);
  assert.deepEqual(status.running?.[0], { lane: 1, task: "T61-0", seconds: MAX_SECONDS });
  assert.equal(status.queue?.tasks.length, MAX_QUEUE);
  assert.equal(status.queue?.rest, 4);
  assert.equal(status.recent?.length, MAX_RECENT);
  assert.deepEqual(status.recent?.[0], {
    task: "T61-000",
    passed: true,
    when: "2026-12-19T09:00:00Z",
  });
  assert.deepEqual(status.recent?.[1], {
    task: "T61-001",
    passed: false,
    when: "2026-12-19T09:00:00Z",
    reason: "r".repeat(MAX_REASON),
  });
  assert.equal(status.held?.length, MAX_HELD);
  assert.deepEqual(status.usage, { week: 0, month: 100 });
  assert.equal(status.heatStopsToday, 0);
  assert.equal(status.passesAllTime, 0);
  assert.equal(JSON.stringify(status).includes("drop me"), false);
  assert.deepEqual(readThroughReader(t, input), status);
});
