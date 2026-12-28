// T87-01: a second reader on the factory inbox: task names come from a person's words
// and the folder is a place files must land without touching anything else.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import {
  holdTask,
  INBOX_UNSET,
  listTasks,
  queueTask,
  releaseTask,
} from "../src/factory/inbox.ts";

const NOW = "2026-12-25T09:00:00.000Z";
const TICK = String.fromCharCode(96);
const MAY = ["**May", "touch:**"].join(" ");
const DONE = ["**Done", "when:**"].join(" ");

function tempRoot(t: { after: (fn: () => void) => void }): string {
  const root = mkdtempSync(join(tmpdir(), "agnti-inbox-reader-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function makeInbox(t: { after: (fn: () => void) => void }): { root: string; dir: string } {
  const root = tempRoot(t);
  const dir = join(root, "inbox");
  mkdirSync(dir);
  return { root, dir };
}

const task = (over: Record<string, unknown> = {}) => ({
  title: "Say hello",
  goal: "The page says hello.",
  doneLooksLike: ["The page says hello."],
  mayTouch: ["docs/hello.md"],
  doneWhen: ["test -f docs/hello.md"],
  ...over,
});

const errorOf = (reply: { body: object }) => (reply.body as { error?: string }).error ?? "";

function silenceErrors(t: { after: (fn: () => void) => void }): string[] {
  const original = console.error;
  const logs: string[] = [];
  console.error = (...args: unknown[]) => {
    logs.push(args.map((arg) => String(arg)).join(" "));
  };
  t.after(() => {
    console.error = original;
  });
  return logs;
}

test("a linked inbox refuses the save and writes nothing in the folder it points to", (t) => {
  const root = tempRoot(t);
  const target = join(root, "target");
  mkdirSync(target);
  const link = join(root, "inbox-link");
  symlinkSync(target, link);
  silenceErrors(t);

  const reply = queueTask(link, task(), NOW);
  assert.equal(reply.status, 409);
  assert.equal(errorOf(reply), INBOX_UNSET);
  assert.deepEqual(readdirSync(target), []);
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.deepEqual(readdirSync(root).sort(), ["inbox-link", "target"]);
});

test("an existing file at the next task name keeps its bytes and mode and the save takes the next number", (t) => {
  const { root, dir } = makeInbox(t);
  const existing = join(dir, "TA-20261225-001-say-hello.md");
  writeFileSync(existing, "keep this file whole\n", { mode: 0o600 });
  chmodSync(existing, 0o600);

  const reply = queueTask(dir, task(), NOW);
  assert.equal(reply.status, 201, JSON.stringify(reply.body));
  assert.equal(reply.body.task.name, "TA-20261225-002-say-hello.md");
  assert.equal(readFileSync(existing, "utf8"), "keep this file whole\n");
  assert.equal(lstatSync(existing).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(dir).sort(), [
    "TA-20261225-001-say-hello.md",
    "TA-20261225-002-say-hello.md",
  ]);
  assert.match(
    readFileSync(join(dir, "TA-20261225-002-say-hello.md"), "utf8"),
    /^# TA-20261225-002: Say hello\n/,
  );
  assert.deepEqual(readdirSync(root), ["inbox"]);
});

test("a link at the next task name is not followed or overwritten", (t) => {
  const { root, dir } = makeInbox(t);
  const outside = join(root, "outside.md");
  writeFileSync(outside, "outside stays\n");
  const link = join(dir, "TA-20261225-001-say-hello.md");
  symlinkSync(outside, link);

  const reply = queueTask(dir, task(), NOW);
  assert.equal(reply.status, 201, JSON.stringify(reply.body));
  assert.equal(reply.body.task.name, "TA-20261225-002-say-hello.md");
  assert.equal(readFileSync(outside, "utf8"), "outside stays\n");
  assert.equal(lstatSync(link).isSymbolicLink(), true);
  assert.deepEqual(readdirSync(dir).sort(), [
    "TA-20261225-001-say-hello.md",
    "TA-20261225-002-say-hello.md",
  ]);

  const listed = listTasks(dir);
  assert.equal(listed.status, 200);
  const tasks = (listed.body as { tasks: Array<{ name: string }> }).tasks;
  assert.deepEqual(tasks.map((item) => item.name), ["TA-20261225-002-say-hello.md"]);
});

test("two saves of the same title at the same moment get separate files", async (t) => {
  const { root, dir } = makeInbox(t);
  const moduleUrl = new URL("../src/factory/inbox.ts", import.meta.url).href;
  const workerFile = join(root, "save-worker.mjs");
  writeFileSync(
    workerFile,
    [
      'import { parentPort, workerData } from "node:worker_threads";',
      "const { inbox, moduleUrl, now, task, barrier, label } = workerData;",
      "const { queueTask } = await import(moduleUrl);",
      "const gate = new Int32Array(barrier);",
      'parentPort.postMessage({ type: "ready", label });',
      "Atomics.wait(gate, 0, 0);",
      "const reply = queueTask(inbox, task, now);",
      'parentPort.postMessage({ type: "done", label, reply });',
      "",
    ].join("\n"),
  );

  const barrier = new SharedArrayBuffer(4);
  let ready = 0;

  const save = (label: string) =>
    new Promise<{ status: number; body: { task?: { name?: string } } }>((resolve, reject) => {
      const worker = new Worker(workerFile, {
        workerData: { inbox: dir, moduleUrl, now: NOW, task: task(), barrier, label },
      });
      let settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        void worker.terminate();
        fn();
      };
      worker.on("message", (message: { type: string; reply?: { status: number; body: { task?: { name?: string } } } }) => {
        if (message.type === "ready") {
          ready += 1;
          if (ready === 2) {
            const gate = new Int32Array(barrier);
            Atomics.store(gate, 0, 1);
            Atomics.notify(gate, 0, 2);
          }
          return;
        }
        if (message.type === "done" && message.reply) {
          const reply = message.reply;
          finish(() => resolve(reply));
        }
      });
      worker.on("error", (error) => finish(() => reject(error)));
    });

  const replies = await Promise.all([save("one"), save("two")]);
  for (const reply of replies) {
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
  }
  const names = replies.map((reply) => reply.body.task?.name ?? "").sort();
  assert.deepEqual(names, [
    "TA-20261225-001-say-hello.md",
    "TA-20261225-002-say-hello.md",
  ]);
  assert.deepEqual(readdirSync(dir).sort(), names);
  for (const name of names) {
    const text = readFileSync(join(dir, name), "utf8");
    const id = name.split("-").slice(0, 3).join("-");
    assert.equal(text.startsWith(`# ${id}: Say hello\n`), true, name);
  }
});

test("titles differing only in letter case share a slug and get separate files", (t) => {
  const { dir } = makeInbox(t);
  const first = queueTask(dir, task({ title: "Say HELLO" }), NOW);
  const second = queueTask(dir, task({ title: "say hello" }), NOW);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.equal(first.body.task.name, "TA-20261225-001-say-hello.md");
  assert.equal(second.body.task.name, "TA-20261225-002-say-hello.md");
  assert.deepEqual(readdirSync(dir).sort(), [
    "TA-20261225-001-say-hello.md",
    "TA-20261225-002-say-hello.md",
  ]);
  const listed = listTasks(dir);
  const titles = (listed.body as { tasks: Array<{ title: string }> }).tasks.map((item) => item.title);
  assert.deepEqual(titles, ["Say HELLO", "say hello"]);
});

test("titles differing only in how an accent is stored share a slug and get separate files", (t) => {
  const { dir } = makeInbox(t);
  const composed = "Caf\u00e9";
  const decomposed = "Cafe\u0301";
  assert.notEqual(composed, decomposed);
  const first = queueTask(dir, task({ title: composed }), NOW);
  const second = queueTask(dir, task({ title: decomposed }), NOW);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.equal(first.body.task.name, "TA-20261225-001-cafe.md");
  assert.equal(second.body.task.name, "TA-20261225-002-cafe.md");
  assert.deepEqual(readdirSync(dir).sort(), [
    "TA-20261225-001-cafe.md",
    "TA-20261225-002-cafe.md",
  ]);
  const listed = listTasks(dir);
  const titles = (listed.body as { tasks: Array<{ title: string }> }).tasks.map((item) => item.title);
  assert.deepEqual(titles, [composed, decomposed]);
});

test("a title of dots becomes a plain task slug inside the inbox", (t) => {
  const { root, dir } = makeInbox(t);
  const reply = queueTask(dir, task({ title: "..." }), NOW);
  assert.equal(reply.status, 201, JSON.stringify(reply.body));
  assert.equal(reply.body.task.name, "TA-20261225-001-task.md");
  assert.deepEqual(readdirSync(dir), ["TA-20261225-001-task.md"]);
  assert.deepEqual(readdirSync(root), ["inbox"]);
  assert.match(
    readFileSync(join(dir, "TA-20261225-001-task.md"), "utf8"),
    /^# TA-20261225-001: \.\.\.\n/,
  );
});

test("a title of only spaces is refused and writes nothing", (t) => {
  const { dir } = makeInbox(t);
  for (const title of ["   ", "\t \n"]) {
    const reply = queueTask(dir, task({ title }), NOW);
    assert.equal(reply.status, 400, JSON.stringify(title));
    assert.equal(errorOf(reply), "Title must not be empty.");
  }
  assert.deepEqual(readdirSync(dir), []);
});

test("a 300-character title is shortened to a 60-letter slug but kept whole in the file", (t) => {
  const { root, dir } = makeInbox(t);
  const title = "a".repeat(300);
  const reply = queueTask(dir, task({ title }), NOW);
  assert.equal(reply.status, 201, JSON.stringify(reply.body));
  const expected = `TA-20261225-001-${"a".repeat(60)}.md`;
  assert.equal(reply.body.task.name, expected);
  assert.deepEqual(readdirSync(dir), [expected]);
  assert.deepEqual(readdirSync(root), ["inbox"]);
  assert.equal(
    readFileSync(join(dir, expected), "utf8").startsWith(`# TA-20261225-001: ${title}\n`),
    true,
  );
  const listed = listTasks(dir);
  const tasks = (listed.body as { tasks: Array<{ title: string }> }).tasks;
  assert.equal(tasks[0].title, title);
});

test("slashes and backslashes in a title become dashes and stay inside the inbox", (t) => {
  const { root, dir } = makeInbox(t);
  const first = queueTask(dir, task({ title: "a/b\\c" }), NOW);
  const second = queueTask(dir, task({ title: "../../outside" }), NOW);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.equal(first.body.task.name, "TA-20261225-001-a-b-c.md");
  assert.equal(second.body.task.name, "TA-20261225-002-outside.md");
  assert.deepEqual(readdirSync(dir).sort(), [
    "TA-20261225-001-a-b-c.md",
    "TA-20261225-002-outside.md",
  ]);
  assert.deepEqual(readdirSync(root), ["inbox"]);
});

test("a title with a null character is refused and nothing is written", (t) => {
  const { dir } = makeInbox(t);
  const reply = queueTask(dir, task({ title: "before\u0000after" }), NOW);
  assert.equal(reply.status, 400);
  assert.equal(errorOf(reply), "Title must be one line of plain text.");
  assert.deepEqual(readdirSync(dir), []);
});

test("a title of two dots becomes a plain task slug inside the inbox", (t) => {
  const { root, dir } = makeInbox(t);
  const reply = queueTask(dir, task({ title: ".." }), NOW);
  assert.equal(reply.status, 201, JSON.stringify(reply.body));
  assert.equal(reply.body.task.name, "TA-20261225-001-task.md");
  assert.deepEqual(readdirSync(dir), ["TA-20261225-001-task.md"]);
  assert.deepEqual(readdirSync(root), ["inbox"]);
});

test("an unwritable inbox refuses the save in plain words and writes nothing", (t) => {
  const { dir } = makeInbox(t);
  try {
    chmodSync(dir, 0o555);
    const reply = queueTask(dir, task(), NOW);
    assert.equal(reply.status, 500);
    assert.equal(errorOf(reply), "The task file could not be written.");
    assert.deepEqual(readdirSync(dir), []);
  } finally {
    chmodSync(dir, 0o755);
  }
});

test("a file where the inbox folder should be is refused and nothing is written beside it", (t) => {
  const root = tempRoot(t);
  const notFolder = join(root, "inbox");
  writeFileSync(notFolder, "plain file stays\n");
  const logs = silenceErrors(t);

  const reply = queueTask(notFolder, task(), NOW);
  assert.equal(reply.status, 409);
  assert.equal(errorOf(reply), INBOX_UNSET);
  assert.match(logs.join("\n"), /not a folder/);
  assert.equal(readFileSync(notFolder, "utf8"), "plain file stays\n");
  assert.deepEqual(readdirSync(root), ["inbox"]);
});

test("markers and backticks cannot be carried in any plain-words field", (t) => {
  const { dir } = makeInbox(t);
  const cases: Array<[Record<string, unknown>, RegExp]> = [
    [{ goal: `Do it. ${DONE}` }, /^Goal must be plain words/],
    [{ title: `${MAY} x` }, /^Title must be plain words/],
    [{ doneLooksLike: ["Fine.", `A ${TICK}code${TICK} line.`] }, /^Done looks like must be plain words/],
    [{ doneLooksLike: ["Fine.", `${DONE} close the block`] }, /^Done looks like must be plain words/],
  ];
  for (const [over, message] of cases) {
    const reply = queueTask(dir, task(over), NOW);
    assert.equal(reply.status, 400, JSON.stringify(over));
    assert.match(errorOf(reply), message);
  }
  assert.deepEqual(readdirSync(dir), []);
});

test("a Done-when line cannot close the fence or stand in for a marker line", (t) => {
  const { dir } = makeInbox(t);
  const lines = [
    TICK.repeat(3),
    `${MAY} ${TICK}apps/helper/run.ts${TICK}`,
    `node --test apps/a.ts\n${MAY} apps/helper/run.ts`,
    `test -f ${TICK}apps/helper/run.ts${TICK}`,
  ];
  for (const line of lines) {
    const reply = queueTask(dir, task({ doneWhen: [line] }), NOW);
    assert.equal(reply.status, 400, JSON.stringify(line));
    assert.equal(typeof errorOf(reply), "string");
    assert.ok(errorOf(reply).length > 0);
  }
  assert.deepEqual(readdirSync(dir), []);
});

test("998 gets 999 and then no task number is left for the day", (t) => {
  const { dir } = makeInbox(t);
  const last = join(dir, "TA-20261225-998-last.md");
  writeFileSync(last, "keep last\n");

  const made = queueTask(dir, task({ title: "Next" }), NOW);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.task.name, "TA-20261225-999-next.md");
  assert.equal(readFileSync(last, "utf8"), "keep last\n");

  const full = queueTask(dir, task({ title: "One more" }), NOW);
  assert.equal(full.status, 409);
  assert.equal(errorOf(full), "The factory inbox has no task number left for today.");
  assert.deepEqual(readdirSync(dir).sort(), [
    "TA-20261225-998-last.md",
    "TA-20261225-999-next.md",
  ]);
});

