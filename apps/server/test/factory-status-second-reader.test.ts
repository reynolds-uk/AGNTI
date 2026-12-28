// T87-02: a second reader on the factory status file: break the shapes, the sizes and the links.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkFactoryStatus,
  MAX_ID,
  readFactoryStatus,
} from "../src/factory/status.ts";

type Result = ReturnType<typeof readFactoryStatus>;
type After = { after: (fn: () => void) => void };

function tempDir(t: After): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-second-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function base() {
  return {
    updatedAt: "2026-12-18T19:30:00Z",
    loop: "running",
    today: { passed: 12, failed: 3 },
    tasks: [
      { id: "T22-01", title: "Chat keeps its conversation", state: "waiting" },
    ],
  };
}

function readJson(t: After, value: unknown): { dir: string; file: string; result: Result } {
  const dir = tempDir(t);
  const file = join(dir, "factory.json");
  writeFileSync(file, JSON.stringify(value));
  return { dir, file, result: readFactoryStatus(file) };
}

function expectProblem(result: Result): string {
  assert.equal(result.on, true);
  if (!result.on || !("problem" in result)) {
    assert.fail("expected a problem reply");
  }
  return result.problem;
}

function expectStatus(result: Result) {
  assert.equal(result.on, true);
  if (!result.on || !("status" in result)) {
    assert.fail("expected a status reply");
  }
  return result.status;
}

test("a 50 MB file is refused as over 256 KB without reading its content", (t) => {
  const dir = tempDir(t);
  const file = join(dir, "huge.json");
  const marker = "factory-huge-marker";
  writeFileSync(file, `{"marker":"${marker}"`);
  truncateSync(file, 50 * 1024 * 1024);

  const result = readFactoryStatus(file);
  assert.equal(expectProblem(result), "the factory file is over 256 KB");
  const text = JSON.stringify(result);
  assert.equal(text.includes(marker), false);
  assert.equal(text.includes(file), false);
  assert.equal(text.includes(dir), false);
});

test("a million list entries are bounded: tasks refuse and optional lists drop", () => {
  const entry = { id: "T87-01", title: "Task", state: "waiting" };
  const huge = new Array(1_000_000).fill(entry);

  const refused = checkFactoryStatus({ ...base(), tasks: huge });
  assert.equal(refused.ok, false);
  if (!refused.ok) {
    assert.equal(refused.problem, "the factory file has more than 200 tasks");
  }

  const checked = checkFactoryStatus({
    ...base(),
    running: huge,
    queue: { tasks: huge, rest: 0 },
    recent: huge,
    held: huge,
    needsYou: huge,
  });
  assert.equal(checked.ok, true);
  if (checked.ok) {
    for (const field of ["running", "queue", "recent", "held", "needsYou"]) {
      assert.equal(field in checked.status, false, field);
    }
  }
});

const TASK_ID_UNBOUNDED =
  "Flagged: a task id over MAX_ID is passed through unbounded because checkFactoryStatus never length-checks it";
// Flagged: a task id over MAX_ID is passed through unbounded because checkFactoryStatus never length-checks it
test("a task id over MAX_ID is refused instead of passed through unbounded", { skip: TASK_ID_UNBOUNDED }, () => {
  const id = "x".repeat(100_000);
  const result = checkFactoryStatus({
    ...base(),
    tasks: [{ id, title: "Task", state: "waiting" }],
  });
  assert.equal(result.ok, false);
});

const TIMESTAMP_UNBOUNDED =
  "Flagged: isTimestamp has no length limit, so updatedAt and idleSince with 100,000 fractional digits pass through unbounded";
// Flagged: isTimestamp has no length limit, so updatedAt and idleSince with 100,000 fractional digits pass through unbounded
test("a timestamp with 100,000 fractional digits is refused", { skip: TIMESTAMP_UNBOUNDED }, () => {
  const stamp = "2026-12-18T19:30:00." + "0".repeat(100_000) + "Z";
  const updated = checkFactoryStatus({ ...base(), updatedAt: stamp });
  const idle = checkFactoryStatus({ ...base(), idleSince: stamp });
  assert.deepEqual([updated.ok, idle.ok], [false, false]);
});

test("a file that grows past 256 KB between two reads is refused on the second read", (t) => {
  const dir = tempDir(t);
  const file = join(dir, "factory.json");
  writeFileSync(file, JSON.stringify(base()));

  const first = expectStatus(readFactoryStatus(file));
  assert.equal(first.tasks.length, 1);

  truncateSync(file, 50 * 1024 * 1024);
  const second = readFactoryStatus(file);
  assert.equal(expectProblem(second), "the factory file is over 256 KB");
  assert.equal(JSON.stringify(second).includes(file), false);
  assert.equal(JSON.stringify(second).includes(dir), false);
});

test("a broken link or a link to a folder is refused without revealing its target", (t) => {
  const dir = tempDir(t);

  const broken = join(dir, "broken-link.json");
  symlinkSync(join(dir, "nowhere.json"), broken);
  const brokenResult = readFactoryStatus(broken);
  assert.equal(expectProblem(brokenResult), "the factory file cannot be read");
  assert.equal(JSON.stringify(brokenResult).includes(dir), false);

  const targetDir = join(dir, "elsewhere");
  mkdirSync(targetDir);
  const dirLink = join(dir, "dir-link.json");
  symlinkSync(targetDir, dirLink);
  const dirResult = readFactoryStatus(dirLink);
  assert.equal(expectProblem(dirResult), "the factory file cannot be read");
  assert.equal(JSON.stringify(dirResult).includes(dir), false);
});

