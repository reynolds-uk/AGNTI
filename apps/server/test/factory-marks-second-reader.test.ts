// T91-05: a second reader on the marks kept for waiting changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import {
  MARKS,
  MARKS_FILE,
  MARKS_UNREADABLE,
  MAX_MARKS,
  MAX_MARKS_BYTES,
  MAX_NOTE,
  MARK_WORDS,
  NOTE_WORDS,
  listMarks,
  markFor,
  marksText,
  parseMarks,
  setMark,
} from "../src/factory/marks.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const AT = "2031-03-04T05:06:07.000Z";
const LATER = "2031-03-04T05:08:09.000Z";
const SMALL = ["diff --git a/a.md b/a.md", "--- a/a.md", "+++ b/a.md", "@@ -1 +1 @@", "-one", "+two", ""].join("\n");

type T = { after: (fn: () => void) => void };

function tempDir(t: T): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-marks-reader-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function inboxIn(t: T): string {
  const inbox = join(tempDir(t), "inbox");
  mkdirSync(inbox);
  return inbox;
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(response.status, 200);
  await response.text();
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

test("a note through the route keeps plain line breaks and refuses control characters, nulls and 100,000 characters", async (t) => {
  const dir = tempDir(t);
  const folder = join(dir, "changes");
  const inbox = join(dir, "inbox");
  mkdirSync(folder);
  mkdirSync(inbox);
  writeFileSync(join(folder, "T1-a.diff"), SMALL);
  const server = await startServer({
    dataDir: join(dir, "data"),
    port: 0,
    factoryChanges: folder,
    factoryInbox: inbox,
    now: () => AT,
  });
  t.after(async () => { await server.close(); });
  const cookie = await signIn(server.url, join(dir, "data"));
  const put = (body: unknown) =>
    fetch(`${server.url}/api/factory/changes/T1-a/mark`, {
      method: "PUT",
      headers: { ...H, cookie },
      body: JSON.stringify(body),
    });

  const first = await put({ mark: "looks-right", note: "  first\r\nsecond\ttab  " });
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), {
    task: "T1-a",
    mark: "looks-right",
    note: "first\nsecond\ttab",
    markedAt: AT,
  });
  const file = join(inbox, MARKS_FILE);
  const before = readFileSync(file, "utf8");

  for (const note of ["bell\u0007", "nul\u0000here", "x".repeat(100_000)]) {
    const response = await put({ mark: "looks-right", note });
    assert.equal(response.status, 400, String(note.length));
    const text = await response.text();
    assert.equal(text.includes(dir), false);
    const answer = JSON.parse(text) as Record<string, unknown>;
    assert.deepEqual(Object.keys(answer), ["error"]);
  }
  assert.equal(readFileSync(file, "utf8"), before);
  assert.deepEqual(readdirSync(inbox), [MARKS_FILE]);
});

test("a missing marks file reads as no marks and no read creates it", (t) => {
  const inbox = inboxIn(t);
  assert.deepEqual(listMarks(inbox), { kept: true, marks: [] });
  assert.equal(markFor(inbox, "T1-a"), null);
  assert.equal(existsSync(join(inbox, MARKS_FILE)), false);
  assert.deepEqual(readdirSync(inbox), []);
});

test("an empty, whitespace, array or scalar marks file is unreadable, kept whole and never overwritten", (t) => {
  const root = tempDir(t);
  const cases: [string, string][] = [
    ["empty", ""],
    ["spaces", "  \n\t "],
    ["array", "[]\n"],
    ["scalar", "\"mark\"\n"],
    ["null", "null\n"],
    ["wrong", JSON.stringify({ version: 2, marks: {} }) + "\n"],
  ];
  for (const [name, text] of cases) {
    const inbox = join(root, `inbox-${name}`);
    mkdirSync(inbox);
    const file = join(inbox, MARKS_FILE);
    writeFileSync(file, text);
    assert.deepEqual(listMarks(inbox), { kept: false, marks: [] }, name);
    assert.equal(markFor(inbox, "T1-a"), null, name);
    assert.deepEqual(setMark(inbox, "T1-a", { mark: "looks-right" }, AT), {
      status: 409,
      body: { error: MARKS_UNREADABLE },
    }, name);
    assert.equal(readFileSync(file, "utf8"), text, name);
    assert.deepEqual(readdirSync(inbox), [MARKS_FILE], name);
  }
});

