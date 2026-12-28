// A second reader's tests for the three desk tools that read factory files.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildStatus } from "./factory-status.mjs";

const STATUS = fileURLToPath(new URL("./factory-status.mjs", import.meta.url));
const MARKS = fileURLToPath(new URL("./factory-marks.mjs", import.meta.url));
const CONFORMANCE = fileURLToPath(new URL("./factory-conformance.mjs", import.meta.url));
const HEADER = "time|task|model|result|model seconds|tokens|reason|run folder";
const MARK_AT = "2026-12-26T21:30:00.000Z";
const ORDER = "20:03 chain + T53-01-conforms (abc123, full check passed)\n";

function run(tool, args, options = {}) {
  return spawnSync(process.execPath, [tool, ...args], {
    encoding: "utf8",
    timeout: 20000,
    ...options,
  });
}

function makeTemp(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function statusInputs(dir, options = {}) {
  const ledger = join(dir, "ledger.txt");
  const tasks = join(dir, "tasks");
  mkdirSync(tasks, { recursive: true });
  writeFileSync(ledger, `${options.header ?? HEADER}\n${options.lines ?? ""}`);
  if (options.taskName !== undefined) {
    writeFileSync(join(tasks, options.taskName), options.taskText ?? "# T1: A task\n");
  }
  return { ledger, tasks, out: join(dir, "status.json") };
}

function conformingTaskText() {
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
  ].join("\n");
}

function conformingDiff() {
  return [
    "diff --git a/tools/example.mjs b/tools/example.mjs",
    "--- a/tools/example.mjs",
    "+++ b/tools/example.mjs",
    "@@ -1 +1 @@",
    "-old line",
    "+new line",
    "",
  ].join("\n");
}

function fillConforming(dir, temp) {
  const tasks = join(dir, "tasks");
  const changes = join(dir, "changes");
  mkdirSync(tasks, { recursive: true });
  mkdirSync(changes, { recursive: true });
  writeFileSync(join(tasks, "T53-01-conforms.md"), conformingTaskText());
  writeFileSync(join(tasks, "_common.md"), "# Common: shared rules\n");
  writeFileSync(join(tasks, "README.md"), "# README: about this folder\n");
  writeFileSync(join(changes, "T53-01-conforms.diff"), conformingDiff());
  writeFileSync(join(changes, "order.txt"), ORDER);
  const ledger = join(temp, "conformance-ledger.txt");
  writeFileSync(ledger, [
    HEADER,
    "21:07|T53-01-conforms|vendor/model|PASS|10|input 10 output 5||run/folder",
    "",
  ].join("\n"));
  const built = run(STATUS, [
    "--ledger", ledger, "--tasks", tasks, "--out", join(dir, "factory-status.json"), "--loop", "paused",
  ]);
  assert.equal(built.status, 0, built.stderr);
}

function marksFixture(temp, tasks, diffs, marksText) {
  const shared = join(temp, "shared");
  const changes = join(shared, "changes");
  const inbox = join(shared, "tasks");
  mkdirSync(changes, { recursive: true });
  mkdirSync(inbox, { recursive: true });
  writeFileSync(join(changes, "order.txt"), tasks.map((task, i) => (
    `20:${String(i + 3).padStart(2, "0")} chain + ${task} (abc123, full check passed)\n`
  )).join(""));
  for (const task of diffs) writeFileSync(join(changes, `${task}.diff`), "diff --git a/a b/a\n");
  if (marksText !== undefined) writeFileSync(join(inbox, "review-marks.json"), marksText);
  return { shared, changes, inbox };
}

function marksJson(task, note = "", at = MARK_AT, mark = "looks-right") {
  return `${JSON.stringify({ version: 1, marks: { [task]: { mark, note, at } } }, null, 2)}\n`;
}

