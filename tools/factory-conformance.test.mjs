// Tests for the tool that checks whether a factory folder keeps Contract 1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CONFORMANCE = fileURLToPath(new URL("./factory-conformance.mjs", import.meta.url));
const STATUS = fileURLToPath(new URL("./factory-status.mjs", import.meta.url));

const TASK_NAME = "T53-01-conforms.md";
const DIFF_NAME = "T53-01-conforms.diff";
const ORDER = "20:03 chain + T53-01-conforms (abc123, full check passed)\n";

function taskText(extra = "") {
  return [
    "# T53-01: A task that conforms",
    "",
    "A small task.",
    "",
    "**May touch:** `tools/example.mjs`",
    "",
    "**Done when:**",
    "```",
    "node --test tools/example.test.mjs",
    "```",
    "",
  ].join("\n") + extra;
}

function diffText(path = "tools/example.mjs") {
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    "@@ -1 +1 @@",
    "-old line",
    "+new line",
    "",
  ].join("\n");
}

function runConformance(dir, extra = []) {
  return spawnSync(process.execPath, [CONFORMANCE, "--dir", dir, ...extra], { encoding: "utf8" });
}

function runConformanceAll(dir, extra = []) {
  return spawnSync(process.execPath, [CONFORMANCE, "--all", dir, ...extra], { encoding: "utf8" });
}

function ruleLine(output, rule) {
  return output.split(/\r?\n/).find((line) => line.startsWith(`${rule}:`)) ?? "";
}

function markEntry(mark, note = "", at = "2026-12-26T21:30:00.000Z") {
  return { mark, note, at };
}

function marksText(marks) {
  return `${JSON.stringify({ version: 1, marks }, null, 2)}\n`;
}

function writeMarks(dir, text) {
  writeFileSync(join(dir, "tasks", "review-marks.json"), text);
}

function fillConforming(dir, ledgerDir) {
  const tasks = join(dir, "tasks");
  const changes = join(dir, "changes");
  mkdirSync(tasks, { recursive: true });
  mkdirSync(changes, { recursive: true });
  writeFileSync(join(tasks, TASK_NAME), taskText());
  writeFileSync(join(tasks, "_common.md"), "# Common: shared rules\n");
  writeFileSync(join(tasks, "README.md"), "# README: about this folder\n");
  writeFileSync(join(changes, DIFF_NAME), diffText());
  writeFileSync(join(changes, "order.txt"), ORDER);

  const ledger = join(ledgerDir, `${basename(dir)}-ledger.txt`);
  const header = "time|task|model|result|model seconds|tokens|reason|run folder";
  writeFileSync(ledger, [
    header,
    "21:07|T53-01-conforms|vendor/model|PASS|10|input 10 output 5||run/folder",
    "",
  ].join("\n"));
  const built = spawnSync(process.execPath, [
    STATUS, "--ledger", ledger, "--tasks", tasks, "--out", join(dir, "factory-status.json"),
    "--loop", "paused",
  ], { encoding: "utf8" });
  assert.equal(built.status, 0, built.stderr);
}

function makeConforming() {
  const temp = mkdtempSync(join(tmpdir(), "agnti-factory-conformance-"));
  const dir = join(temp, "factory");
  fillConforming(dir, temp);
  return { temp, dir };
}

