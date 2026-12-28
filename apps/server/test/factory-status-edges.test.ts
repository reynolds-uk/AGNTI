import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFactoryStatus } from "../src/factory/status.ts";

type Result = ReturnType<typeof readFactoryStatus>;

function makeDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-edges-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function goodStatus() {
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

function readRaw(
  t: { after: (fn: () => void) => void },
  text: string | Buffer,
): Result {
  const dir = makeDir(t);
  const file = join(dir, "factory.json");
  writeFileSync(file, text);
  return readFactoryStatus(file);
}

function readJson(
  t: { after: (fn: () => void) => void },
  value: unknown,
): Result {
  return readRaw(t, JSON.stringify(value));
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

test("an empty file is refused as not valid JSON", (t) => {
  assert.equal(expectProblem(readRaw(t, "")), "the factory file is not valid JSON");
});

test("a file of exactly 256 KB is accepted", (t) => {
  const base = JSON.stringify({ ...goodStatus(), extra: "" });
  const room = 256 * 1024 - Buffer.byteLength(base);
  const text = JSON.stringify({ ...goodStatus(), extra: "x".repeat(room) });
  assert.equal(Buffer.byteLength(text), 256 * 1024);
  assert.deepEqual(expectStatus(readRaw(t, text)), goodStatus());
});

test("a file one byte over 256 KB is refused", (t) => {
  const base = JSON.stringify({ ...goodStatus(), extra: "" });
  const room = 256 * 1024 - Buffer.byteLength(base);
  const text = JSON.stringify({ ...goodStatus(), extra: "x".repeat(room + 1) });
  assert.equal(Buffer.byteLength(text), 256 * 1024 + 1);
  assert.equal(expectProblem(readRaw(t, text)), "the factory file is over 256 KB");
});

test("a JSON array is refused", (t) => {
  assert.equal(
    expectProblem(readRaw(t, JSON.stringify([goodStatus()]))),
    "the factory file has a wrong shape",
  );
});

test("JSON null is refused", (t) => {
  assert.equal(
    expectProblem(readRaw(t, "null")),
    "the factory file has a wrong shape",
  );
});

test("numbers written as text are refused for the date and counts", (t) => {
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), updatedAt: "2026" })),
    "the factory file has a wrong shape",
  );
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), updatedAt: 20261218 })),
    "the factory file has a wrong shape",
  );
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), today: { passed: "12", failed: "3" } })),
    "the factory file has a wrong shape",
  );
});

test("200 tasks are accepted", (t) => {
  const tasks = Array.from({ length: 200 }, (_, i) => ({
    id: `T${i}`,
    title: `Task ${i}`,
    state: "waiting",
  }));
  const status = expectStatus(readJson(t, { ...goodStatus(), tasks }));
  assert.equal(status.tasks.length, 200);
  assert.deepEqual(status.tasks[0], tasks[0]);
  assert.deepEqual(status.tasks[199], tasks[199]);
});

test("201 tasks are refused", (t) => {
  const tasks = Array.from({ length: 201 }, (_, i) => ({
    id: `T${i}`,
    title: `Task ${i}`,
    state: "waiting",
  }));
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), tasks })),
    "the factory file has more than 200 tasks",
  );
});

test("a title of 120 characters is accepted", (t) => {
  const title = "x".repeat(120);
  const tasks = [{ id: "T22-01", title, state: "waiting" }];
  const status = expectStatus(readJson(t, { ...goodStatus(), tasks }));
  assert.equal(status.tasks[0].title, title);
});

test("a title of 121 characters is refused", (t) => {
  const title = "x".repeat(121);
  const tasks = [{ id: "T22-01", title, state: "waiting" }];
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), tasks })),
    "a task title is over 120 characters",
  );
});

test("an unknown task state is refused", (t) => {
  const tasks = [{ id: "T22-01", title: "Task", state: "asleep" }];
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), tasks })),
    "the factory file has a wrong shape",
  );
});

test("a non-string task state is refused", (t) => {
  const tasks = [{ id: "T22-01", title: "Task", state: 1 }];
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), tasks })),
    "the factory file has a wrong shape",
  );
});

test("an unknown loop word is refused", (t) => {
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), loop: "mystery" })),
    "the factory file has a wrong shape",
  );
});

test("a non-string loop value is refused", (t) => {
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), loop: true })),
    "the factory file has a wrong shape",
  );
});

test("a date that is not a date is refused", (t) => {
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), updatedAt: "not-a-date" })),
    "the factory file has a wrong shape",
  );
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), updatedAt: "" })),
    "the factory file has a wrong shape",
  );
});

// Fault: the reader accepted 30th February because Date.parse normalised it to March instead of refusing it.
test("an impossible calendar date is refused", (t) => {
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), updatedAt: "2026-02-30T10:00:00Z" })),
    "the factory file has a wrong shape",
  );
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), updatedAt: "2025-02-29T10:00:00Z" })),
    "the factory file has a wrong shape",
  );
});

test("a leap day and an offset timestamp are accepted", (t) => {
  const leap = { ...goodStatus(), updatedAt: "2024-02-29T10:00:00Z" };
  assert.deepEqual(expectStatus(readJson(t, leap)), leap);
  const offset = { ...goodStatus(), updatedAt: "2026-12-18T21:30:00+02:00" };
  assert.deepEqual(expectStatus(readJson(t, offset)), offset);
});

test("deeply nested extra fields are ignored", (t) => {
  const depth = 5000;
  const nested = "[".repeat(depth) + "0" + "]".repeat(depth);
  const raw =
    JSON.stringify(goodStatus()).slice(0, -1) + `,"extra":${nested}}`;
  assert.deepEqual(expectStatus(readRaw(t, raw)), goodStatus());
});

