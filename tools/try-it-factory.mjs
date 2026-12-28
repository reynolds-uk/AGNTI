// Made-up factory files for the try-it demo: one status file, a folder of three
// waiting changes and an empty inbox. Plain data and one writer, no packages.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseDiff } from "./factory-status.mjs";

const MINUTE_MS = 60 * 1000;

// The settings the try-it server is given for these made-up factories.
export const FACTORY_SETTINGS = [
  "AGNTI_FACTORY_FILE",
  "AGNTI_FACTORY_INBOX",
  "AGNTI_FACTORY_CHANGES",
  "AGNTI_FACTORIES",
];

const TWO_FILES = [
  "diff --git a/demo-notes/porch-step.md b/demo-notes/porch-step.md",
  "index 1111111..2222222 100644",
  "--- a/demo-notes/porch-step.md",
  "+++ b/demo-notes/porch-step.md",
  "@@ -1,4 +1,5 @@",
  " # Porch step",
  " ",
  "-The step is made of two loose slabs.",
  "+The step is made of one stone slab.",
  "+The mortar is left to set for a day.",
  " Bring the dust sheet.",
  "diff --git a/demo-notes/materials.md b/demo-notes/materials.md",
  "index 3333333..4444444 100644",
  "--- a/demo-notes/materials.md",
  "+++ b/demo-notes/materials.md",
  "@@ -1,3 +1,4 @@",
  " # Materials for the made-up porch job",
  " ",
  "-Two bags of sand",
  "+Three bags of sand",
  "+One bag of cement",
  "",
].join("\n");

const NEW_FILE = [
  "diff --git a/demo-notes/quote.md b/demo-notes/quote.md",
  "new file mode 100644",
  "index 0000000..5555555",
  "--- /dev/null",
  "+++ b/demo-notes/quote.md",
  "@@ -0,0 +1,8 @@",
  "+# Made-up quote",
  "+",
  "+Customer: a made-up neighbour",
  "+Job: porch step",
  "+Materials: one stone slab",
  "+Labour: one morning",
  "+Price: made-up",
  "+Note: this is demo data",
  "",
].join("\n");

const RENAMED_FILE = [
  "diff --git a/demo-notes/old-name.md b/demo-notes/new-name.md",
  "similarity index 80%",
  "rename from demo-notes/old-name.md",
  "rename to demo-notes/new-name.md",
  "index 6666666..7777777 100644",
  "--- a/demo-notes/old-name.md",
  "+++ b/demo-notes/new-name.md",
  "@@ -1,5 +1,5 @@",
  " # Hallway job",
  " ",
  "-The old door stays shut.",
  "+The old oak door stays open.",
  " Keep the dust sheet down.",
  " Note the made-up customer.",
  "",
].join("\n");

const CHANGES = [
  { task: "TA-20261224-010-two-files", diff: TWO_FILES },
  { task: "TA-20261224-011-new-file", diff: NEW_FILE },
  { task: "TA-20261224-012-rename-file", diff: RENAMED_FILE },
];

const RUNNING_TASK = "TA-20261224-001-write-quote";
const QUEUE = [
  { id: "TA-20261224-002-check-sand", title: "Check the made-up sand order" },
  { id: "TA-20261224-003-check-tiles", title: "Check the made-up tile list" },
  { id: "TA-20261224-004-check-van", title: "Check the made-up van trip" },
  { id: "TA-20261224-005-check-door", title: "Check the made-up door note" },
];
const PASSED = [
  { id: "TA-20261224-007-porch-step", title: "Tidy the made-up porch step note" },
  { id: "TA-20261224-008-dust-sheet", title: "List the made-up dust sheet note" },
  { id: "TA-20261224-010-two-files", title: "Update two made-up notes" },
  { id: "TA-20261224-011-new-file", title: "Add a made-up quote note" },
  { id: "TA-20261224-012-rename-file", title: "Rename a made-up note" },
];
const FAILED_TASK = "TA-20261224-009-check-failed";