test("a conforming folder reports seven ok rules and exit 0", () => {
  const { temp, dir } = makeConforming();
  try {
    const result = runConformance(dir);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    const lines = result.stdout.trim().split(/\r?\n/);
    for (const rule of [
      "status file", "task files", "marks file", "diff files", "order file", "absolute paths", "key-looking lines",
    ]) {
      assert.equal(ruleLine(result.stdout, rule), `${rule}: ok`);
    }
    assert.equal(lines[lines.length - 1], "Conforms to contract 1");

    const jsonResult = runConformance(dir, ["--json"]);
    assert.equal(jsonResult.status, 0, jsonResult.stderr);
    const report = JSON.parse(jsonResult.stdout);
    assert.equal(report.contract, 1);
    assert.equal(report.conforms, true);
    assert.equal(report.failed, 0);
    assert.equal(report.rules.length, 7);
    assert.deepEqual(report.notes, []);
    assert.ok(report.rules.every((item) => item.ok && item.message === "ok"));
    assert.equal(report.rules.find((item) => item.rule === "marks file").ok, true);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a missing folder is a plain one-line error with exit 2", () => {
  const missing = join(tmpdir(), `agnti-factory-conformance-missing-${process.pid}-${Date.now()}`);
  const result = runConformance(missing);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
  const lines = result.stderr.trim().split(/\r?\n/);
  assert.equal(lines.length, 1);
  assert.ok(lines[0].startsWith("factory-conformance:"));
});

test("a broken status file fails the status rule and names the file", () => {
  const { temp, dir } = makeConforming();
  try {
    writeFileSync(join(dir, "factory-status.json"), JSON.stringify({ updatedAt: "2026-12-25T10:00:00Z" }));
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "status file");
    assert.ok(line.includes("factory-status.json"), line);
    assert.notEqual(line, "status file: ok");
    assert.equal(ruleLine(result.stdout, "task files"), "task files: ok");
    assert.match(result.stdout, /Does not conform to contract 1: 1 rule failed/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a task without a done-when fenced block fails the task rule", () => {
  const { temp, dir } = makeConforming();
  try {
    writeFileSync(
      join(dir, "tasks", TASK_NAME),
      taskText().replace("**Done when:**\n```\nnode --test tools/example.test.mjs\n```\n", "**Done when:**\n"),
    );
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "task files");
    assert.ok(line.includes(`tasks/${TASK_NAME}`), line);
    assert.ok(!line.endsWith(": ok"));
    assert.equal(ruleLine(result.stdout, "diff files"), "diff files: ok");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a diff that does not start like a unified diff fails the diff rule", () => {
  const { temp, dir } = makeConforming();
  try {
    writeFileSync(join(dir, "changes", DIFF_NAME), "not a diff at all\n");
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "diff files");
    assert.ok(line.includes(`changes/${DIFF_NAME}`), line);
    assert.ok(!line.endsWith(": ok"));
    assert.equal(ruleLine(result.stdout, "order file"), "order file: ok");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a diff naming a path outside the repository fails the diff rule", () => {
  const { temp, dir } = makeConforming();
  try {
    writeFileSync(join(dir, "changes", DIFF_NAME), diffText("../outside.mjs"));
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "diff files");
    assert.ok(line.includes(`changes/${DIFF_NAME}`), line);
    assert.ok(!line.endsWith(": ok"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("an order file naming a change without a diff fails the order rule", () => {
  const { temp, dir } = makeConforming();
  try {
    writeFileSync(
      join(dir, "changes", "order.txt"),
      "20:04 chain + T53-02-ghost (def456, full check passed)\n",
    );
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "order file");
    assert.ok(line.includes("changes/order.txt"), line);
    assert.ok(line.includes("T53-02-ghost"), line);
    assert.ok(!line.endsWith(": ok"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("an absolute path outside the folder fails the absolute path rule", () => {
  const { temp, dir } = makeConforming();
  try {
    const outside = `/${"var"}/outside/file.txt`;
    writeFileSync(join(dir, "notes.txt"), `see ${outside}\n`);
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "absolute paths");
    assert.ok(line.includes("notes.txt"), line);
    assert.ok(!line.endsWith(": ok"));
    assert.equal(ruleLine(result.stdout, "key-looking lines"), "key-looking lines: ok");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a line that looks like a key fails the key rule", () => {
  const { temp, dir } = makeConforming();
  try {
    const name = "to" + "ken";
    const value = "A".repeat(24);
    writeFileSync(join(dir, "notes.txt"), `${name} = ${value}\n`);
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "key-looking lines");
    assert.ok(line.includes("notes.txt"), line);
    assert.ok(!line.endsWith(": ok"));
    assert.equal(ruleLine(result.stdout, "absolute paths"), "absolute paths: ok");

    const jsonResult = runConformance(dir, ["--json"]);
    assert.equal(jsonResult.status, 1);
    const report = JSON.parse(jsonResult.stdout);
    assert.equal(report.conforms, false);
    assert.equal(report.failed, 1);
    const keyRule = report.rules.find((item) => item.rule === "key-looking lines");
    assert.equal(keyRule.ok, false);
    assert.ok(keyRule.message.includes("notes.txt"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("the ledger and status tool output in a conforming folder carry no outside path", () => {
  const { temp, dir } = makeConforming();
  try {
    const statusText = readFileSync(join(dir, "factory-status.json"), "utf8");
    assert.equal(statusText.includes(dirname(dir)), false);
    const result = runConformance(dir);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a sound marks file passes the marks rule and a missing one is not a fault", () => {
  const { temp, dir } = makeConforming();
  try {
    writeMarks(dir, marksText({
      "T53-01-conforms": markEntry("looks-right", "x".repeat(500)),
    }));
    const result = runConformance(dir);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(ruleLine(result.stdout, "marks file"), "marks file: ok");
    assert.equal(ruleLine(result.stdout, "task files"), "task files: ok");
    assert.equal(ruleLine(result.stdout, "key-looking lines"), "key-looking lines: ok");
    assert.equal(ruleLine(result.stdout, "absolute paths"), "absolute paths: ok");
    const report = JSON.parse(runConformance(dir, ["--json"]).stdout);
    assert.equal(report.conforms, true);
    assert.equal(report.rules.find((item) => item.rule === "marks file").ok, true);
    assert.deepEqual(report.notes, []);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }

  const plain = makeConforming();
  try {
    const result = runConformance(plain.dir);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(ruleLine(result.stdout, "marks file"), "marks file: ok");
  } finally {
    rmSync(plain.temp, { recursive: true, force: true });
  }
});

test("a mark for a change no longer in the changes folder is a note, not a fault", () => {
  const { temp, dir } = makeConforming();
  try {
    writeMarks(dir, marksText({
      "T53-01-conforms": markEntry("looks-right"),
      "T53-99-gone": markEntry("set-aside", "applied already"),
    }));
    const result = runConformance(dir);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(ruleLine(result.stdout, "marks file"), "marks file: ok");
    assert.match(result.stdout, /^note: .*T53-99-gone.*no change in the changes folder$/m);
    assert.equal(result.stdout.trim().split(/\r?\n/).at(-1), "Conforms to contract 1");
    const jsonResult = runConformance(dir, ["--json"]);
    assert.equal(jsonResult.status, 0, jsonResult.stderr);
    const report = JSON.parse(jsonResult.stdout);
    assert.equal(report.conforms, true);
    assert.equal(report.failed, 0);
    assert.ok(report.notes.some((note) => note.includes("T53-99-gone")));
    assert.equal(report.rules.find((item) => item.rule === "marks file").ok, true);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a marks file that breaks the contract shape fails the marks rule with one plain line per fault", () => {
  const task = "T53-01-conforms";
  const sentinel = "do-not-print-this-text";
  const many = {};
  for (let i = 1; i <= 1001; i++) {
    many[`T53-${String(i).padStart(3, "0")}-task`] = markEntry("looks-right");
  }
  const cases = [
    { name: "not json", text: `{ ${sentinel}`, names: [] },
    { name: "not an object", text: "[]", names: [] },
    { name: "version", text: JSON.stringify({ version: 2, marks: {} }), names: [] },
    { name: "extra top field", text: JSON.stringify({ version: 1, marks: {}, [sentinel]: true }), names: [] },
    { name: "marks not an object", text: JSON.stringify({ version: 1, marks: [] }), names: [] },
    { name: "too many marks", text: marksText(many), names: [] },
    { name: "bad task name", text: marksText({ "not a task name": markEntry("looks-right") }), names: [] },
    { name: "entry not an object", text: marksText({ [task]: sentinel }), names: [task] },
    { name: "extra entry field", text: marksText({ [task]: { ...markEntry("looks-right"), extra: sentinel } }), names: [task] },
    { name: "missing entry field", text: marksText({ [task]: { mark: "looks-right", note: "" } }), names: [task] },
    { name: "bad mark", text: marksText({ [task]: markEntry(sentinel) }), names: [task] },
    { name: "bad note type", text: marksText({ [task]: markEntry("looks-right", 42) }), names: [task] },
    { name: "long note", text: marksText({ [task]: markEntry("looks-right", `${sentinel}${"x".repeat(500)}`) }), names: [task] },
    { name: "bad at", text: marksText({ [task]: markEntry("looks-right", "", sentinel) }), names: [task] },
    { name: "null mark with empty note", text: marksText({ [task]: markEntry(null, "") }), names: [task] },
  ];
  for (const item of cases) {
    const { temp, dir } = makeConforming();
    try {
      writeMarks(dir, item.text);
      const result = runConformance(dir);
      assert.equal(result.status, 1, item.name);
      const line = ruleLine(result.stdout, "marks file");
      assert.ok(line.includes("tasks/review-marks.json"), `${item.name}: ${line}`);
      assert.ok(!line.endsWith(": ok"), item.name);
      assert.equal(line.split("\n").length, 1, item.name);
      for (const name of item.names) assert.ok(line.includes(name), `${item.name}: ${line}`);
      assert.equal(result.stdout.includes(sentinel), false, `${item.name} printed the file content`);
      const jsonResult = runConformance(dir, ["--json"]);
      assert.equal(jsonResult.status, 1, item.name);
      const report = JSON.parse(jsonResult.stdout);
      assert.equal(report.conforms, false, item.name);
      const rule = report.rules.find((entry) => entry.rule === "marks file");
      assert.equal(rule.ok, false, item.name);
      assert.ok(rule.message.includes("tasks/review-marks.json"), `${item.name}: ${rule.message}`);
      assert.equal(rule.message.includes(sentinel), false, item.name);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
});

test("a linked marks file is refused without following it to its target", () => {
  const { temp, dir } = makeConforming();
  try {
    const outside = join(temp, "outside-marks.json");
    writeFileSync(outside, marksText({
      "T53-01-conforms": markEntry("looks-right", "outside-content-that-must-stay-unread"),
    }));
    symlinkSync(outside, join(dir, "tasks", "review-marks.json"));
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "marks file");
    assert.ok(line.includes("tasks/review-marks.json"), line);
    assert.match(line, /link|plain file/);
    assert.equal(result.stdout.includes("outside-content-that-must-stay-unread"), false);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("a marks file over 512 KB is refused", () => {
  const { temp, dir } = makeConforming();
  try {
    const text = marksText({ "T53-01-conforms": markEntry("looks-right") }) +
      " ".repeat(512 * 1024);
    writeMarks(dir, text);
    const result = runConformance(dir);
    assert.equal(result.status, 1);
    const line = ruleLine(result.stdout, "marks file");
    assert.ok(line.includes("tasks/review-marks.json"), line);
    assert.match(line, /512 KB/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("checking the marks file leaves the folder and the file unchanged", () => {
  const { temp, dir } = makeConforming();
  try {
    const text = marksText({
      "T53-01-conforms": markEntry("looks-right", "note kept"),
      "T53-99-gone": markEntry("set-aside"),
    });
    writeMarks(dir, text);
    const before = readFileSync(join(dir, "tasks", "review-marks.json"), "utf8");
    const result = runConformance(dir);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(dir, "tasks", "review-marks.json"), "utf8"), before);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("--all checks every factory folder in name order and counts the sound and faulty ones", () => {
  const temp = mkdtempSync(join(tmpdir(), "agnti-factory-conformance-all-"));
  const factories = join(temp, "factories");
  mkdirSync(factories);
  try {
    for (const name of ["desk-two", "cloud-runner", "alpha"]) {
      fillConforming(join(factories, name), temp);
    }
    writeFileSync(join(factories, "cloud-runner", "factory-status.json"), "{}");

    const result = runConformanceAll(factories);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stderr, "");
    const alpha = result.stdout.indexOf("== alpha ==");
    const cloud = result.stdout.indexOf("== cloud-runner ==");
    const desk = result.stdout.indexOf("== desk-two ==");
    assert.ok(alpha !== -1 && cloud > alpha && desk > cloud, result.stdout);
    assert.match(result.stdout, /== alpha ==\nstatus file: ok\n/);
    assert.match(result.stdout, /== cloud-runner ==\nstatus file: (?!ok)\S/);
    assert.match(result.stdout, /== cloud-runner ==[\s\S]*Does not conform to contract 1: 1 rule failed/);
    assert.equal(result.stdout.trim().split(/\r?\n/).at(-1), "Factories checked: 2 sound, 1 with faults");

    const jsonResult = runConformanceAll(factories, ["--json"]);
    assert.equal(jsonResult.status, 1, jsonResult.stderr);
    const report = JSON.parse(jsonResult.stdout);
    assert.equal(report.contract, 1);
    assert.deepEqual(report.factories.map((item) => item.name), ["alpha", "cloud-runner", "desk-two"]);
    assert.equal(report.sound, 2);
    assert.equal(report.faults, 1);
    assert.equal(report.summary, "Factories checked: 2 sound, 1 with faults");
    assert.deepEqual(report.notes, []);
    for (const factory of report.factories) {
      assert.equal(factory.rules.length, 7);
      assert.equal(factory.conforms, factory.failed === 0);
    }
    assert.equal(report.factories.find((item) => item.name === "cloud-runner").failed, 1);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("--all exits 0 when every checked factory is sound", () => {
  const temp = mkdtempSync(join(tmpdir(), "agnti-factory-conformance-all-"));
  const factories = join(temp, "factories");
  mkdirSync(factories);
  try {
    fillConforming(join(factories, "alpha"), temp);
    fillConforming(join(factories, "beta"), temp);
    const result = runConformanceAll(factories);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.includes("note:"), false);
    assert.equal(result.stdout.trim().split(/\r?\n/).at(-1), "Factories checked: 2 sound, 0 with faults");
    const jsonResult = runConformanceAll(factories, ["--json"]);
    assert.equal(jsonResult.status, 0, jsonResult.stderr);
    const report = JSON.parse(jsonResult.stdout);
    assert.equal(report.sound, 2);
    assert.equal(report.faults, 0);
    assert.deepEqual(report.factories.map((item) => item.name), ["alpha", "beta"]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("--all notes links, files and badly named folders without following links", () => {
  const temp = mkdtempSync(join(tmpdir(), "agnti-factory-conformance-all-"));
  const factories = join(temp, "factories");
  mkdirSync(factories);
  const longName = "a".repeat(42);
  try {
    fillConforming(join(factories, "alpha"), temp);
    const outside = join(temp, "broken");
    mkdirSync(outside);
    symlinkSync(outside, join(factories, "linked"));
    writeFileSync(join(factories, "notes.txt"), "a plain file\n");
    mkdirSync(join(factories, "Bad_Name"));
    mkdirSync(join(factories, "-leading"));
    mkdirSync(join(factories, longName));

    const result = runConformanceAll(factories);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(result.stderr, "");
    const notes = result.stdout.split(/\r?\n/).filter((line) => line.startsWith("note: "));
    for (const expected of [
      "note: linked: passed over: is a link",
      "note: notes.txt: passed over: is a file",
      "note: Bad_Name: passed over: name does not fit the rule",
      "note: -leading: passed over: name does not fit the rule",
      `note: ${longName}: passed over: name does not fit the rule`,
    ]) {
      assert.ok(notes.includes(expected), `${expected}\n${result.stdout}`);
    }
    assert.equal(result.stdout.includes("== linked =="), false);
    assert.equal(result.stdout.includes("== broken =="), false);
    assert.ok(result.stdout.includes("== alpha ==\n"));
    assert.equal(result.stdout.trim().split(/\r?\n/).at(-1), "Factories checked: 1 sound, 0 with faults");

    const jsonResult = runConformanceAll(factories, ["--json"]);
    assert.equal(jsonResult.status, 0, jsonResult.stderr);
    const report = JSON.parse(jsonResult.stdout);
    assert.deepEqual(report.factories.map((item) => item.name), ["alpha"]);
    assert.equal(report.faults, 0);
    assert.ok(report.notes.includes("linked: passed over: is a link"));
    assert.ok(report.notes.includes("notes.txt: passed over: is a file"));
    assert.ok(report.notes.includes("Bad_Name: passed over: name does not fit the rule"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("--all refuses a linked factories folder without following it", () => {
  const temp = mkdtempSync(join(tmpdir(), "agnti-factory-conformance-all-"));
  const real = join(temp, "real-factories");
  mkdirSync(real);
  try {
    fillConforming(join(real, "alpha"), temp);
    const link = join(temp, "linked-factories");
    symlinkSync(real, link);
    const result = runConformanceAll(link);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /link/);
    assert.equal(result.stderr.includes("== alpha =="), false);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("--all notes a factory beyond the twentieth instead of checking it", () => {
  const temp = mkdtempSync(join(tmpdir(), "agnti-factory-conformance-all-"));
  const factories = join(temp, "factories");
  mkdirSync(factories);
  try {
    const names = Array.from({ length: 21 }, (_, i) => `factory-${String(i + 1).padStart(2, "0")}`);
    fillConforming(join(factories, names[0]), temp);
    for (const name of names.slice(1)) {
      cpSync(join(factories, names[0]), join(factories, name), { recursive: true });
    }
    const result = runConformanceAll(factories);
    assert.equal(result.status, 0, result.stderr);
    const headings = result.stdout.split(/\r?\n/).filter((line) => line.startsWith("== "));
    assert.equal(headings.length, 20);
    assert.equal(headings.includes("== factory-21 =="), false);
    assert.match(result.stdout, /^note: factory-21: passed over: beyond the twentieth$/m);
    assert.equal(result.stdout.trim().split(/\r?\n/).at(-1), "Factories checked: 20 sound, 0 with faults");
    const report = JSON.parse(runConformanceAll(factories, ["--json"]).stdout);
    assert.equal(report.factories.length, 20);
    assert.equal(report.sound, 20);
    assert.equal(report.faults, 0);
    assert.ok(report.notes.includes("factory-21: passed over: beyond the twentieth"));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
