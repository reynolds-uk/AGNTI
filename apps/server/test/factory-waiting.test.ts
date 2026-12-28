// T52-05: the waiting patches field, from the desk tool through the reader to the route.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildStatus } from "../../../tools/factory-status.mjs";
import {
  checkFactoryStatus,
  MAX_PATH,
  MAX_PATHS,
  MAX_WAITING,
  readFactoryStatus,
} from "../src/factory/status.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const HEADER = "time|task|model|result|model seconds|tokens|reason|run folder";
const NOW = new Date("2026-12-19T10:00:00Z");

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-waiting-"));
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
    ],
  };
}

function validWaiting() {
  return {
    total: 2,
    files: 3,
    added: 40,
    removed: 5,
    changes: [
      {
        task: "T52-01",
        at: "20:03",
        files: 2,
        added: 30,
        removed: 4,
        paths: ["apps/server/src/factory/status.ts", "tools/factory-status.mjs"],
        closed: false,
      },
      {
        task: "T52-02",
        at: "20:10",
        files: 1,
        added: 10,
        removed: 1,
        paths: ["apps/gateway/run.mjs"],
        closed: true,
      },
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

test("waiting is read with its bounds and unknown inner fields are dropped", (t) => {
  const input = {
    ...oldStatus(),
    waiting: {
      ...validWaiting(),
      extra: "drop me",
      changes: validWaiting().changes.map((change) => ({ ...change, extra: "drop me" })),
    },
  };
  const checked = checkFactoryStatus(input);
  assert.equal(checked.ok, true);
  if (!checked.ok) return;
  assert.deepEqual(checked.status.waiting, validWaiting());
  assert.deepEqual(readThroughReader(t, input).waiting, validWaiting());
  assert.equal(JSON.stringify(checked.status).includes("drop me"), false);
});

test("malformed waiting is dropped on its own without failing the status file", (t) => {
  const base = oldStatus();
  const valid = validWaiting().changes[0];
  const cases: unknown[] = [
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
  for (const waiting of cases) {
    const checked = checkFactoryStatus({ ...base, waiting });
    assert.equal(checked.ok, true, `${JSON.stringify(waiting)} should not fail the file`);
    if (!checked.ok) continue;
    assert.deepEqual(checked.status, base);
    assert.equal("waiting" in checked.status, false);
  }
  assert.deepEqual(readThroughReader(t, { ...base, waiting: { bad: true } }), base);
});

test("the route returns the waiting field the desk tool writes", async (t) => {
  const chainText = [
    "20:03 chain + T64-01-first (abc123, full check passed)",
    "20:04 chain + T64-02-second (def456, full check passed)",
  ].join("\n") + "\n";
  const diff = (path: string) => [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    "@@ -1 +1 @@",
    "-old",
    "+new",
  ].join("\n") + "\n";
  const diffs = {
    "T64-01-first": diff("docs/site/src/content/docs/run/factory-file.md"),
    "T64-02-second": diff("apps/gateway/index.ts"),
  };
  const expected = buildStatus({
    ledgerText: `${HEADER}\n`,
    now: NOW,
    chainText,
    diffTexts: diffs,
  });
  assert.equal(checkFactoryStatus(expected).ok, true);

  const dir = tempDir(t);
  const file = join(dir, "factory.json");
  writeFileSync(file, JSON.stringify(expected));
  const dataDir = join(dir, "data");
  const server = await startServer({ dataDir, port: 0, factoryFile: file });
  try {
    const cookie = await signIn(server.url, dataDir);
    const response = await fetch(`${server.url}/api/factory`, { headers: { ...H, cookie } });
    const text = await response.text();
    const body = JSON.parse(text) as { on?: boolean; status?: { waiting?: unknown } };
    assert.equal(response.status, 200);
    assert.equal(body.on, true);
    assert.deepEqual(body.status?.waiting, expected.waiting);
    assert.equal(text.includes("+new"), false);
    assert.equal(text.includes(dir), false);
  } finally {
    await server.close();
  }
});