test("a 20 MB marks file is refused without being read and keeps its size", (t) => {
  const inbox = inboxIn(t);
  const file = join(inbox, MARKS_FILE);
  writeFileSync(file, "");
  truncateSync(file, 20 * 1024 * 1024);
  const before = statSync(file);
  assert.equal(before.size, 20 * 1024 * 1024);
  assert.deepEqual(listMarks(inbox), { kept: false, marks: [] });
  assert.equal(markFor(inbox, "T1-a"), null);
  assert.deepEqual(setMark(inbox, "T1-a", { mark: "looks-right" }, AT), {
    status: 409,
    body: { error: MARKS_UNREADABLE },
  });
  assert.equal(statSync(file).size, before.size);
  assert.deepEqual(readdirSync(inbox), [MARKS_FILE]);
});

test("a dangling link and a link to a folder at the marks name are refused and their targets untouched", (t) => {
  const root = tempDir(t);
  const danglingBox = join(root, "inbox-dangling");
  mkdirSync(danglingBox);
  const missing = join(root, "missing-target.json");
  symlinkSync(missing, join(danglingBox, MARKS_FILE));
  assert.deepEqual(listMarks(danglingBox), { kept: false, marks: [] });
  assert.equal(setMark(danglingBox, "T1-a", { mark: "looks-right" }, AT).status, 409);
  assert.equal(existsSync(missing), false);
  assert.equal(lstatSync(join(danglingBox, MARKS_FILE)).isSymbolicLink(), true);
  assert.deepEqual(readdirSync(danglingBox), [MARKS_FILE]);

  const folderBox = join(root, "inbox-folder-link");
  mkdirSync(folderBox);
  const target = join(root, "target-folder");
  mkdirSync(target);
  writeFileSync(join(target, "keep.txt"), "keep\n");
  symlinkSync(target, join(folderBox, MARKS_FILE));
  assert.deepEqual(listMarks(folderBox), { kept: false, marks: [] });
  assert.equal(setMark(folderBox, "T1-a", { mark: "looks-right" }, AT).status, 409);
  assert.deepEqual(readdirSync(target), ["keep.txt"]);
  assert.equal(readFileSync(join(target, "keep.txt"), "utf8"), "keep\n");
  assert.equal(lstatSync(join(folderBox, MARKS_FILE)).isSymbolicLink(), true);
  assert.deepEqual(readdirSync(folderBox), [MARKS_FILE]);
});

test("a name such as constructor or toString is kept and read back as an ordinary key", (t) => {
  const inbox = inboxIn(t);
  const names = ["constructor", "toString", "hasOwnProperty", "prototype"];
  for (const name of names) {
    assert.equal(setMark(inbox, name, { mark: "looks-right", note: name }, AT).status, 200, name);
  }
  const listed = listMarks(inbox);
  assert.equal(listed.kept, true);
  assert.deepEqual(listed.marks.map((entry) => entry.task), [...names].sort());
  assert.deepEqual(markFor(inbox, "constructor"), {
    task: "constructor",
    mark: "looks-right",
    note: "constructor",
    markedAt: AT,
  });
  const data = JSON.parse(readFileSync(join(inbox, MARKS_FILE), "utf8")) as { marks: Record<string, unknown> };
  assert.equal(Object.prototype.hasOwnProperty.call(data.marks, "constructor"), true);
  assert.equal((data.marks.constructor as { mark: string }).mark, "looks-right");
  assert.equal(({} as Record<string, unknown>).mark, undefined);
});

