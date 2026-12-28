// T53-10: the reader checks idleSince and needsYou and the route returns only valid fields.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  checkFactoryStatus,
  FACTORY_NEED_REASONS,
  MAX_NEEDS_YOU,
  MAX_NEEDS_YOU_TASK,
  readFactoryStatus,
} from "../src/factory/status.ts";
import { startServer } from "../src/index.ts";

const TOOL = fileURLToPath(new URL("../../../tools/factory-status.mjs", import.meta.url));
const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const HEADER = "time|task|model|result|model seconds|tokens|reason|run folder";

function tempDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-needs-you-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function baseStatus() {
  return {
    updatedAt: "2026-12-18T19:30:00Z",
    loop: "running",
    today: { passed: 1, failed: 1 },
    tasks: [
      { id: "T80-01", title: "First task", state: "failed" },
      { id: "T80-02", title: "Second task", state: "held" },
    ],
  };
}

function validNeed(overrides: Record<string, unknown> = {}) {
  return {
    task: "T80-01",
    reason: "failed-every-try",
    at: "2026-12-18T19:20:00Z",
    ...overrides,
  };
}

function readJson(
  t: { after: (fn: () => void) => void },
  value: unknown,
) {
  const dir = tempDir(t);
  const file = join(dir, "factory.json");
  writeFileSync(file, JSON.stringify(value));
  return readFactoryStatus(file);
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

test("idleSince is kept only when it is a readable time and is dropped on its own", (t) => {
  const base = baseStatus();
  const good = [
    "2026-12-18T19:20:00Z",
    "2026-12-18T19:20:00+02:00",
    "21:07",
    "9:05",
    "21:07:30",
  ];
  for (const idleSince of good) {
    const checked = checkFactoryStatus({ ...base, idleSince });
    assert.equal(checked.ok, true);
    if (!checked.ok) continue;
    assert.equal(checked.status.idleSince, idleSince);
    assert.deepEqual(readJson(t, { ...base, idleSince }), { on: true, status: { ...base, idleSince } });
  }

  for (const idleSince of [
    42,
    null,
    "",
    "   ",
    " 21:07 ",
    "not-a-time",
    "25:00",
    "21:60",
    "2026-02-30T10:00:00Z",
    ["21:07"],
  ]) {
    const checked = checkFactoryStatus({ ...base, idleSince });
    assert.equal(checked.ok, true, JSON.stringify(idleSince));
    if (!checked.ok) continue;
    assert.deepEqual(checked.status, base);
    assert.equal("idleSince" in checked.status, false);
  }
});

test("needsYou keeps the four reasons and drops only the entries with a bad shape", (t) => {
  assert.deepEqual([...FACTORY_NEED_REASONS], [
    "failed-every-try",
    "refused-when-joined",
    "stopped-by-the-time-limit",
    "held",
  ]);
  const valid = [
    validNeed(),
    validNeed({ task: "T80-02", reason: "refused-when-joined", at: "21:07" }),
    validNeed({ task: "T80-03.name_ok-x", reason: "stopped-by-the-time-limit", at: "2026-12-18T19:22:00Z" }),
    validNeed({ task: "T80" + "x".repeat(MAX_NEEDS_YOU_TASK - 3), reason: "held", at: "2026-12-18T19:23:00Z" }),
  ];
  const invalid = [
    null,
    "entry",
    [],
    validNeed({ task: "" }),
    validNeed({ task: "   " }),
    validNeed({ task: "a/b" }),
    validNeed({ task: "a..b/../c" }),
    validNeed({ task: "a b" }),
    validNeed({ task: "." }),
    validNeed({ task: ".." }),
    validNeed({ task: "T80-01!" }),
    validNeed({ task: "T" + "x".repeat(MAX_NEEDS_YOU_TASK + 1) }),
    validNeed({ task: 12 }),
    validNeed({ reason: "failed" }),
    validNeed({ reason: "held " }),
    validNeed({ reason: 1 }),
    validNeed({ at: "not-a-time" }),
    validNeed({ at: "2026-02-30T10:00:00Z" }),
    validNeed({ at: "24:00" }),
    validNeed({ at: 21 }),
  ];
  const input = { ...baseStatus(), needsYou: [...valid, ...invalid] };
  const checked = checkFactoryStatus(input);
  assert.equal(checked.ok, true);
  if (!checked.ok) return;
  assert.deepEqual(checked.status.needsYou, valid);
  assert.deepEqual(readJson(t, input), { on: true, status: { ...baseStatus(), needsYou: valid } });
});

test("unknown inner fields in needsYou are dropped and a malformed list is dropped on its own", (t) => {
  const withExtra = {
    ...baseStatus(),
    needsYou: [{ ...validNeed(), note: "drop me", model: "drop me" }],
  };
  const checked = checkFactoryStatus(withExtra);
  assert.equal(checked.ok, true);
  if (!checked.ok) return;
  assert.deepEqual(checked.status.needsYou, [validNeed()]);
  assert.equal(JSON.stringify(checked.status).includes("drop me"), false);

  const base = baseStatus();
  for (const needsYou of [
    null,
    "none",
    {},
    Array.from({ length: MAX_NEEDS_YOU + 1 }, () => validNeed()),
  ]) {
    const bad = checkFactoryStatus({ ...base, needsYou });
    assert.equal(bad.ok, true);
    if (!bad.ok) continue;
    assert.deepEqual(bad.status, base);
    assert.equal("needsYou" in bad.status, false);
  }

  const full = Array.from({ length: MAX_NEEDS_YOU }, (_, i) => validNeed({
    task: `T80-${String(i).padStart(3, "0")}`,
    at: `2026-12-18T19:${String(i).padStart(2, "0")}:00Z`,
  }));
  const kept = checkFactoryStatus({ ...base, needsYou: full });
  assert.equal(kept.ok, true);
  if (kept.ok) assert.deepEqual(kept.status.needsYou, full);

  const allBad = checkFactoryStatus({ ...base, needsYou: [validNeed({ task: "bad name" })] });
  assert.equal(allBad.ok, true);
  if (allBad.ok) assert.deepEqual(allBad.status, { ...base, needsYou: [] });
});

test("the reader returns the tool's full status with idleSince and needsYou unchanged", (t) => {
  const dir = tempDir(t);
  const ledgerPath = join(dir, "ledger.txt");
  const tasksFolder = join(dir, "tasks");
  const outPath = join(dir, "status.json");
  mkdirSync(tasksFolder);
  writeFileSync(join(tasksFolder, "T81-01-failed-task.md"), "# T81-01: Failed task\n");
  writeFileSync(join(tasksFolder, "T81-02-passed-task.md"), "# T81-02: Passed task\n");
  writeFileSync(join(tasksFolder, "T81-03-stopped-task.md"), "# T81-03: Stopped task\n");
  writeFileSync(join(tasksFolder, "T81-04-skipped-task.md"), "# T81-04: Skipped task\n");
  writeFileSync(join(tasksFolder, "HOLD-T81-05-held-task.md"), "# T81-05: Held task\n");
  writeFileSync(ledgerPath, [
    HEADER,
    "2026-12-19T09:00:00Z|T81-01-failed-task|model-a|FAIL|1|none|failed|run",
    "2026-12-19T09:01:00Z|T81-01-failed-task|model-b|ERROR|1|none|failed|run",
    "2026-12-19T09:02:00Z|T81-02-passed-task|model-a|PASS|1|none||run",
    "2026-12-19T09:03:00Z|T81-03-stopped-task|model-a|STOPPED|1|none|time limit|run",
    "2026-12-19T09:04:00Z|T81-04-skipped-task|model-a|PASS|1|none||run",
    "2026-12-19T09:05:00Z|T81-04-skipped-task|model-a|SKIPPED|1|none|joined|run",
  ].join("\n") + "\n");

  const run = spawnSync(process.execPath, [
    TOOL, "--ledger", ledgerPath, "--tasks", tasksFolder, "--out", outPath, "--loop", "running",
  ], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  const text = readFileSync(outPath, "utf8");
  const written = JSON.parse(text);
  assert.equal(written.idleSince, "2026-12-19T09:05:00Z");
  assert.deepEqual(written.needsYou.map((entry: { task: string; reason: string; at: string }) => [
    entry.task,
    entry.reason,
    entry.at,
  ]), [
    ["T81-05", "held", written.updatedAt],
    ["T81-04", "refused-when-joined", "2026-12-19T09:05:00Z"],
    ["T81-03", "stopped-by-the-time-limit", "2026-12-19T09:03:00Z"],
    ["T81-01", "failed-every-try", "2026-12-19T09:01:00Z"],
  ]);
  assert.equal(text.includes("model-a"), false);
  assert.equal(text.includes("model-b"), false);
  assert.equal(text.includes(dir), false);

  const read = readFactoryStatus(outPath);
  assert.equal(read.on, true);
  if (!read.on || !("status" in read)) assert.fail("expected a status reply");
  assert.deepEqual(read.status, written);
});

test("the route returns idleSince and needsYou when present and omits them when absent", async (t) => {
  const dir = tempDir(t);
  const file = join(dir, "factory.json");
  const good = validNeed({ task: "T82-01" });
  const bad = validNeed({ task: "not safe" });
  writeFileSync(file, JSON.stringify({
    ...baseStatus(),
    idleSince: "2026-12-18T19:25:00Z",
    needsYou: [good, bad],
  }));
  const dataDir = join(dir, "data");
  const server = await startServer({ dataDir, port: 0, factoryFile: file });
  try {
    const cookie = await signIn(server.url, dataDir);
    const first = await fetch(`${server.url}/api/factory`, { headers: { ...H, cookie } });
    const firstText = await first.text();
    const firstBody = JSON.parse(firstText) as { on?: boolean; status?: Record<string, unknown> };
    assert.equal(first.status, 200);
    assert.equal(firstBody.on, true);
    assert.deepEqual(firstBody.status, {
      ...baseStatus(),
      idleSince: "2026-12-18T19:25:00Z",
      needsYou: [good],
    });
    assert.equal(firstText.includes(dir), false);
    assert.equal(firstText.includes("not safe"), false);

    writeFileSync(file, JSON.stringify(baseStatus()));
    const second = await fetch(`${server.url}/api/factory`, { headers: { ...H, cookie } });
    const secondBody = JSON.parse(await second.text()) as { on?: boolean; status?: Record<string, unknown> };
    assert.equal(second.status, 200);
    assert.deepEqual(secondBody, { on: true, status: baseStatus() });
    assert.equal("idleSince" in (secondBody.status ?? {}), false);
    assert.equal("needsYou" in (secondBody.status ?? {}), false);
  } finally {
    await server.close();
  }
});