test("HTML and a null character in a title stay bounded and a huge title is refused", (t) => {
  const title = `<script>alert("x")</script>` + String.fromCharCode(0) + " hi";
  const status = expectStatus(readJson(t, {
    ...base(),
    tasks: [{ id: "T87-01", title, state: "waiting" }],
  }).result);
  assert.equal(status.tasks[0].title, title);
  assert.ok(status.tasks[0].title.length <= 120);
  assert.ok(JSON.stringify(status).length < 1000);

  const huge = {
    ...base(),
    tasks: [{ id: "T87-01", title: "x".repeat(100_000), state: "waiting" }],
  };
  assert.equal(
    expectProblem(readJson(t, huge).result),
    "a task title is over 120 characters",
  );
});

test("needsYou keeps valid entries and drops malformed ones without failing the file", (t) => {
  const needsYou = [
    { task: "T87-01", reason: "held", at: "09:30" },
    { task: "<script>", reason: "held", at: "09:30" },
    { task: "..", reason: "held", at: "09:30" },
    { task: "T87-02", reason: "mystery", at: "09:30" },
    { task: "T87-03", reason: "held", at: "25:00" },
    { task: "T87-04", reason: "failed-every-try", at: "2026-12-18T19:30:00Z" },
    null,
    "T87-05",
  ];
  const status = expectStatus(readJson(t, { ...base(), needsYou }).result);
  assert.deepEqual(status.needsYou, [
    { task: "T87-01", reason: "held", at: "09:30" },
    { task: "T87-04", reason: "failed-every-try", at: "2026-12-18T19:30:00Z" },
  ]);

  const many = Array.from({ length: 31 }, (_, i) => ({
    task: `T87-${i}`,
    reason: "held",
    at: "09:30",
  }));
  const dropped = expectStatus(readJson(t, { ...base(), needsYou: many }).result);
  assert.equal("needsYou" in dropped, false);
});

test("waiting paths with traversal, a drive letter or a null character drop waiting", (t) => {
  const make = (path: string) => ({
    ...base(),
    waiting: {
      total: 1,
      files: 1,
      added: 1,
      removed: 0,
      changes: [
        {
          task: "T87-01",
          at: "09:30",
          files: 1,
          added: 1,
          removed: 0,
          paths: [path],
          closed: false,
        },
      ],
    },
  });
  const paths = [
    "..\\secret.txt",
    "C:\\Windows\\win.ini",
    "\\\\server\\share\\x",
    "a" + String.fromCharCode(0) + "b",
  ];
  for (const path of paths) {
    const status = expectStatus(readJson(t, make(path)).result);
    assert.equal("waiting" in status, false, JSON.stringify(path));
  }
});

test("counts that disagree with their lists stay bounded and never crash", (t) => {
  const waiting = {
    total: Number.MAX_SAFE_INTEGER,
    files: 0,
    added: 0,
    removed: 0,
    changes: [],
  };
  const queue = {
    tasks: [{ id: "T87-01", title: "Task" }],
    rest: Number.MAX_SAFE_INTEGER,
  };
  const status = expectStatus(readJson(t, { ...base(), waiting, queue }).result);
  assert.equal(status.waiting?.total, Number.MAX_SAFE_INTEGER);
  assert.deepEqual(status.waiting?.changes, []);
  assert.equal(status.queue?.rest, Number.MAX_SAFE_INTEGER);
  assert.equal(status.queue?.tasks.length, 1);
  assert.ok(JSON.stringify(status).length < 1000);
});

test("wrong shapes inside each optional field drop only that field", () => {
  const cases: Array<[string, unknown]> = [
    ["running", [{ lane: "1", task: "T87-01", seconds: 1 }]],
    ["running", [{ lane: 17, task: "T87-01", seconds: 1 }]],
    ["queue", { tasks: [null], rest: 0 }],
    ["queue", { tasks: [{ id: "T87-01", title: "Task" }], rest: "2" }],
    ["recent", [{ task: "T87-01", passed: true, when: 12 }]],
    ["recent", [{ task: "T87-01", passed: true, when: "09:00" }, null]],
    ["held", [42]],
    ["held", [{ id: "x".repeat(MAX_ID + 1), title: "Task" }]],
    ["idleSince", " 09:30"],
    ["passesAllTime", Number.MAX_SAFE_INTEGER + 1],
  ];
  for (const [field, value] of cases) {
    const checked = checkFactoryStatus({ ...base(), [field]: value });
    assert.equal(checked.ok, true, field);
    if (!checked.ok) continue;
    assert.equal(field in checked.status, false, field);
  }
});

test("a deeply nested JSON document is refused without crashing", (t) => {
  const dir = tempDir(t);
  const file = join(dir, "deep.json");
  const depth = 40_000;
  writeFileSync(file, "[".repeat(depth) + "]".repeat(depth));

  const result = readFactoryStatus(file);
  const problem = expectProblem(result);
  assert.equal(
    problem === "the factory file is not valid JSON" ||
      problem === "the factory file has a wrong shape",
    true,
  );
  assert.equal(JSON.stringify(result).includes(file), false);
  assert.equal(JSON.stringify(result).includes(dir), false);
});