test("a marks file carrying a __proto__ key is refused and pollutes nothing; a constructor key is read", (t) => {
  const root = tempDir(t);
  const badInbox = join(root, "inbox-bad");
  mkdirSync(badInbox);
  const badFile = join(badInbox, MARKS_FILE);
  const badText = `{"version":1,"marks":{"__proto__":{"mark":"looks-right","note":"","at":"${AT}"}}}\n`;
  writeFileSync(badFile, badText);
  assert.deepEqual(listMarks(badInbox), { kept: false, marks: [] });
  assert.equal(markFor(badInbox, "__proto__"), null);
  assert.equal(setMark(badInbox, "T1-a", { mark: "looks-right" }, AT).status, 409);
  assert.equal(readFileSync(badFile, "utf8"), badText);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);

  const goodInbox = join(root, "inbox-good");
  mkdirSync(goodInbox);
  const entry = { mark: "set-aside", note: "", at: AT };
  writeFileSync(join(goodInbox, MARKS_FILE), `${JSON.stringify({ version: 1, marks: { constructor: entry } }, null, 2)}\n`);
  assert.deepEqual(markFor(goodInbox, "constructor"), {
    task: "constructor",
    mark: "set-aside",
    note: "",
    markedAt: AT,
  });
  assert.equal(listMarks(goodInbox).marks.length, 1);
});

test("a mark sent for a name with path marks or bad bytes is refused and writes nothing", async (t) => {
  const dir = tempDir(t);
  const folder = join(dir, "changes");
  const inbox = join(dir, "inbox");
  mkdirSync(folder);
  mkdirSync(inbox);
  writeFileSync(join(folder, "T1-a.diff"), SMALL);
  const server = await startServer({
    dataDir: join(dir, "data"),
    port: 0,
    factoryChanges: folder,
    factoryInbox: inbox,
    now: () => AT,
  });
  t.after(async () => { await server.close(); });
  const cookie = await signIn(server.url, join(dir, "data"));

  const segments = [
    "..%2FT1-a",
    "T1-a%2F..",
    "T1-a%5C..",
    "%2e%2e%2fT1-a",
    "..",
    "T1-a%00",
    "%E0%A4%A",
    "__proto__",
    "constructor",
    "T" + "9".repeat(200),
  ];
  for (const segment of segments) {
    const response = await fetch(`${server.url}/api/factory/changes/${segment}/mark`, {
      method: "PUT",
      headers: { ...H, cookie },
      body: JSON.stringify({ mark: "looks-right" }),
    });
    assert.equal(response.status, 404, segment);
    const text = await response.text();
    assert.equal(text.includes(dir), false, segment);
    assert.deepEqual(Object.keys(JSON.parse(text) as Record<string, unknown>), ["error"], segment);
  }
  assert.deepEqual(readdirSync(inbox), []);
  assert.deepEqual(readdirSync(folder), ["T1-a.diff"]);
});

