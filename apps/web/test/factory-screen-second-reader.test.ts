// T94-26: a second reader of what the Factory sheet, sending a task and the waiting
// changes show on screen.
import test from "node:test";
import assert from "node:assert/strict";
import { when } from "../src/dates.ts";
import {
  factoryDisplay,
  factoryEntryLine,
  factoryView,
  inboxTaskId,
  inboxTaskKnown,
  sentHeldTasks,
  sentWaitingTasks,
  taskGroups,
  updatedWords,
  usageWords,
  visibleRows,
} from "../src/factory-model.ts";
import type { FactoryInboxTask, FactoryStatus, FactoryTask } from "../src/factory-model.ts";
import {
  checkFactoryTask,
  nextTaskId,
  parseTaskLines,
  previewTaskFile,
  taskErrorField,
  taskErrorsFromServer,
} from "../src/factory-task-model.ts";
import type { FactoryTaskErrors, FactoryTaskForm } from "../src/factory-task-model.ts";
import {
  changeCounts,
  formatCount,
  parseWaiting,
  waitingMarkBadge,
  waitingMarksCount,
  waitingMarksWords,
  waitingView,
  waitingWords,
} from "../src/factory-waiting-model.ts";
import type { FactoryWaiting, FactoryWaitingMark } from "../src/factory-waiting-model.ts";
import { parseFactoriesReply } from "../src/factories-model.ts";

const UPDATED = "2026-12-18T19:30:00Z";
const NOW = new Date(Date.parse(UPDATED) + 60 * 60 * 1000);
const TASK_NOW = new Date("2026-12-28T09:00:00Z");

function task(id: string, state: FactoryTask["state"] = "waiting", title = `Task ${id}`): FactoryTask {
  return { id, title, state };
}

function status(overrides: Partial<FactoryStatus> = {}): FactoryStatus {
  return {
    updatedAt: UPDATED,
    loop: "running",
    today: { passed: 0, failed: 0 },
    tasks: [],
    ...overrides,
  };
}

function form(overrides: Partial<FactoryTaskForm> = {}): FactoryTaskForm {
  return {
    title: "Queue a task from AGNTI",
    goal: "Write one task file so the factory can pick it up.",
    doneLooksLike: "A task file waits in the inbox.",
    mayTouch: "apps/web/src/factory.tsx",
    newPaths: [],
    doneWhen: "test -f apps/web/src/factory.tsx",
    ...overrides,
  };
}

function change(overrides: Partial<FactoryWaiting["changes"][number]> = {}): FactoryWaiting["changes"][number] {
  return {
    task: "T52-01",
    at: "2026-12-18T20:03:00Z",
    files: 1,
    added: 3,
    removed: 1,
    paths: ["apps/web/src/factory-waiting.tsx"],
    closed: false,
    ...overrides,
  };
}

function waiting(overrides: Partial<FactoryWaiting> = {}): FactoryWaiting {
  return {
    total: 1,
    files: 1,
    added: 3,
    removed: 1,
    changes: [change()],
    ...overrides,
  };
}

function mark(taskId: string, value: FactoryWaitingMark["mark"], note = ""): FactoryWaitingMark {
  return { task: taskId, mark: value, note, markedAt: "2026-12-26T10:00:00.000Z" };
}

// Flagged: updatedWords shows a real date for null, 0, false and true instead of saying the update time is not known.
test("updatedWords says the update time is not known for missing or wrong-type inputs", {
  skip: "Flagged: updatedWords shows a real date for null, 0, false and true instead of saying the update time is not known.",
}, () => {
  for (const value of [null, 0, false, true]) {
    assert.equal(
      updatedWords(value as unknown as string, NOW),
      "Last updated not known",
      String(value),
    );
  }
});

// Flagged: a running lane or recent result with a blank title shows an empty title instead of its task id, unlike the waiting and held lists.
test("every factory list falls back to the task id for a blank title", {
  skip: "Flagged: a running lane or recent result with a blank title shows an empty title instead of its task id, unlike the waiting and held lists.",
}, () => {
  const view = factoryView(status({
    tasks: [task("T-run", "running", ""), task("T-recent", "passed", "   ")],
    running: [{ lane: 1, task: "T-run", seconds: 1 }],
    recent: [{ task: "T-recent", passed: true, when: "2026-12-18T19:00:00Z" }],
  }), NOW);
  assert.equal(view.running?.[0].title, "T-run");
  assert.equal(view.recent?.[0].title, "T-recent");
});