/** Builds the made-up factory status and its three change files for the given clock. */
export function demoFactory(now = new Date()) {
  const base = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const at = (minutesAgo) => new Date(base.getTime() - minutesAgo * MINUTE_MS).toISOString();

  const changes = CHANGES.map((change, index) => {
    const parsed = parseDiff(change.diff);
    return {
      task: change.task,
      at: at(12 + index * 3),
      files: parsed.files,
      added: parsed.added,
      removed: parsed.removed,
      paths: parsed.paths.slice(0, 8),
      closed: parsed.closed,
    };
  });
  const waiting = {
    total: changes.length,
    files: changes.reduce((sum, change) => sum + change.files, 0),
    added: changes.reduce((sum, change) => sum + change.added, 0),
    removed: changes.reduce((sum, change) => sum + change.removed, 0),
    changes,
  };

  const tasks = [
    { id: RUNNING_TASK, title: "Write the made-up porch quote", state: "running" },
    ...QUEUE.map((task) => ({ id: task.id, title: task.title, state: "waiting" })),
    ...PASSED.map((task) => ({ id: task.id, title: task.title, state: "passed" })),
    { id: FAILED_TASK, title: "Check the made-up broken note", state: "failed" },
  ];

  const recent = [
    { task: PASSED[2].id, passed: true, when: at(4) },
    { task: PASSED[3].id, passed: true, when: at(6) },
    { task: FAILED_TASK, passed: false, when: at(9), reason: "The made-up check failed" },
    { task: PASSED[4].id, passed: true, when: at(12) },
    { task: PASSED[1].id, passed: true, when: at(15) },
    { task: PASSED[0].id, passed: true, when: at(18) },
  ];

  const status = {
    updatedAt: base.toISOString(),
    loop: "running",
    today: { passed: 5, failed: 1 },
    tasks,
    running: [{ lane: 1, task: RUNNING_TASK, seconds: 185 }],
    queue: { tasks: QUEUE.map((task) => ({ id: task.id, title: task.title })), rest: 0 },
    recent,
    held: [],
    heatStopsToday: 0,
    usage: { week: 18, month: 7 },
    waiting,
    needsYou: [{ task: FAILED_TASK, reason: "failed-every-try", at: at(9) }],
    passesAllTime: 25,
  };

  return {
    status,
    changes: CHANGES.map((change) => ({ task: change.task, diff: change.diff })),
  };
}

const DESK_TWO_WAITING = [
  "diff --git a/shed-notes/seed-tray.md b/shed-notes/seed-tray.md",
  "index 5555555..6666666 100644",
  "--- a/shed-notes/seed-tray.md",
  "+++ b/shed-notes/seed-tray.md",
  "@@ -1,3 +1,4 @@",
  " # Made-up seed tray",
  "-Two packets of made-up beans",
  "+Three packets of made-up beans",
  "+One packet of made-up peas",
  " Pencil labels",
  "",
].join("\n");

const DESK_TWO_ORDER = [
  "diff --git a/shed-notes/bench-list.md b/shed-notes/bench-list.md",
  "new file mode 100644",
  "index 0000000..7777777",
  "--- /dev/null",
  "+++ b/shed-notes/bench-list.md",
  "@@ -0,0 +1,5 @@",
  "+# Made-up bench list",
  "+",
  "+Sand the made-up bench top",
  "+Oil the made-up door handle",
  "+Sweep the made-up path",
  "",
].join("\n");

const DESK_TWO_CHANGES = [
  { task: "TA-20261224-020-seed-tray", diff: DESK_TWO_WAITING },
  { task: "TA-20261224-021-bench-list", diff: DESK_TWO_ORDER },
];

