// Tests for the desk tool that lists waiting changes with their marks.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TOOL = fileURLToPath(new URL("./factory-marks.mjs", import.meta.url));

function orderLine(task, time = "20:03") {
  return `${time} chain + ${task} (abc123, full check passed)\n`;
}

function marksFile(marks) {
  return `${JSON.stringify({ version: 1, marks }, null, 2)}\n`;
}

function entry(mark, note = "", at = "2026-12-26T21:30:00.000Z") {
  return { mark, note, at };
}

function makeShared({ tasks = [], diffs = null, marks = null } = {}) {
  const temp = mkdtempSync(join(tmpdir(), "agnti-factory-marks-"));
  const shared = join(temp, "shared");
  const changes = join(shared, "changes");
  const inbox = join(shared, "tasks");
  mkdirSync(changes, { recursive: true });
  mkdirSync(inbox, { recursive: true });
  writeFileSync(join(changes, "order.txt"), tasks.map((task, i) => orderLine(task, `20:${String(i + 3).padStart(2, "0")}`)).join(""));
  for (const task of diffs ?? tasks) writeFileSync(join(changes, `${task}.diff`), "diff --git a/a.txt b/a.txt\n");
  if (marks !== null) writeFileSync(join(inbox, "review-marks.json"), marksFile(marks));
  return { temp, shared, changes, inbox };
}

function runTool(args) {
  return spawnSync(process.execPath, [TOOL, ...args], { encoding: "utf8" });
}

function snapshot(folder) {
  const out = [];
  const walk = (dir, rel) => {
    for (const name of readdirSync(dir).sort()) {
      const path = join(dir, name);
      const here = rel === "" ? name : `${rel}/${name}`;
      if (lstatSync(path).isDirectory()) {
        out.push(`dir:${here}`);
        walk(path, here);
      } else {
        out.push(`file:${here}:${readFileSync(path, "utf8")}`);
      }
    }
  };
  walk(folder, "");
  return out.join("\n");
}

const FOUR = [
  "TA-20261226-001-alpha",
  "TA-20261226-002-beta",
  "TA-20261226-003-gamma",
  "TA-20261226-004-delta",
];

test("--help prints how to use it and exits 0", () => {
  const result = runTool(["--help"]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /--dir <shared folder>/);
  assert.match(result.stdout, /--only/);
  assert.match(result.stdout, /--json/);
});