// Fault: the reader followed a symbolic link and accepted its target instead of refusing the link.
test("a link in place of the file is refused", (t) => {
  const dir = makeDir(t);
  const target = join(dir, "target.json");
  const link = join(dir, "factory.json");
  writeFileSync(target, JSON.stringify(goodStatus()));
  symlinkSync(target, link);
  assert.equal(
    expectProblem(readFactoryStatus(link)),
    "the factory file cannot be read",
  );
});

test("a directory in place of the file is refused", (t) => {
  const dir = makeDir(t);
  const folder = join(dir, "factory.json");
  mkdirSync(folder);
  assert.equal(
    expectProblem(readFactoryStatus(folder)),
    "the factory file cannot be read",
  );
});

test("a missing file is refused without revealing its path", (t) => {
  const dir = makeDir(t);
  const file = join(dir, "missing-factory.json");
  const result = readFactoryStatus(file);
  assert.equal(expectProblem(result), "the factory file cannot be read");
  assert.equal(JSON.stringify(result).includes(file), false);
  assert.equal(JSON.stringify(result).includes(dir), false);
});

test("a relative path is refused", (t) => {
  const dir = makeDir(t);
  const file = join(dir, "factory.json");
  writeFileSync(file, JSON.stringify(goodStatus()));
  assert.equal(
    expectProblem(readFactoryStatus("factory.json")),
    "the factory file path must be absolute",
  );
});

test("an empty path or null path turns the factory off", (t) => {
  const dir = makeDir(t);
  const file = join(dir, "factory.json");
  writeFileSync(file, JSON.stringify(goodStatus()));
  assert.deepEqual(readFactoryStatus(""), { on: false });
  assert.deepEqual(readFactoryStatus(null), { on: false });
});

test("invalid UTF-8 bytes are refused as not valid JSON", (t) => {
  assert.equal(
    expectProblem(readRaw(t, Buffer.from([0x7b, 0xff, 0xfe, 0x7d]))),
    "the factory file is not valid JSON",
  );
});

test("text with quotes, emoji and non-English letters is kept", (t) => {
  const task = {
    id: "T22-07-é",
    title: 'Says "hello" and \'hi\' — café 日本語 🚀',
    state: "running",
  };
  const status = expectStatus(
    readJson(t, { ...goodStatus(), tasks: [task] }),
  );
  assert.deepEqual(status.tasks[0], task);
});

test("repeated calls give the same answer and read the file again", (t) => {
  const dir = makeDir(t);
  const file = join(dir, "factory.json");
  writeFileSync(file, JSON.stringify(goodStatus()));
  const first = expectStatus(readFactoryStatus(file));
  const second = expectStatus(readFactoryStatus(file));
  assert.deepEqual(second, first);

  const next = { ...goodStatus(), loop: "paused", today: { passed: 1, failed: 0 } };
  writeFileSync(file, JSON.stringify(next));
  assert.deepEqual(expectStatus(readFactoryStatus(file)), next);
});

test("a non-object today field is refused", (t) => {
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), today: [] })),
    "the factory file has a wrong shape",
  );
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), today: null })),
    "the factory file has a wrong shape",
  );
});

test("negative, fractional, unsafe and missing counts are refused", (t) => {
  for (const today of [
    { passed: -1, failed: 0 },
    { passed: 1.5, failed: 0 },
    { passed: Number.MAX_SAFE_INTEGER + 1, failed: 0 },
    { passed: 1 },
    { failed: 1 },
  ]) {
    assert.equal(
      expectProblem(readJson(t, { ...goodStatus(), today })),
      "the factory file has a wrong shape",
    );
  }
});

test("a tasks field that is not a list is refused", (t) => {
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), tasks: {} })),
    "the factory file has a wrong shape",
  );
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), tasks: "none" })),
    "the factory file has a wrong shape",
  );
});

test("a task that is not an object is refused", (t) => {
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), tasks: [["T22-01", "Task", "waiting"]] })),
    "the factory file has a wrong shape",
  );
  assert.equal(
    expectProblem(readJson(t, { ...goodStatus(), tasks: [null] })),
    "the factory file has a wrong shape",
  );
});

test("a task id that is empty, blank or not a string is refused", (t) => {
  for (const id of ["", "   \t ", 42, null]) {
    const tasks = [{ id, title: "Task", state: "waiting" }];
    assert.equal(
      expectProblem(readJson(t, { ...goodStatus(), tasks })),
      "the factory file has a wrong shape",
    );
  }
});

test("a task title that is not a string is refused", (t) => {
  for (const title of [42, null, ["Task"]]) {
    const tasks = [{ id: "T22-01", title, state: "waiting" }];
    assert.equal(
      expectProblem(readJson(t, { ...goodStatus(), tasks })),
      "the factory file has a wrong shape",
    );
  }
});

test("a missing required field is refused", (t) => {
  const { updatedAt: _updatedAt, ...noDate } = goodStatus();
  const { loop: _loop, ...noLoop } = goodStatus();
  const { today: _today, ...noToday } = goodStatus();
  const { tasks: _tasks, ...noTasks } = goodStatus();
  for (const value of [noDate, noLoop, noToday, noTasks]) {
    assert.equal(
      expectProblem(readJson(t, value)),
      "the factory file has a wrong shape",
    );
  }
});

test("a problem reply never includes the file content or path", (t) => {
  const dir = makeDir(t);
  const file = join(dir, "factory.json");
  const marker = "factory-content-marker";
  writeFileSync(file, `{"marker": "${marker}", broken`);
  const result = readFactoryStatus(file);
  assert.equal(expectProblem(result), "the factory file is not valid JSON");
  const text = JSON.stringify(result);
  assert.equal(text.includes(marker), false);
  assert.equal(text.includes(file), false);
  assert.equal(text.includes(dir), false);
});