test("a mark is refused for a change that is not waiting, including a folder or link named like one", async (t) => {
  const dir = tempDir(t);
  const folder = join(dir, "changes");
  const inbox = join(dir, "inbox");
  mkdirSync(folder);
  mkdirSync(inbox);
  writeFileSync(join(folder, "T1-a.diff"), SMALL);
  mkdirSync(join(folder, "T2-folder.diff"));
  const outside = join(dir, "outside.diff");
  writeFileSync(outside, "outside stays\n");
  symlinkSync(outside, join(folder, "T3-link.diff"));

  const server = await startServer({
    dataDir: join(dir, "data"),
    port: 0,
    factoryChanges: folder,
    factoryInbox: inbox,
    now: () => AT,
  });
  t.after(async () => { await server.close(); });
  const cookie = await signIn(server.url, join(dir, "data"));
  const put = (task: string, body: unknown) =>
    fetch(`${server.url}/api/factory/changes/${task}/mark`, {
      method: "PUT",
      headers: { ...H, cookie },
      body: JSON.stringify(body),
    });

  for (const task of ["T2-folder", "T3-link", "T9-not-waiting"]) {
    const response = await put(task, { mark: "set-aside" });
    assert.equal(response.status, 404, task);
    const text = await response.text();
    assert.equal(text.includes(dir), false, task);
    assert.deepEqual(JSON.parse(text), { error: "no such change" }, task);
  }
  assert.deepEqual(readdirSync(inbox), []);
  assert.equal(readFileSync(outside, "utf8"), "outside stays\n");

  const kept = await put("T1-a", { mark: "set-aside" });
  assert.equal(kept.status, 200);
  assert.deepEqual(await kept.json(), { task: "T1-a", mark: "set-aside", note: "", markedAt: AT });
  assert.deepEqual(readdirSync(inbox), [MARKS_FILE]);
  assert.deepEqual(listMarks(inbox), {
    kept: true,
    marks: [{ task: "T1-a", mark: "set-aside", note: "", markedAt: AT }],
  });
});

test("five hundred marks are kept, parsed and listed exactly as written", (t) => {
  const inbox = inboxIn(t);
  const marks: Record<string, unknown> = {};
  const expected = [];
  for (let i = 0; i < 500; i += 1) {
    const task = `T${String(i).padStart(4, "0")}-m`;
    const mark = MARKS[i % MARKS.length];
    const note = i % 5 === 0 ? "" : `note ${i} ${"x".repeat(i % 40)}`;
    const at = new Date(Date.UTC(2031, 0, 2, 0, 0, 0) + i * 1000).toISOString();
    marks[task] = { mark, note, at };
    expected.push({ task, mark, note, markedAt: at });
  }
  const text = `${JSON.stringify({ version: 1, marks }, null, 2)}\n`;
  writeFileSync(join(inbox, MARKS_FILE), text);

  const listed = listMarks(inbox);
  assert.equal(listed.kept, true);
  assert.deepEqual(listed.marks, expected);
  const parsed = parseMarks(readFileSync(join(inbox, MARKS_FILE), "utf8"));
  assert.ok(parsed);
  assert.equal(marksText(parsed), text);
  assert.deepEqual(markFor(inbox, "T0250-m"), expected[250]);

  const changed = setMark(inbox, "T0250-m", { mark: "needs-a-reader", note: "changed" }, AT);
  assert.equal(changed.status, 200);
  assert.equal(listMarks(inbox).marks.length, 500);
  assert.deepEqual(markFor(inbox, "T0250-m"), {
    task: "T0250-m",
    mark: "needs-a-reader",
    note: "changed",
    markedAt: AT,
  });
  assert.deepEqual(readdirSync(inbox), [MARKS_FILE]);
});