test("waiting changes are grouped in order with plain marks, notes and counts", () => {
  const { temp, shared } = makeShared({
    tasks: FOUR,
    marks: {
      "TA-20261226-004-delta": entry("needs-a-reader", "check the auth path"),
      "TA-20261226-001-alpha": entry("looks-right", "small and clear"),
      "TA-20261226-003-gamma": entry("set-aside", "later"),
      "TA-20261226-002-beta": entry("looks-right"),
      "TA-20261226-099-gone": entry("looks-right", "old"),
    },
  });
  try {
    const result = runTool(["--dir", shared]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    const lines = result.stdout.trim().split("\n");
    assert.deepEqual(lines, [
      "Looks right",
      "TA-20261226-001-alpha: Looks right - small and clear",
      "TA-20261226-002-beta: Looks right",
      "",
      "Not marked",
      "",
      "Set aside or needs a reader",
      "TA-20261226-003-gamma: Set aside - later",
      "TA-20261226-004-delta: Needs a reader - check the auth path",
      "",
      "Marks for changes no longer waiting left out: 1.",
      "Counts: 2 looks right, 0 not marked, 2 set aside or needs a reader.",
    ]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a null mark with a note is Not marked and an absent marks file has no marks", () => {
  const withNote = makeShared({
    tasks: ["TA-20261226-010-alpha", "TA-20261226-011-beta"],
    marks: {
      "TA-20261226-010-alpha": entry(null, "only a note"),
      "TA-20261226-011-beta": entry("set-aside"),
    },
  });
  try {
    const result = runTool(["--dir", withNote.shared]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Not marked\nTA-20261226-010-alpha: Not marked - only a note\n/);
    assert.match(result.stdout, /Set aside or needs a reader\nTA-20261226-011-beta: Set aside\n/);
    assert.match(result.stdout, /Counts: 0 looks right, 1 not marked, 1 set aside or needs a reader\.\n$/);
  } finally {
    rmSync(withNote.temp, { recursive: true, force: true });
  }

  const noFile = makeShared({ tasks: ["TA-20261226-012-gamma"] });
  try {
    const result = runTool(["--dir", noFile.shared]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Not marked\nTA-20261226-012-gamma: Not marked\n/);
    assert.match(result.stdout, /Counts: 0 looks right, 1 not marked, 0 set aside or needs a reader\.\n$/);
  } finally {
    rmSync(noFile.temp, { recursive: true, force: true });
  }
});

test("--only looks-right prints just those names, one a line, in order", () => {
  const { temp, shared } = makeShared({
    tasks: FOUR,
    marks: {
      "TA-20261226-004-delta": entry("looks-right"),
      "TA-20261226-001-alpha": entry("looks-right"),
      "TA-20261226-003-gamma": entry("set-aside"),
      "TA-20261226-002-beta": entry("needs-a-reader"),
    },
  });
  try {
    const result = runTool(["--dir", shared, "--only", "looks-right"]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout, "TA-20261226-001-alpha\nTA-20261226-004-delta\n");
    const none = runTool(["--dir", shared, "--only", "set-aside"]);
    assert.equal(none.status, 0, none.stderr);
    assert.equal(none.stdout, "TA-20261226-003-gamma\n");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("--json gives the same changes, groups, counts and left-out marks as data", () => {
  const { temp, shared } = makeShared({
    tasks: FOUR,
    marks: {
      "TA-20261226-001-alpha": entry("looks-right", "fine"),
      "TA-20261226-003-gamma": entry("set-aside", "old"),
      "TA-20261226-099-gone": entry("needs-a-reader"),
      "TA-20261226-098-gone": entry("looks-right"),
    },
  });
  try {
    const result = runTool(["--dir", shared, "--json"]);
    assert.equal(result.status, 0, result.stderr);
    const data = JSON.parse(result.stdout);
    assert.equal(data.changes.length, 4);
    assert.deepEqual(data.changes.map((change) => change.task), [
      "TA-20261226-001-alpha",
      "TA-20261226-002-beta",
      "TA-20261226-003-gamma",
      "TA-20261226-004-delta",
    ]);
    assert.equal(data.changes[0].mark, "looks-right");
    assert.equal(data.changes[0].note, "fine");
    assert.equal(data.changes[1].mark, null);
    assert.equal(data.changes[2].mark, "set-aside");
    assert.deepEqual(data.groups["looks-right"], ["TA-20261226-001-alpha"]);
    assert.deepEqual(data.groups["not-marked"], ["TA-20261226-002-beta", "TA-20261226-004-delta"]);
    assert.deepEqual(data.groups["set-aside-or-needs-a-reader"], ["TA-20261226-003-gamma"]);
    assert.deepEqual(data.counts, { looksRight: 1, notMarked: 2, setAsideOrNeedsAReader: 1 });
    assert.equal(data.ignored, 2);
    assert.equal(data.ignoredMarks, 2);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a mark for a change with no diff or no longer in the order is left out and counted", () => {
  const { temp, shared, changes } = makeShared({
    tasks: ["TA-20261226-020-alpha", "TA-20261226-021-beta", "TA-20261226-022-gamma"],
    diffs: ["TA-20261226-020-alpha"],
    marks: {
      "TA-20261226-020-alpha": entry("looks-right"),
      "TA-20261226-021-beta": entry("looks-right"),
      "TA-20261226-022-gamma": entry("set-aside"),
      "TA-20261226-023-delta": entry("needs-a-reader"),
    },
  });
  try {
    writeFileSync(
      join(changes, "order.txt"),
      [
        orderLine("TA-20261226-020-alpha", "20:03"),
        orderLine("TA-20261226-021-beta", "20:04"),
        orderLine("TA-20261226-022-gamma", "20:05"),
      ].join(""),
    );
    const result = runTool(["--dir", shared]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Looks right\nTA-20261226-020-alpha: Looks right\n\nNot marked\n\nSet aside or needs a reader\n/);
    assert.doesNotMatch(result.stdout, /TA-20261226-021-beta/);
    assert.match(result.stdout, /Marks for changes no longer waiting left out: 3\./);
    assert.match(result.stdout, /Counts: 1 looks right, 0 not marked, 0 set aside or needs a reader\.\n$/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a marks file that is malformed or not the contract's shape prints one line and exits 1", () => {
  const cases = [
    "",
    "not json",
    JSON.stringify({ version: 2, marks: {} }),
    JSON.stringify({ version: 1, marks: {}, extra: true }),
    JSON.stringify({ version: 1, marks: { "TA-20261226-030-alpha": { mark: "looks-right", note: "" } } }),
    JSON.stringify({ version: 1, marks: { "TA-20261226-030-alpha": { mark: "maybe", note: "", at: "2026-12-26T21:30:00.000Z" } } }),
    JSON.stringify({ version: 1, marks: { "TA-20261226-030-alpha": { mark: null, note: "", at: "2026-12-26T21:30:00.000Z" } } }),
    JSON.stringify({ version: 1, marks: { "TA-20261226-030-alpha": { mark: "looks-right", note: "x".repeat(501), at: "2026-12-26T21:30:00.000Z" } } }),
  ];
  for (const text of cases) {
    const { temp, shared, inbox } = makeShared({ tasks: ["TA-20261226-030-alpha"] });
    try {
      writeFileSync(join(inbox, "review-marks.json"), text);
      const result = runTool(["--dir", shared]);
      assert.equal(result.status, 1, text.slice(0, 80));
      assert.equal(result.stdout, "");
      const lines = result.stderr.trim().split("\n");
      assert.equal(lines.length, 1);
      assert.match(lines[0], /no marks could be read/);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
});

test("an oversized or linked marks file is refused without reading it as marks", () => {
  const { temp, shared, inbox } = makeShared({ tasks: ["TA-20261226-040-alpha"] });
  try {
    const big = marksFile({ "TA-20261226-040-alpha": entry("looks-right") }) + " ".repeat(512 * 1024);
    writeFileSync(join(inbox, "review-marks.json"), big);
    const bigResult = runTool(["--dir", shared]);
    assert.equal(bigResult.status, 1);
    assert.equal(bigResult.stdout, "");
    assert.equal(bigResult.stderr.trim().split("\n").length, 1);
    assert.match(bigResult.stderr, /no marks could be read/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }

  const linked = makeShared({ tasks: ["TA-20261226-041-alpha"] });
  try {
    const outside = join(linked.temp, "outside-marks.json");
    writeFileSync(outside, marksFile({ "TA-20261226-041-alpha": entry("looks-right") }));
    symlinkSync(outside, join(linked.inbox, "review-marks.json"));
    const result = runTool(["--dir", linked.shared]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /no marks could be read/);
  } finally {
    rmSync(linked.temp, { recursive: true, force: true });
  }
});

test("the tool writes nothing and applies nothing", () => {
  const { temp, shared } = makeShared({
    tasks: FOUR,
    marks: {
      "TA-20261226-001-alpha": entry("looks-right", "fine"),
      "TA-20261226-003-gamma": entry("set-aside"),
    },
  });
  try {
    const before = snapshot(temp);
    for (const args of [
      ["--dir", shared],
      ["--dir", shared, "--json"],
      ["--dir", shared, "--only", "looks-right"],
    ]) {
      const result = runTool(args);
      assert.equal(result.status, 0, result.stderr);
    }
    assert.equal(snapshot(temp), before);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a missing folder or a bad option exits with a plain error and no output on stdout", () => {
  const missingPath = join(tmpdir(), `agnti-factory-marks-missing-${process.pid}`);
  const missing = runTool(["--dir", missingPath]);
  assert.notEqual(missing.status, 0);
  assert.equal(missing.stdout, "");
  assert.equal(missing.stderr.trim().split("\n").length, 1);

  const { temp, shared } = makeShared({ tasks: ["TA-20261226-050-alpha"] });
  try {
    const bad = runTool(["--dir", shared, "--only", "sometimes"]);
    assert.notEqual(bad.status, 0);
    assert.equal(bad.stdout, "");
    assert.equal(bad.stderr.trim().split("\n").length, 1);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