// Flagged: inboxTaskId accepts names that are not task files, such as a missing slug, an impossible date or an uppercase slug.
test("inboxTaskId refuses names that are not task files", {
  skip: "Flagged: inboxTaskId accepts names that are not task files, such as a missing slug, an impossible date or an uppercase slug.",
}, () => {
  assert.equal(inboxTaskId("TA-20261225-001-.md"), null);
  assert.equal(inboxTaskId("TA-20261340-001-impossible.md"), null);
  assert.equal(inboxTaskId("TA-20261225-001-Upper.md"), null);
});

test("inboxTaskKnown checks every list in the status and separates waiting from held", () => {
  const current = status({
    tasks: [task("TA-20261225-001")],
    queue: { tasks: [{ id: "TA-20261225-002", title: "Queue" }], rest: 1 },
    running: [{ lane: 1, task: "TA-20261225-003", seconds: 10 }],
    recent: [{ task: "TA-20261225-004", passed: true, when: "2026-12-18T19:00:00Z" }],
    held: [{ id: "TA-20261225-005", title: "Held" }],
  });
  const inbox: FactoryInboxTask[] = [
    { name: "TA-20261225-001-a.md", title: "One", writtenAt: UPDATED, held: false },
    { name: "TA-20261225-002-b.md", title: "Two", writtenAt: UPDATED, held: false },
    { name: "TA-20261225-003-c.md", title: "Three", writtenAt: UPDATED, held: false },
    { name: "TA-20261225-004-d.md", title: "Four", writtenAt: UPDATED, held: false },
    { name: "TA-20261225-005-e.md", title: "Five", writtenAt: UPDATED, held: true },
    { name: "TA-20261225-006-f.md", title: "Six", writtenAt: UPDATED, held: false },
    { name: "TA-20261225-007-g.md", title: "Seven", writtenAt: UPDATED, held: true },
    { name: "not-a-task.md", title: "Not a task", writtenAt: UPDATED, held: false },
  ];

  for (const item of inbox.slice(0, 5)) {
    assert.equal(inboxTaskKnown(current, item), true, item.name);
  }
  for (const item of inbox.slice(5)) {
    assert.equal(inboxTaskKnown(current, item), false, item.name);
  }
  assert.deepEqual(sentWaitingTasks(current, inbox).map((item) => item.name), [
    "TA-20261225-006-f.md",
    "not-a-task.md",
  ]);
  assert.deepEqual(sentHeldTasks(current, inbox).map((item) => item.name), [
    "TA-20261225-007-g.md",
  ]);
});

test("the factory view handles 1,500 tasks quickly and still limits visible rows", () => {
  const tasks = Array.from({ length: 1500 }, (_, index) =>
    task(`T-${index}`, index % 2 === 0 ? "waiting" : "passed", `Task ${index}`));
  const view = factoryView(status({ tasks }), NOW);
  const groups = taskGroups(tasks);

  assert.deepEqual(groups.map((group) => group.state), ["waiting", "passed"]);
  assert.equal(groups.reduce((count, group) => count + group.tasks.length, 0), 1500);
  assert.equal(view.groups.reduce((count, group) => count + group.tasks.length, 0), 1500);
  assert.equal(visibleRows(view.groups[0].tasks, false).length, 8);
  assert.equal(visibleRows(view.groups[0].tasks, true).length, 750);
});

test("a recent result keeps unreadable time words trimmed, names its reason once and falls back to its task id", () => {
  const view = factoryView(status({
    tasks: [task("T1", "failed", "First task")],
    recent: [
      { task: "T1", passed: false, when: "  not a date  ", reason: "   " },
      { task: "T2", passed: true, when: "2026-12-18T19:00:00Z", reason: "ignored" },
    ],
  }), NOW);

  assert.deepEqual(view.recent?.map((row) => row.task), ["T2", "T1"]);
  assert.equal(view.recent?.[0].title, "T2");
  assert.equal(view.recent?.[0].reason, undefined);
  assert.equal(view.recent?.[0].when, when(new Date("2026-12-18T19:00:00Z")));
  assert.equal(view.recent?.[1].title, "First task");
  assert.equal(view.recent?.[1].reason, "No reason given");
  assert.equal(view.recent?.[1].when, "not a date");
});