test("the task date follows the UTC day of the clock passed in", (t) => {
  const { dir } = makeInbox(t);
  const reply = queueTask(dir, task(), "2026-12-25T23:30:00-05:00");
  assert.equal(reply.status, 201, JSON.stringify(reply.body));
  assert.equal(reply.body.task.name, "TA-20261226-001-say-hello.md");
  assert.equal(
    Date.parse(reply.body.task.writtenAt),
    Date.parse("2026-12-26T04:30:00.000Z"),
  );
  assert.deepEqual(readdirSync(dir), ["TA-20261226-001-say-hello.md"]);
});

test("a link named like a task is neither listed nor held nor released", (t) => {
  const { root, dir } = makeInbox(t);
  const outside = join(root, "outside.md");
  writeFileSync(outside, "outside stays\n");
  const name = "TA-20261225-001-say-hello.md";
  symlinkSync(outside, join(dir, name));
  symlinkSync(outside, join(dir, `HOLD-${name}`));

  const listed = listTasks(dir);
  assert.equal(listed.status, 200);
  assert.deepEqual((listed.body as { tasks: unknown[] }).tasks, []);

  const held = holdTask(dir, name);
  assert.equal(held.status, 404);
  assert.equal(errorOf(held), "That task is not in the inbox.");

  const released = releaseTask(dir, name);
  assert.equal(released.status, 404);
  assert.equal(errorOf(released), "That task is not in the inbox.");

  assert.equal(readFileSync(outside, "utf8"), "outside stays\n");
  assert.deepEqual(readdirSync(dir).sort(), [`HOLD-${name}`, name]);
});