/** Builds the status and two small change files of the second made-up factory. */
export function demoDeskTwo(now = new Date()) {
  const base = now instanceof Date && Number.isFinite(now.getTime()) ? now : new Date();
  const at = (minutesAgo) => new Date(base.getTime() - minutesAgo * MINUTE_MS).toISOString();

  const changes = DESK_TWO_CHANGES.map((change, index) => {
    const parsed = parseDiff(change.diff);
    return {
      task: change.task,
      at: at(8 + index * 4),
      files: parsed.files,
      added: parsed.added,
      removed: parsed.removed,
      paths: parsed.paths.slice(0, 8),
      closed: parsed.closed,
    };
  });
  const waiting = {
    total: changes.length,
    files: changes.reduce((sum, change) => sum + change.files, 0),
    added: changes.reduce((sum, change) => sum + change.added, 0),
    removed: changes.reduce((sum, change) => sum + change.removed, 0),
    changes,
  };

  const runningTask = "TA-20261224-022-sweep-path";
  const queueTask = { id: "TA-20261224-023-label-jars", title: "Label the made-up jars" };
  const tasks = [
    { id: runningTask, title: "Sweep the made-up path", state: "running" },
    { id: queueTask.id, title: queueTask.title, state: "waiting" },
    { id: DESK_TWO_CHANGES[0].task, title: "Sort the made-up seed packets", state: "passed" },
    { id: DESK_TWO_CHANGES[1].task, title: "Write the made-up bench list", state: "passed" },
  ];

  const status = {
    updatedAt: base.toISOString(),
    loop: "running",
    today: { passed: 2, failed: 0 },
    tasks,
    running: [{ lane: 1, task: runningTask, seconds: 95 }],
    queue: { tasks: [queueTask], rest: 0 },
    recent: [
      { task: DESK_TWO_CHANGES[0].task, passed: true, when: at(5) },
      { task: DESK_TWO_CHANGES[1].task, passed: true, when: at(8) },
    ],
    held: [],
    heatStopsToday: 0,
    usage: { week: 5, month: 2 },
    waiting,
    needsYou: [],
    passesAllTime: 9,
  };

  return {
    status,
    changes: DESK_TWO_CHANGES.map((change) => ({ task: change.task, diff: change.diff })),
  };
}

/**
 * Writes the made-up factories into the demo folder: the first factory's
 * status file, changes folder and empty inbox, and a factories folder holding
 * desk-two with its own status, empty inbox and two waiting changes.
 */
export function writeDemoFactory(dataDir, now = new Date()) {
  const root = join(dataDir, "factory");
  const file = join(root, "status.json");
  const inbox = join(root, "inbox");
  const changes = join(root, "changes");
  mkdirSync(inbox, { recursive: true });
  mkdirSync(changes, { recursive: true });
  const demo = demoFactory(now);
  writeFileSync(file, `${JSON.stringify(demo.status, null, 2)}\n`, "utf8");
  for (const change of demo.changes) {
    writeFileSync(join(changes, `${change.task}.diff`), change.diff, "utf8");
  }

  const factories = join(dataDir, "factories");
  const deskTwoRoot = join(factories, "desk-two");
  const deskTwoInbox = join(deskTwoRoot, "inbox");
  const deskTwoChanges = join(deskTwoRoot, "changes");
  mkdirSync(deskTwoInbox, { recursive: true });
  mkdirSync(deskTwoChanges, { recursive: true });
  const deskTwo = demoDeskTwo(now);
  const deskTwoFile = join(deskTwoRoot, "factory-status.json");
  writeFileSync(deskTwoFile, `${JSON.stringify(deskTwo.status, null, 2)}\n`, "utf8");
  for (const change of deskTwo.changes) {
    writeFileSync(join(deskTwoChanges, `${change.task}.diff`), change.diff, "utf8");
  }

  return {
    file,
    inbox,
    changes,
    status: demo.status,
    factories,
    deskTwo: {
      file: deskTwoFile,
      inbox: deskTwoInbox,
      changes: deskTwoChanges,
      status: deskTwo.status,
    },
    env: {
      AGNTI_FACTORY_FILE: file,
      AGNTI_FACTORY_INBOX: inbox,
      AGNTI_FACTORY_CHANGES: changes,
      AGNTI_FACTORIES: factories,
    },
  };
}