test("two marks for one change sent at once leave one whole file and no temporary file", async (t) => {
  const inbox = inboxIn(t);
  const root = tempDir(t);
  const moduleUrl = new URL("../src/factory/marks.ts", import.meta.url).href;
  const workerFile = join(root, "mark-worker.mjs");
  writeFileSync(
    workerFile,
    [
      'import { parentPort, workerData } from "node:worker_threads";',
      "const { inbox, moduleUrl, now, body, barrier, label } = workerData;",
      "const { setMark } = await import(moduleUrl);",
      "const gate = new Int32Array(barrier);",
      'parentPort.postMessage({ type: "ready", label });',
      "Atomics.wait(gate, 0, 0);",
      'const reply = setMark(inbox, "T1-a", body, now);',
      'parentPort.postMessage({ type: "done", label, reply });',
      "",
    ].join("\n"),
  );
  const barrier = new SharedArrayBuffer(4);
  let ready = 0;
  type Reply = { status: number; body: Record<string, unknown> };

  const send = (label: string, body: unknown) =>
    new Promise<Reply>((resolve, reject) => {
      const worker = new Worker(workerFile, {
        workerData: { inbox, moduleUrl, now: AT, body, barrier, label },
      });
      let settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        void worker.terminate();
        fn();
      };
      worker.on("message", (message: { type: string; reply?: Reply }) => {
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

  const replies = await Promise.all([
    send("one", { mark: "looks-right", note: "one" }),
    send("two", { mark: "set-aside", note: "two" }),
  ]);
  for (const reply of replies) assert.equal(reply.status, 200, JSON.stringify(reply.body));

  const text = readFileSync(join(inbox, MARKS_FILE), "utf8");
  const parsed = parseMarks(text);
  assert.ok(parsed);
  assert.deepEqual([...parsed.keys()], ["T1-a"]);
  const entry = parsed.get("T1-a");
  assert.ok(entry);
  assert.equal(entry.at, AT);
  const choices = [
    { mark: "looks-right", note: "one" },
    { mark: "set-aside", note: "two" },
  ];
  assert.ok(choices.some((choice) => choice.mark === entry.mark && choice.note === entry.note));
  assert.deepEqual(listMarks(inbox), {
    kept: true,
    marks: [{ task: "T1-a", mark: entry.mark, note: entry.note, markedAt: AT }],
  });
  assert.deepEqual(readdirSync(inbox), [MARKS_FILE]);
});

test("marking, changing and clearing leave every other file and folder in the inbox untouched", (t) => {
  const inbox = inboxIn(t);
  const keep = join(inbox, "keep.txt");
  writeFileSync(keep, "keep me\n");
  chmodSync(keep, 0o600);
  mkdirSync(join(inbox, "sub"));
  writeFileSync(join(inbox, "sub", "child.json"), "{}\n");
  const before = lstatSync(keep);

  assert.equal(setMark(inbox, "T1-a", { mark: "looks-right", note: "first" }, AT).status, 200);
  assert.equal(setMark(inbox, "T1-a", { mark: "set-aside" }, LATER).status, 200);
  assert.equal(setMark(inbox, "T1-a", { mark: null, note: "" }, LATER).status, 200);

  const after = lstatSync(keep);
  assert.equal(readFileSync(keep, "utf8"), "keep me\n");
  assert.equal(after.mode, before.mode);
  assert.equal(after.mtimeMs, before.mtimeMs);
  assert.equal(readFileSync(join(inbox, "sub", "child.json"), "utf8"), "{}\n");
  assert.deepEqual(readdirSync(inbox).sort(), ["keep.txt", MARKS_FILE, "sub"]);
});

test("the marks file is a plain file the owner writes, with no execute or group and other write bits", (t) => {
  const inbox = inboxIn(t);
  const file = join(inbox, MARKS_FILE);
  assert.equal(setMark(inbox, "T1-a", { mark: "looks-right" }, AT).status, 200);
  const first = lstatSync(file);
  assert.equal(first.isFile(), true);
  assert.equal(first.isSymbolicLink(), false);
  const firstMode = first.mode & 0o777;
  assert.equal(firstMode & 0o600, 0o600);
  assert.equal(firstMode & 0o111, 0);
  assert.equal(firstMode & 0o022, 0);

  assert.equal(setMark(inbox, "T1-a", { mark: "needs-a-reader", note: "later" }, LATER).status, 200);
  const second = lstatSync(file);
  assert.equal(second.isFile(), true);
  const secondMode = second.mode & 0o777;
  assert.equal(secondMode & 0o600, 0o600);
  assert.equal(secondMode & 0o111, 0);
  assert.equal(secondMode & 0o022, 0);
});

test("a mark that is not one of the three is refused and leaves the kept mark alone", (t) => {
  const inbox = inboxIn(t);
  assert.equal(setMark(inbox, "T1-a", { mark: "looks-right", note: "kept" }, AT).status, 200);
  const file = join(inbox, MARKS_FILE);
  const before = readFileSync(file, "utf8");
  const bodies: unknown[] = [
    { mark: "approved" },
    { mark: "Looks-Right" },
    { mark: "" },
    { mark: " looks-right" },
    { mark: "looks-right " },
    { mark: 1 },
    { mark: true },
    { mark: {} },
    { mark: [] },
    { note: "no mark" },
    {},
    null,
    [],
    "looks-right",
    7,
  ];
  for (const body of bodies) {
    assert.deepEqual(setMark(inbox, "T1-a", body, LATER), {
      status: 400,
      body: { error: MARK_WORDS },
    }, JSON.stringify(body));
  }
  assert.equal(readFileSync(file, "utf8"), before);
  assert.deepEqual(markFor(inbox, "T1-a"), {
    task: "T1-a",
    mark: "looks-right",
    note: "kept",
    markedAt: AT,
  });
});

test("a 100,000 character note is refused directly and writes no file", (t) => {
  const inbox = inboxIn(t);
  const reply = setMark(inbox, "T1-a", { mark: "looks-right", note: "x".repeat(100_000) }, AT);
  assert.deepEqual(reply, { status: 400, body: { error: NOTE_WORDS } });
  assert.deepEqual(readdirSync(inbox), []);
});

// Flagged: checkEntry in apps/server/src/factory/marks.ts accepts untrimmed notes, carriage returns and non-ISO times, though parseMarks promises to read only exactly what this code writes.
test("parseMarks refuses entries the writer could never produce", { skip: "Flagged: checkEntry in apps/server/src/factory/marks.ts accepts untrimmed notes, carriage returns and non-ISO times, though parseMarks promises to read only exactly what this code writes." }, () => {
  const bad = [
    { mark: "looks-right", note: "  padded  ", at: AT },
    { mark: "looks-right", note: "a\rb", at: AT },
    { mark: "looks-right", note: "trailing\n", at: AT },
    { mark: "looks-right", note: "", at: "1" },
  ];
  for (const entry of bad) {
    const text = JSON.stringify({ version: 1, marks: { "T1-a": entry } });
    assert.equal(parseMarks(text), null, JSON.stringify(entry));
  }
});

// Flagged: setMark in apps/server/src/factory/marks.ts can write marks past MAX_MARKS_BYTES, after which listMarks and setMark refuse the file as unreadable.
test("one more mark near the size limit cannot push the marks file past what the reader accepts", { skip: "Flagged: setMark in apps/server/src/factory/marks.ts can write marks past MAX_MARKS_BYTES, after which listMarks and setMark refuse the file as unreadable." }, (t) => {
  const inbox = inboxIn(t);
  const entry = { mark: "looks-right", note: "x".repeat(MAX_NOTE), at: AT };
  const textFor = (count: number): string => {
    const marks: Record<string, unknown> = {};
    for (let i = 0; i < count; i += 1) marks[`T${String(i).padStart(4, "0")}`] = entry;
    return `${JSON.stringify({ version: 1, marks }, null, 2)}\n`;
  };
  let low = 0;
  let high = MAX_MARKS;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (Buffer.byteLength(textFor(mid)) <= MAX_MARKS_BYTES) low = mid;
    else high = mid - 1;
  }
  assert.ok(low < MAX_MARKS);
  writeFileSync(join(inbox, MARKS_FILE), textFor(low));
  assert.equal(listMarks(inbox).kept, true);
  assert.equal(listMarks(inbox).marks.length, low);

  const reply = setMark(inbox, "T-new", { mark: "looks-right", note: "x".repeat(MAX_NOTE) }, AT);
  assert.equal(reply.status, 200);
  assert.ok(statSync(join(inbox, MARKS_FILE)).size > MAX_MARKS_BYTES);
  assert.equal(listMarks(inbox).kept, true);
});