test("waiting and held rows use the id for a blank title and missing names fall back to the id", () => {
  const view = factoryView(status({
    tasks: [],
    running: [{ lane: 2, task: "TA-lane", seconds: 0 }],
    queue: { tasks: [{ id: "TA-wait", title: "   " }], rest: 0 },
    held: [{ id: "TA-held", title: "" }],
    recent: [{ task: "TA-recent", passed: true, when: "2026-12-18T19:00:00Z" }],
  }), NOW);

  assert.equal(view.running?.[0].title, "TA-lane");
  assert.equal(view.running?.[0].duration, "0s");
  assert.equal(view.waiting?.tasks[0].title, "TA-wait");
  assert.equal(view.held?.[0].title, "TA-held");
  assert.equal(view.recent?.[0].title, "TA-recent");
});

test("usage words are quiet when absent and show zero values on both sides", () => {
  assert.equal(usageWords(undefined, undefined), "");
  assert.equal(
    usageWords({ week: 0, month: 0 }, 0),
    "Usage this week 0%, this month 0% · Heat stops today: 0",
  );
  assert.equal(
    usageWords(undefined, 0),
    "Usage: Not available yet · Heat stops today: 0",
  );
  assert.equal(
    usageWords({ week: 100, month: 1 }, undefined),
    "Usage this week 100%, this month 1% · Heat stops: Not available yet",
  );
});

test("a status with no factory, a status from the future and a stale status each show their plain state", () => {
  assert.deepEqual(factoryDisplay({ on: false }, NOW), { kind: "off" });
  assert.equal(factoryEntryLine({ on: false }), null);

  const future = factoryView(status({
    updatedAt: "2026-12-18T21:30:00Z",
    tasks: [task("T1", "running", "Work")],
  }), NOW);
  assert.deepEqual(future.fresh, { words: "Updated time unknown", warning: true });
  assert.match(future.headline, /Updated time unknown$/);

  const stale = factoryView(status({ updatedAt: "2026-12-18T17:30:00Z" }), NOW);
  assert.deepEqual(stale.fresh, {
    words: "Updated 3 hours ago. This may be out of date.",
    warning: true,
  });
  assert.equal(stale.old, false);
});

test("every closed place is refused in a path, whatever its dots, slashes or the sample pack", () => {
  const closed = [
    "./apps/helper/run.ts",
    "apps//gateway/run.mjs",
    "apps/server/src/jobs/run.ts",
    "apps/server/src/auth/session.ts",
    "apps/server/src/http/sessions.ts",
    "apps/web/src/ui.tsx",
    "apps/web/src/theme/overlays.tsx",
    "packages/isolation/run.ts",
    "packages/engines/adapter.ts",
    "tools/checks/run.mjs",
    "package.json",
    "packs",
    "packs/other/readme.md",
    "packs/sample-other/readme.md",
    "apps/web/src/theme/tokens.css",
  ];
  for (const path of closed) {
    const result = checkFactoryTask(form({ mayTouch: path }));
    assert.equal(result.ok, false, path);
    if (result.ok) throw new Error(`expected ${path} to be refused`);
    assert.equal(result.errors.mayTouch, "A path may not touch a closed place.", path);
    assert.deepEqual(Object.keys(result).sort(), ["errors", "ok"]);
  }

  assert.equal(checkFactoryTask(form({ mayTouch: "packs/sample" })).ok, true);
  assert.equal(checkFactoryTask(form({ mayTouch: "packs/sample/readme.md" })).ok, true);

  const absolute = checkFactoryTask(form({ mayTouch: "C:/Windows/system.ini" }));
  assert.equal(absolute.ok, false);
  if (absolute.ok) throw new Error("expected the drive path to be refused");
  assert.equal(absolute.errors.mayTouch, "A path must be relative, not absolute.");
});

test("control characters and a null character in any task field are refused, not kept", () => {
  const cases: Array<[Partial<FactoryTaskForm>, keyof FactoryTaskErrors, string]> = [
    [{ title: "Bad\u0000title" }, "title", "Title must be one line of plain text."],
    [{ goal: "Line\u0007break" }, "goal", "Goal must be one line of plain text."],
    [{ doneLooksLike: "Fine\nBad\u0000line" }, "doneLooksLike", "Done looks like must be one line of plain text."],
    [{ mayTouch: "apps/web/src/bad\u0000.ts" }, "mayTouch", "A path may use only letters, digits, dots, dashes, underscores, slashes and stars."],
    [{ mayTouch: "apps/web/src/ok\u202e.ts" }, "mayTouch", "A path may use only letters, digits, dots, dashes, underscores, slashes and stars."],
    [{ doneWhen: "test -f apps/web/src/a.ts\u0000" }, "doneWhen", "A Done-when line must be one plain shell line."],
    [{ title: "   " }, "title", "Title must not be empty."],
  ];
  for (const [overrides, field, message] of cases) {
    const result = checkFactoryTask(form(overrides));
    assert.equal(result.ok, false, JSON.stringify(overrides));
    if (result.ok) throw new Error("expected the form to be refused");
    assert.equal(result.errors[field], message, JSON.stringify(overrides));
  }
});