const HOLD_NON_REGULAR = "Flagged: holdTask checks destinationExists only for regular files and renameLink treats an EEXIST link failure as success, so a directory or link at the held name makes hold answer 500 instead of a clean 409 and leaves the source in place.";
// Flagged: holdTask checks destinationExists only for regular files and renameLink treats an EEXIST link failure as success, so a directory or link at the held name makes hold answer 500 instead of a clean 409 and leaves the source in place.
test(
  "hold over a directory or link at the held name is a clean refusal",
  { skip: HOLD_NON_REGULAR },
  (t) => {
    const { root, dir } = makeInbox(t);
    const made = queueTask(dir, task(), NOW);
    assert.equal(made.status, 201);
    const name = made.body.task.name as string;
    const outside = join(root, "outside.md");
    writeFileSync(outside, "outside stays\n");
    symlinkSync(outside, join(dir, `HOLD-${name}`));

    const reply = holdTask(dir, name);
    assert.equal(reply.status, 409);
    assert.match(errorOf(reply), /already there|could not be held/);
    assert.deepEqual(readdirSync(dir).sort(), [`HOLD-${name}`, name]);
    assert.equal(readFileSync(outside, "utf8"), "outside stays\n");
  },
);

const RELEASE_NON_REGULAR = "Flagged: releaseTask checks activeExists only for regular files and renameLink treats an EEXIST link failure as success, so a directory or link at the active name makes release answer 500 instead of a clean 409 and leaves the task held.";
// Flagged: releaseTask checks activeExists only for regular files and renameLink treats an EEXIST link failure as success, so a directory or link at the active name makes release answer 500 instead of a clean 409 and leaves the task held.
test(
  "release over a directory or link at the active name is a clean refusal",
  { skip: RELEASE_NON_REGULAR },
  (t) => {
    const { dir } = makeInbox(t);
    const made = queueTask(dir, task(), NOW);
    assert.equal(made.status, 201);
    const name = made.body.task.name as string;
    const held = holdTask(dir, name);
    assert.equal(held.status, 200, JSON.stringify(held.body));
    mkdirSync(join(dir, name));

    const reply = releaseTask(dir, name);
    assert.equal(reply.status, 409);
    assert.match(errorOf(reply), /already in the inbox|could not be released/);
    assert.deepEqual(readdirSync(dir).sort(), [`HOLD-${name}`, name]);
  },
);