test("factory-status refuses missing, bad and valueless options without writing", () => {
  const temp = makeTemp("agnti-second-status-args-");
  try {
    const { ledger, tasks, out } = statusInputs(temp, { taskName: "T1-a.md" });
    const cases = [
      [],
      ["--ledger", ledger],
      ["--ledger", ledger, "--tasks", tasks],
      ["--ledger", ledger, "--tasks", tasks, "--out", out, "--loop", "sleeping"],
      ["--ledger", ledger, "--tasks", tasks, "--out"],
      ["--ledger", ledger, "--tasks", tasks, "--out", out, "--usage"],
      ["--ledger", ledger, "--tasks", tasks, "--out", out, "--patches", join(temp, "no-patches"), "--chain", ledger],
    ];
    for (const args of cases) {
      const result = run(STATUS, args);
      assert.equal(result.status, 1, args.join(" "));
      assert.equal(result.stdout, "");
      assert.ok(result.stderr.trim().length > 0, args.join(" "));
      assert.equal(existsSync(out), false, args.join(" "));
    }
    assert.deepEqual(readdirSync(temp).sort(), ["ledger.txt", "tasks"]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-status refuses an unknown option instead of silently ignoring it", { skip: "Flagged: factory-status ignores an unknown or misspelled option and exits 0 as if it were not given" }, () => {
  const temp = makeTemp("agnti-second-status-unknown-");
  try {
    const { ledger, tasks, out } = statusInputs(temp, { taskName: "T1-a.md" });
    const result = run(STATUS, [
      "--ledger", ledger, "--tasks", tasks, "--out", out, "--unknown", "value",
    ]);
    assert.equal(result.status, 1);
    assert.equal(existsSync(out), false);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-status accepts paths starting with a dash and leaves no temporary file", () => {
  const temp = makeTemp("agnti-second-status-dash-");
  try {
    mkdirSync(join(temp, "-tasks"));
    writeFileSync(join(temp, "-ledger.txt"), `${HEADER}\n`);
    writeFileSync(join(temp, "-tasks", "T1-a.md"), "# T1: A task\n");
    const result = run(STATUS, [
      "--ledger", "-ledger.txt", "--tasks", "-tasks", "--out", "-status.json",
    ], { cwd: temp });
    assert.equal(result.status, 0, result.stderr);
    const written = JSON.parse(readFileSync(join(temp, "-status.json"), "utf8"));
    assert.equal(written.loop, "stopped");
    assert.deepEqual(written.tasks.map((task) => task.id), ["T1"]);
    assert.deepEqual(readdirSync(temp).sort(), ["-ledger.txt", "-status.json", "-tasks"]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-status refuses a linked ledger or tasks folder", { skip: "Flagged: factory-status follows a linked ledger file or a linked tasks folder instead of refusing it" }, () => {
  const temp = makeTemp("agnti-second-status-link-");
  try {
    const realTasks = join(temp, "real-tasks");
    const realLedger = join(temp, "real-ledger.txt");
    mkdirSync(realTasks);
    writeFileSync(join(realTasks, "T1-a.md"), "# T1: A task\n");
    writeFileSync(realLedger, `${HEADER}\n`);

    const linkedLedger = join(temp, "ledger-link.txt");
    symlinkSync(realLedger, linkedLedger);
    const outOne = join(temp, "one.json");
    const first = run(STATUS, ["--ledger", linkedLedger, "--tasks", realTasks, "--out", outOne]);
    assert.notEqual(first.status, 0);
    assert.equal(existsSync(outOne), false);

    const linkedTasks = join(temp, "tasks-link");
    symlinkSync(realTasks, linkedTasks);
    const outTwo = join(temp, "two.json");
    const second = run(STATUS, ["--ledger", realLedger, "--tasks", linkedTasks, "--out", outTwo]);
    assert.notEqual(second.status, 0);
    assert.equal(existsSync(outTwo), false);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-status cuts a long task id to the status file cap", { skip: "Flagged: factory-status writes a task id longer than the 160 character cap, so the Record server refuses the whole status file" }, () => {
  const temp = makeTemp("agnti-second-status-longid-");
  try {
    const longName = `T${"A".repeat(180)}.md`;
    const { ledger, tasks, out } = statusInputs(temp, { taskName: longName, taskText: "# T: Long id\n" });
    const result = run(STATUS, ["--ledger", ledger, "--tasks", tasks, "--out", out]);
    assert.equal(result.status, 0, result.stderr);
    const status = JSON.parse(readFileSync(out, "utf8"));
    assert.ok(status.tasks[0].id.length <= 160, `id is ${status.tasks[0].id.length} characters`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-status reads a 50 MB ledger and writes only the output file", () => {
  const temp = makeTemp("agnti-second-status-big-");
  try {
    const { ledger, tasks, out } = statusInputs(temp, { taskName: "T1-a.md" });
    truncateSync(ledger, 50 * 1024 * 1024);
    const result = run(STATUS, ["--ledger", ledger, "--tasks", tasks, "--out", out]);
    assert.equal(result.status, 0, result.stderr);
    const text = readFileSync(out, "utf8");
    assert.ok(text.length < 10000);
    assert.equal(JSON.parse(text).tasks[0].id, "T1");
    assert.deepEqual(readdirSync(temp).sort(), ["ledger.txt", "status.json", "tasks"]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-status leaves no temporary file when the output path is a folder", () => {
  const temp = makeTemp("agnti-second-status-outfolder-");
  try {
    const { ledger, tasks } = statusInputs(temp, { taskName: "T1-a.md" });
    mkdirSync(join(temp, "out"));
    const result = run(STATUS, ["--ledger", ledger, "--tasks", tasks, "--out", join(temp, "out")]);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.trim().length > 0);
    assert.deepEqual(readdirSync(temp).sort(), ["ledger.txt", "out", "tasks"]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-status encodes a control code in a task title and does not let a chained prototype key count", () => {
  const temp = makeTemp("agnti-second-status-control-");
  try {
    const { ledger, tasks, out } = statusInputs(temp, {
      taskName: "TA-1.md",
      taskText: "# TA-1: bad \x1b[31m title\n",
    });
    const result = run(STATUS, ["--ledger", ledger, "--tasks", tasks, "--out", out]);
    assert.equal(result.status, 0, result.stderr);
    const bytes = readFileSync(out);
    assert.equal(bytes.includes(0x1b), false);
    const status = JSON.parse(bytes.toString("utf8"));
    assert.equal(status.tasks[0].id, "TA-1");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }

  const chain = [
    "20:00 chain + __proto__ (abc123, full check passed)",
    "20:01 chain + constructor (def456, full check passed)",
    "20:02 chain + toString (ghi789, full check passed)",
  ].join("\n") + "\n";
  const built = buildStatus({
    ledgerText: `${HEADER}\n`,
    now: new Date("2026-12-19T10:00:00Z"),
    chainText: chain,
    diffTexts: {},
  });
  assert.equal(built.waiting.total, 0);
  assert.deepEqual(built.waiting.changes, []);
});

test("factory-marks refuses linked shared, changes and tasks folders", () => {
  const temp = makeTemp("agnti-second-marks-link-");
  try {
    const { shared } = marksFixture(temp, ["T1-a"], ["T1-a"], marksJson("T1-a"));
    const rootLink = join(temp, "shared-link");
    symlinkSync(shared, rootLink);
    const first = run(MARKS, ["--dir", rootLink]);
    assert.equal(first.status, 2);
    assert.equal(first.stdout, "");

    const changesLinkTemp = join(temp, "changes-case");
    const realChanges = join(changesLinkTemp, "real-changes");
    const sharedTwo = join(changesLinkTemp, "shared");
    mkdirSync(realChanges, { recursive: true });
    mkdirSync(join(sharedTwo, "tasks"), { recursive: true });
    writeFileSync(join(realChanges, "order.txt"), ORDER);
    symlinkSync(realChanges, join(sharedTwo, "changes"));
    const second = run(MARKS, ["--dir", sharedTwo]);
    assert.equal(second.status, 1);
    assert.equal(second.stdout, "");

    const tasksLinkTemp = join(temp, "tasks-case");
    const sharedThree = join(tasksLinkTemp, "shared");
    const realTasks = join(tasksLinkTemp, "real-tasks");
    mkdirSync(join(sharedThree, "changes"), { recursive: true });
    mkdirSync(realTasks, { recursive: true });
    writeFileSync(join(sharedThree, "changes", "order.txt"), ORDER);
    writeFileSync(join(realTasks, "review-marks.json"), marksJson("T53-01-conforms"));
    symlinkSync(realTasks, join(sharedThree, "tasks"));
    const third = run(MARKS, ["--dir", sharedThree]);
    assert.equal(third.status, 1);
    assert.equal(third.stdout, "");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-marks refuses an invalid UTF-8 marks file", { skip: "Flagged: factory-marks accepts invalid UTF-8 inside a marks note by replacing the bytes with a replacement character" }, () => {
  const temp = makeTemp("agnti-second-marks-utf8-");
  try {
    const prefix = Buffer.from('{"version":1,"marks":{"T1-a":{"mark":"looks-right","note":"', "utf8");
    const suffix = Buffer.from(`","at":"${MARK_AT}"}}}\n`, "utf8");
    const bad = Buffer.concat([prefix, Buffer.from([0xff]), suffix]);
    const { shared } = marksFixture(temp, ["T1-a"], ["T1-a"], bad);
    const result = run(MARKS, ["--dir", shared]);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-marks refuses prototype keys, control codes and 50 MB files without echoing file text", () => {
  const cases = [
    `{"version":1,"marks":{"__proto__":{"mark":"looks-right","note":"","at":"${MARK_AT}"}}}\n`,
    `{"version":1,"marks":{"T1-a":{"mark":"looks-right","note":"bad \\u001b[31m note","at":"${MARK_AT}"}}}\n`,
    `{"version":1,"marks":{"T1-a":{"mark":"looks-right","note":"","at":"${MARK_AT}"}},"__proto__":{"x":1}}\n`,
  ];
  for (const text of cases) {
    const temp = makeTemp("agnti-second-marks-proto-");
    try {
      const { shared } = marksFixture(temp, ["T1-a"], ["T1-a"], text);
      const result = run(MARKS, ["--dir", shared]);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, "");
      assert.equal(result.stderr.includes("\x1b"), false);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }

  const bigTemp = makeTemp("agnti-second-marks-big-");
  try {
    const { shared, changes, inbox } = marksFixture(bigTemp, ["T1-a"], ["T1-a"], marksJson("T1-a"));
    truncateSync(join(changes, "order.txt"), 50 * 1024 * 1024);
    const orderResult = run(MARKS, ["--dir", shared]);
    assert.equal(orderResult.status, 1);
    assert.equal(orderResult.stdout, "");

    writeFileSync(join(changes, "order.txt"), ORDER.replace("T53-01-conforms", "T1-a"));
    truncateSync(join(inbox, "review-marks.json"), 50 * 1024 * 1024);
    const marksResult = run(MARKS, ["--dir", shared]);
    assert.equal(marksResult.status, 1);
    assert.equal(marksResult.stdout, "");
  } finally {
    rmSync(bigTemp, { recursive: true, force: true });
  }
});

test("factory-marks takes a path starting with a dash and bounds a 10,000 character task name", () => {
  const temp = makeTemp("agnti-second-marks-long-");
  try {
    const shared = join(temp, "-shared");
    mkdirSync(join(shared, "changes"), { recursive: true });
    mkdirSync(join(shared, "tasks"), { recursive: true });
    const longTask = `T${"a".repeat(10000)}`;
    writeFileSync(join(shared, "changes", "order.txt"), `20:03 chain + ${longTask} (abc123, full check passed)\n`);
    const result = run(MARKS, ["--dir", "-shared"], { cwd: temp });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.length < 500);
    assert.equal(result.stdout.includes("a".repeat(1000)), false);
    assert.match(result.stdout, /Counts: 0 looks right, 0 not marked, 0 set aside or needs a reader\./);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-conformance refuses missing, unknown and conflicting arguments with exit 2", () => {
  const temp = makeTemp("agnti-second-conformance-args-");
  try {
    const dir = join(temp, "factory");
    mkdirSync(dir);
    const cases = [
      [],
      ["--dir"],
      ["--all"],
      ["--dir", dir, "--unknown"],
      ["--dir", dir, "--all", temp],
      ["--dir", dir, "extra"],
    ];
    for (const args of cases) {
      const result = run(CONFORMANCE, args);
      assert.equal(result.status, 2, args.join(" "));
      assert.equal(result.stdout, "");
      assert.ok(result.stderr.trim().length > 0);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-conformance refuses a linked --dir folder", { skip: "Flagged: factory-conformance --dir follows a linked folder instead of refusing it, while --all refuses a linked folder" }, () => {
  const temp = makeTemp("agnti-second-conformance-link-");
  try {
    const dir = join(temp, "factory");
    fillConforming(dir, temp);
    const link = join(temp, "factory-link");
    symlinkSync(dir, link);
    const result = run(CONFORMANCE, ["--dir", link]);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-conformance never prints a terminal control code from a file name", { skip: "Flagged: factory-conformance prints a file or folder name containing a terminal control code raw to stdout" }, () => {
  const temp = makeTemp("agnti-second-conformance-control-");
  try {
    const dir = join(temp, "factory");
    fillConforming(dir, temp);
    writeFileSync(join(dir, "tasks", "bad\x1b[31m.txt"), "not a task\n");
    const plain = run(CONFORMANCE, ["--dir", dir]);
    assert.equal(plain.stdout.includes("\x1b"), false);

    const factories = join(temp, "factories");
    mkdirSync(factories);
    fillConforming(join(factories, "alpha"), temp);
    writeFileSync(join(factories, "evil\x1b[31m.txt"), "plain file\n");
    const all = run(CONFORMANCE, ["--all", factories]);
    assert.equal(all.stdout.includes("\x1b"), false);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-conformance refuses invalid UTF-8 in the marks file", { skip: "Flagged: factory-conformance accepts a marks file that is not valid UTF-8 because it decodes with replacement characters" }, () => {
  const temp = makeTemp("agnti-second-conformance-utf8-");
  try {
    const dir = join(temp, "factory");
    fillConforming(dir, temp);
    const prefix = Buffer.from('{"version":1,"marks":{"T53-01-conforms":{"mark":"looks-right","note":"', "utf8");
    const suffix = Buffer.from(`","at":"${MARK_AT}"}}}\n`, "utf8");
    writeFileSync(
      join(dir, "tasks", "review-marks.json"),
      Buffer.concat([prefix, Buffer.from([0xff]), suffix]),
    );
    const result = run(CONFORMANCE, ["--dir", dir]);
    assert.equal(result.status, 1);
    const line = result.stdout.split(/\r?\n/).find((item) => item.startsWith("marks file:")) ?? "";
    assert.notEqual(line, "marks file: ok");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-conformance requires the marks note and time in the exact shape the server writes", { skip: "Flagged: factory-conformance accepts a padded note and a time without milliseconds that the server's marks parser refuses" }, () => {
  const cases = [
    marksJson("T53-01-conforms", " padded "),
    marksJson("T53-01-conforms", "", "2026-12-26T21:30:00Z"),
  ];
  for (const text of cases) {
    const temp = makeTemp("agnti-second-conformance-markshape-");
    try {
      const dir = join(temp, "factory");
      fillConforming(dir, temp);
      writeFileSync(join(dir, "tasks", "review-marks.json"), text);
      const result = run(CONFORMANCE, ["--dir", dir]);
      assert.equal(result.status, 1, text);
      const line = result.stdout.split(/\r?\n/).find((item) => item.startsWith("marks file:")) ?? "";
      assert.notEqual(line, "marks file: ok", text);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
});

test("factory-conformance rejects __proto__ keys and does not follow linked files or links inside a factory", () => {
  const cases = [
    `{"version":1,"marks":{"__proto__":{"mark":"looks-right","note":"","at":"${MARK_AT}"}}}\n`,
    `{"version":1,"marks":{},"__proto__":{"polluted":true}}\n`,
    `{"version":1,"marks":{"T53-01-conforms":{"mark":"looks-right","note":"","at":"${MARK_AT}"}},"__proto__":{}}\n`,
  ];
  for (const text of cases) {
    const temp = makeTemp("agnti-second-conformance-proto-");
    try {
      const dir = join(temp, "factory");
      fillConforming(dir, temp);
      writeFileSync(join(dir, "tasks", "review-marks.json"), text);
      const result = run(CONFORMANCE, ["--dir", dir]);
      assert.equal(result.status, 1);
      const line = result.stdout.split(/\r?\n/).find((item) => item.startsWith("marks file:")) ?? "";
      assert.notEqual(line, "marks file: ok");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }

  const linkTemp = makeTemp("agnti-second-conformance-links-");
  try {
    const dir = join(linkTemp, "factory");
    fillConforming(dir, linkTemp);
    const outsideStatus = join(linkTemp, "outside-status.json");
    writeFileSync(outsideStatus, readFileSync(join(dir, "factory-status.json")));
    rmSync(join(dir, "factory-status.json"));
    symlinkSync(outsideStatus, join(dir, "factory-status.json"));
    const statusResult = run(CONFORMANCE, ["--dir", dir]);
    assert.equal(statusResult.status, 1);
    const statusLine = statusResult.stdout.split(/\r?\n/).find((item) => item.startsWith("status file:")) ?? "";
    assert.notEqual(statusLine, "status file: ok");
  } finally {
    rmSync(linkTemp, { recursive: true, force: true });
  }

  const orderTemp = makeTemp("agnti-second-conformance-orderlink-");
  try {
    const dir = join(orderTemp, "factory");
    fillConforming(dir, orderTemp);
    const outsideOrder = join(orderTemp, "outside-order.txt");
    writeFileSync(outsideOrder, ORDER);
    rmSync(join(dir, "changes", "order.txt"));
    symlinkSync(outsideOrder, join(dir, "changes", "order.txt"));
    const orderResult = run(CONFORMANCE, ["--dir", dir]);
    assert.equal(orderResult.status, 1);
    const orderLine = orderResult.stdout.split(/\r?\n/).find((item) => item.startsWith("order file:")) ?? "";
    assert.notEqual(orderLine, "order file: ok");
  } finally {
    rmSync(orderTemp, { recursive: true, force: true });
  }
});

test("factory-conformance refuses a 50 MB marks file without reading it and reports it in JSON", () => {
  const temp = makeTemp("agnti-second-conformance-big-");
  try {
    const dir = join(temp, "factory");
    fillConforming(dir, temp);
    const marksPath = join(dir, "tasks", "review-marks.json");
    writeFileSync(marksPath, "");
    truncateSync(marksPath, 50 * 1024 * 1024);
    const plain = run(CONFORMANCE, ["--dir", dir]);
    assert.equal(plain.status, 1);
    const line = plain.stdout.split(/\r?\n/).find((item) => item.startsWith("marks file:")) ?? "";
    assert.match(line, /512 KB/);
    const jsonRun = run(CONFORMANCE, ["--dir", dir, "--json"]);
    assert.equal(jsonRun.status, 1);
    const report = JSON.parse(jsonRun.stdout);
    const rule = report.rules.find((item) => item.rule === "marks file");
    assert.equal(rule.ok, false);
    assert.match(rule.message, /512 KB/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("factory-conformance checks a 50 MB diff file without hanging", () => {
  const temp = makeTemp("agnti-second-conformance-bigdiff-");
  try {
    const dir = join(temp, "factory");
    fillConforming(dir, temp);
    const diffPath = join(dir, "changes", "T53-01-conforms.diff");
    writeFileSync(diffPath, "diff --git a/tools/example.mjs b/tools/example.mjs\n");
    truncateSync(diffPath, 50 * 1024 * 1024);
    const result = run(CONFORMANCE, ["--dir", dir], { timeout: 30000 });
    assert.ok(result.status === 0 || result.status === 1, result.stderr);
    assert.equal(result.status, 0, result.stdout);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