test("task parsing and limits stay quick with 1,500 lines and refuse text over 6,000 characters", () => {
  const lines = Array.from({ length: 1500 }, (_, index) => `Line ${index}`).join("\n");
  assert.equal(parseTaskLines(lines).length, 1500);

  const tooManyLooks = checkFactoryTask(form({ doneLooksLike: lines }));
  assert.equal(tooManyLooks.ok, false);
  if (tooManyLooks.ok) throw new Error("expected too many done looks like lines to be refused");
  assert.equal(tooManyLooks.errors.doneLooksLike, "Done looks like must have at most 1000 lines.");

  const tooManyPaths = checkFactoryTask(form({ mayTouch: lines }));
  assert.equal(tooManyPaths.ok, false);
  if (tooManyPaths.ok) throw new Error("expected too many paths to be refused");
  assert.equal(tooManyPaths.errors.mayTouch, "A task may touch at most 30 paths.");

  const tooManyChecks = checkFactoryTask(form({
    doneWhen: Array.from({ length: 1500 }, () => "test -f apps/web/src/factory.tsx").join("\n"),
  }));
  assert.equal(tooManyChecks.ok, false);
  if (tooManyChecks.ok) throw new Error("expected too many done when lines to be refused");
  assert.equal(tooManyChecks.errors.doneWhen, "A task may have at most 8 Done-when lines.");

  const long = checkFactoryTask(form({ title: "a".repeat(10000) }));
  assert.equal(long.ok, false);
  if (long.ok) throw new Error("expected the long title to be refused");
  assert.equal(long.errors.form, "A task may have at most 6,000 characters in all.");
});

// Flagged: nextTaskId repeats the 999 id once the inbox already holds 999 tasks for the day instead of refusing a new one.
test("nextTaskId does not repeat the last task number of the day", {
  skip: "Flagged: nextTaskId repeats the 999 id once the inbox already holds 999 tasks for the day instead of refusing a new one.",
}, () => {
  const names = ["TA-20261228-999-last.md"];
  assert.notEqual(nextTaskId(names, TASK_NOW), "TA-20261228-999");
});

test("nextTaskId reaches 999 from 998 and ignores other days and malformed names", () => {
  const names = [
    "TA-20261228-998-eighth.md",
    "HOLD-TA-20261228-500-held.md",
    "TA-20261227-999-other-day.md",
    "TA-20261228-12-short.md",
    "TA-20261228-1234-long.md",
    "not-a-task.md",
  ];
  assert.equal(nextTaskId(names, TASK_NOW), "TA-20261228-999");
  assert.equal(nextTaskId([], TASK_NOW), "TA-20261228-001");
});