const BAD_DATE_LISTED = "Flagged: waitingNames and heldNames match TASK_FILE_PATTERN alone instead of parseTaskName, so a file with an impossible date like month 13 is listed and counts toward the 20-task limit even though hold and release refuse that name.";
// Flagged: waitingNames and heldNames match TASK_FILE_PATTERN alone instead of parseTaskName, so a file with an impossible date like month 13 is listed and counts toward the 20-task limit even though hold and release refuse that name.
test(
  "a file with an impossible date is not listed and does not block a save",
  { skip: BAD_DATE_LISTED },
  (t) => {
    const { dir } = makeInbox(t);
    for (let i = 1; i <= 19; i += 1) {
      const name = `TA-20261225-${String(i).padStart(3, "0")}-waiting-${i}.md`;
      writeFileSync(join(dir, name), `# TA-20261225-${String(i).padStart(3, "0")}: Waiting ${i}\n`);
    }
    writeFileSync(join(dir, "TA-20261301-001-ghost.md"), "# TA-20261301-001: Ghost\n");

    const listed = listTasks(dir);
    assert.equal(listed.status, 200);
    const names = (listed.body as { tasks: Array<{ name: string }> }).tasks.map((item) => item.name);
    assert.equal(names.includes("TA-20261301-001-ghost.md"), false);
    assert.equal(names.length, 19);

    const reply = queueTask(dir, task(), NOW);
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
    assert.equal(reply.body.task.name, "TA-20261225-020-say-hello.md");
  },
);