test("checkFactoryTask and previewTaskFile survive missing fields and wrong types without throwing", () => {
  const missing = checkFactoryTask(null as unknown as FactoryTaskForm);
  assert.equal(missing.ok, false);
  if (missing.ok) throw new Error("expected the missing form to be refused");
  assert.equal(missing.errors.title, "Title must not be empty.");
  assert.equal(missing.errors.goal, "Goal must not be empty.");
  assert.equal(missing.errors.doneLooksLike, "Done looks like must have at least 1 line.");
  assert.equal(missing.errors.mayTouch, "A task must touch at least 1 path.");
  assert.equal(missing.errors.doneWhen, "Done when must have at least 1 line.");

  const wrong = checkFactoryTask({
    title: 7,
    goal: null,
    doneLooksLike: [],
    mayTouch: 3,
    newPaths: [1, "apps/web/src/factory.tsx"],
    doneWhen: {},
  } as unknown as FactoryTaskForm);
  assert.equal(wrong.ok, false);
  if (wrong.ok) throw new Error("expected the wrong-type form to be refused");
  assert.equal(wrong.errors.title, "Title must not be empty.");
  assert.equal(wrong.errors.goal, "Goal must not be empty.");

  const preview = previewTaskFile(null as unknown as FactoryTaskForm, TASK_NOW);
  assert.match(preview, /^# TA-20261228-001: \n/);
  assert.match(preview, /\*\*May touch:\*\*/);
  assert.match(preview, /\*\*Done when:\*\*/);
});

test("task error mapping handles non-text, whitespace and closed-place messages", () => {
  assert.equal(taskErrorField(null as unknown as string), "form");
  assert.equal(taskErrorField("  A path may not touch a closed place.  "), "mayTouch");
  assert.equal(taskErrorField("A task may have at most 8 Done-when lines."), "doneWhen");
  assert.deepEqual(taskErrorsFromServer(null as unknown as string), {
    form: "The task could not be sent.",
  });
  assert.deepEqual(taskErrorsFromServer("   "), {
    form: "The task could not be sent.",
  });
  assert.deepEqual(taskErrorsFromServer(" A path may not touch a closed place. "), {
    mayTouch: "A path may not touch a closed place.",
  });
});

test("waiting paths reject leading spaces, controls, drive letters and 300 characters but keep inner spaces", () => {
  const base = change();
  const bad = [
    " b/",
    "a".repeat(300),
    "apps/a\tb.ts",
    "C:/x.ts",
    "a/../b",
    "//server/share",
    " a.ts",
    "a.ts ",
  ];
  for (const path of bad) {
    assert.equal(
      parseWaiting(waiting({ changes: [{ ...base, paths: [path] }] })),
      null,
      JSON.stringify(path),
    );
  }

  const keptPath = "apps/my folder/a b.ts";
  const parsed = parseWaiting(waiting({ changes: [{ ...base, paths: [keptPath] }] }));
  assert.ok(parsed);
  assert.deepEqual(parsed.changes[0].paths, [keptPath]);

  const eight = Array.from({ length: 8 }, (_, index) => `apps/web/src/f${index}.ts`);
  const fullPaths = parseWaiting(waiting({ changes: [{ ...base, paths: eight }] }));
  assert.ok(fullPaths);
  assert.equal(fullPaths.changes[0].paths.length, 8);
});

test("parseWaiting refuses 1,500 changes and a full view of 400 rows stays quick and newest first", () => {
  const many = Array.from({ length: 1500 }, (_, index) =>
    change({ task: `T-${index}`, at: `2026-12-18T20:${String(index % 60).padStart(2, "0")}:00Z` }));
  assert.equal(parseWaiting(waiting({ total: 1500, files: 1500, changes: many })), null);

  const start = Date.parse("2026-12-18T20:00:00Z");
  const max = Array.from({ length: 400 }, (_, index) =>
    change({ task: `T-${String(index).padStart(3, "0")}`, at: new Date(start + index * 1000).toISOString() }));
  const view = waitingView(waiting({ total: 400, files: 400, changes: max }));
  assert.ok(view);
  assert.equal(view.rows.length, 400);
  assert.equal(view.rows[0].task, "T-399");
  assert.equal(view.rows[399].task, "T-000");
});

test("count words handle zero, negative and million counts with separators", () => {
  assert.equal(formatCount(0), "0");
  assert.equal(formatCount(999), "999");
  assert.equal(formatCount(1000), "1,000");
  assert.equal(formatCount(-1234), "-1,234");
  assert.equal(formatCount(1.9), "1");
  assert.equal(formatCount(Number.NaN), "0");
  assert.equal(formatCount(Number.POSITIVE_INFINITY), "0");
  assert.equal(waitingWords(0, 0), "0 changes touching 0 files are waiting to be applied.");
  assert.equal(waitingWords(1, 1), "1 change touching 1 file is waiting to be applied.");
  assert.equal(
    waitingWords(1000000, 1204),
    "1,000,000 changes touching 1,204 files are waiting to be applied.",
  );
  assert.equal(waitingWords(-4, -2), "0 changes touching 0 files are waiting to be applied.");
  assert.equal(changeCounts(0, 0, 0), "0 files, 0 lines added, 0 removed");
  assert.equal(changeCounts(1000, 1, 2), "1,000 files, 1 line added, 2 removed");
  assert.equal(waitingMarksWords(-3, 5, 5), "0 changes waiting: 0 look right, 0 set aside, 0 not read");
  assert.equal(waitingMarksWords(3, 10, 10), "3 changes waiting: 3 look right, 0 set aside, 0 not read");
  assert.equal(
    waitingMarksWords(1000, 1, 2),
    "1,000 changes waiting: 1 looks right, 2 set aside, 997 not read",
  );
});

// Flagged: changeCounts shows a negative removed count as -5 removed instead of clamping it to zero like files and added.
test("changeCounts clamps a negative removed count to zero", {
  skip: "Flagged: changeCounts shows a negative removed count as -5 removed instead of clamping it to zero like files and added.",
}, () => {
  assert.equal(changeCounts(1, 2, -5), "1 file, 2 lines added, 0 removed");
});

// Flagged: waitingWords says are for a fractional total that floors to one change instead of using the clamped count for its verb.
test("waitingWords uses the singular verb for a fractional total that floors to one change", {
  skip: "Flagged: waitingWords says are for a fractional total that floors to one change instead of using the clamped count for its verb.",
}, () => {
  assert.equal(waitingWords(1.5, 1), "1 change touching 1 file is waiting to be applied.");
});

test("every mark keeps its label with and without a note, and a note alone says Note", () => {
  assert.equal(waitingMarkBadge("looks-right", ""), "Looks right");
  assert.equal(waitingMarkBadge("looks-right", "A note."), "Looks right");
  assert.equal(waitingMarkBadge("set-aside", ""), "Set aside");
  assert.equal(waitingMarkBadge("set-aside", "A note."), "Set aside");
  assert.equal(waitingMarkBadge("needs-a-reader", ""), "Needs a reader");
  assert.equal(waitingMarkBadge("needs-a-reader", "A note."), "Needs a reader");
  assert.equal(waitingMarkBadge(null, ""), null);
  assert.equal(waitingMarkBadge(null, "   "), null);
  assert.equal(waitingMarkBadge(null, "Only a note."), "Note");
});

test("an empty marks list switches the waiting line to marks while null keeps plain totals", () => {
  const value = waiting({
    total: 2,
    files: 2,
    changes: [change({ task: "T1" }), change({ task: "T2" })],
  });
  const plain = waitingView(value);
  assert.ok(plain);
  assert.equal(plain.words, "2 changes touching 2 files are waiting to be applied.");
  assert.equal(plain.rows.every((row) => row.badge === null), true);

  const marked = waitingView(value, []);
  assert.ok(marked);
  assert.equal(marked.words, "2 changes waiting: 0 look right, 0 set aside, 2 not read");
  assert.equal(marked.rows.every((row) => row.badge === null && row.mark === null), true);
});

test("waitingMarksCount clamps marks to the total and ignores marks for changes no longer waiting", () => {
  const changes = [change({ task: "T1" }), change({ task: "T2" })];
  assert.deepEqual(
    waitingMarksCount(2, changes, [
      mark("T1", "looks-right"),
      mark("T2", "set-aside"),
      mark("T9", "looks-right"),
    ]),
    { looksRight: 1, setAside: 1, notRead: 0 },
  );
  assert.deepEqual(
    waitingMarksCount(1, changes, [mark("T1", "looks-right"), mark("T2", "looks-right")]),
    { looksRight: 1, setAside: 0, notRead: 0 },
  );
  assert.deepEqual(
    waitingMarksCount(-2, changes, [mark("T1", "looks-right")]),
    { looksRight: 0, setAside: 0, notRead: 0 },
  );
  assert.deepEqual(
    waitingMarksCount(5, changes, null),
    { looksRight: 0, setAside: 0, notRead: 0 },
  );
});

test("waiting rows sort dates, clock times and unreadable times newest first with unreadable text trimmed", () => {
  const value = waiting({
    total: 4,
    files: 4,
    changes: [
      change({ task: "bad", at: "  not a date  " }),
      change({ task: "clock", at: "20:03" }),
      change({ task: "date", at: "2026-12-18T20:10:00Z" }),
      change({ task: "bad2", at: "another bad" }),
    ],
  });
  const view = waitingView(value);
  assert.ok(view);
  assert.deepEqual(view.rows.map((row) => row.task), ["date", "clock", "bad2", "bad"]);
  assert.equal(view.rows[0].when, when(new Date("2026-12-18T20:10:00Z")));
  assert.equal(view.rows[1].when, "20:03");
  assert.equal(view.rows[2].when, "another bad");
  assert.equal(view.rows[3].when, "not a date");
});

// Flagged: parseFactoriesReply accepts two factories with the same name, so the picker shows two rows that share one key and one name.
test("parseFactoriesReply refuses two factories with one name", {
  skip: "Flagged: parseFactoriesReply accepts two factories with the same name, so the picker shows two rows that share one key and one name.",
}, () => {
  const duplicate = parseFactoriesReply({
    factories: [
      { name: "alpha", on: false },
      { name: "alpha", on: false },
    ],
    more: 0,
    problem: null,
  });
  assert.equal(duplicate, null);
});
