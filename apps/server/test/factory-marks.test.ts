// T63-08: the marks kept on waiting changes, in one file in the factory inbox.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MARKS_FILE, MARKS_UNREADABLE, MARKS_UNSET, MAX_MARKS, MAX_NOTE,
  keptNote, listMarks, markFor, marksText, parseMarks, setMark,
} from "../src/factory/marks.ts";
import { hasFactoryChange } from "../src/factory/changes.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const AT = "2031-03-04T05:06:07.000Z";
const LATER = "2031-03-04T05:07:00.000Z";
const SMALL = ["diff --git a/a.md b/a.md", "--- a/a.md", "+++ b/a.md", "@@ -1 +1 @@", "-one", "+two", ""].join("\n");

type T = { after: (fn: () => void) => void };

function tempDir(t: T): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-marks-"));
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

test("a note is kept trimmed with plain line ends, and refused when too long or not text", () => {
  assert.equal(keptNote(undefined), "");
  assert.equal(keptNote("  two\r\nlines\r "), "two\nlines");
  assert.equal(keptNote("x".repeat(MAX_NOTE)), "x".repeat(MAX_NOTE));
  assert.equal(keptNote("x".repeat(MAX_NOTE + 1)), null);
  assert.equal(keptNote("bell\u0007"), null);
  assert.equal(keptNote("nul\u0000l"), null);
  for (const bad of [null, 7, {}, ["a"], true]) assert.equal(keptNote(bad), null);
});

test("the file's text is read back only when it is exactly what this code writes", () => {
  const good = { version: 1, marks: { "T1-a": { mark: "looks-right", note: "", at: AT } } };
  const read = parseMarks(JSON.stringify(good));
  assert.ok(read);
  assert.equal(marksText(read), `${JSON.stringify(good, null, 2)}\n`);
  assert.equal(parseMarks(marksText(read))?.size, 1);

  const entry = { mark: "looks-right", note: "", at: AT };
  const bad: unknown[] = [
    [], "text", 7, null,
    { version: 2, marks: {} },
    { marks: {} },
    { version: 1, marks: [] },
    { version: 1, marks: {}, extra: true },
    { version: 1, marks: { "../outside": entry } },
    { version: 1, marks: { "has space": entry } },
    { version: 1, marks: { "T1-a": { ...entry, mark: "approved" } } },
    { version: 1, marks: { "T1-a": { ...entry, note: "x".repeat(MAX_NOTE + 1) } } },
    { version: 1, marks: { "T1-a": { ...entry, at: "yesterday" } } },
    { version: 1, marks: { "T1-a": { ...entry, by: "someone" } } },
    { version: 1, marks: { "T1-a": { mark: null, note: "", at: AT } } },
    { version: 1, marks: { "T1-a": "looks-right" } },
  ];
  for (const value of bad) assert.equal(parseMarks(JSON.stringify(value)), null, JSON.stringify(value).slice(0, 80));
  assert.equal(parseMarks("{ not json"), null);
  assert.equal(parseMarks('{"version":1,"marks":{"__proto__":{"mark":"looks-right","note":"","at":"' + AT + '"}}}'), null);
  const many: Record<string, unknown> = {};
  for (let i = 0; i <= MAX_MARKS; i += 1) many[`T${i}`] = entry;
  assert.equal(parseMarks(JSON.stringify({ version: 1, marks: many })), null);
});

test("a mark is kept, changed and cleared, in one sorted file and nothing else", (t) => {
  const inbox = inboxIn(t);
  assert.deepEqual(listMarks(inbox), { kept: true, marks: [] });
  assert.equal(existsSync(join(inbox, MARKS_FILE)), false);

  assert.deepEqual(setMark(inbox, "T2-b", { mark: "set-aside", note: " why " }, AT), {
    status: 200, body: { task: "T2-b", mark: "set-aside", note: "why", markedAt: AT },
  });
  assert.deepEqual(setMark(inbox, "T1-a", { mark: "looks-right" }, AT).status, 200);
  assert.deepEqual(readdirSync(inbox), [MARKS_FILE]);
  assert.equal(statSync(join(inbox, MARKS_FILE)).mode & 0o022, 0);
  assert.equal(readFileSync(join(inbox, MARKS_FILE), "utf8"), `${JSON.stringify({
    version: 1,
    marks: {
      "T1-a": { mark: "looks-right", note: "", at: AT },
      "T2-b": { mark: "set-aside", note: "why", at: AT },
    },
  }, null, 2)}\n`);

  assert.equal(setMark(inbox, "T1-a", { mark: "needs-a-reader", note: "ask" }, LATER).status, 200);
  assert.deepEqual(markFor(inbox, "T1-a"), { task: "T1-a", mark: "needs-a-reader", note: "ask", markedAt: LATER });
  assert.deepEqual(setMark(inbox, "T2-b", { mark: null, note: "only a note" }, LATER).body, {
    task: "T2-b", mark: null, note: "only a note", markedAt: LATER,
  });
  assert.deepEqual(listMarks(inbox).marks.map((m) => m.task), ["T1-a", "T2-b"]);

  assert.deepEqual(setMark(inbox, "T2-b", { mark: null, note: "  " }, LATER).body, {
    task: "T2-b", mark: null, note: "", markedAt: null,
  });
  assert.equal(markFor(inbox, "T2-b"), null);
  assert.equal(setMark(inbox, "T1-a", { mark: null }, LATER).status, 200);
  assert.equal(readFileSync(join(inbox, MARKS_FILE), "utf8"), `${JSON.stringify({ version: 1, marks: {} }, null, 2)}\n`);
  assert.equal(setMark(inbox, "T9-never-marked", { mark: null }, LATER).status, 200);
  assert.deepEqual(readdirSync(inbox), [MARKS_FILE]);
});

test("what cannot be kept is refused, and nothing is written", (t) => {
  const inbox = inboxIn(t);
  const refused: [unknown, unknown, number][] = [
    ["T1-a", { mark: "approved" }, 400],
    ["T1-a", { note: "no mark given" }, 400],
    ["T1-a", { mark: "looks-right", note: "x".repeat(MAX_NOTE + 1) }, 400],
    ["T1-a", { mark: "looks-right", note: 7 }, 400],
    ["T1-a", { mark: "looks-right", note: "bell\u0007" }, 400],
    ["T1-a", "looks-right", 400],
    ["T1-a", null, 400],
    ["../T1-a", { mark: "looks-right" }, 404],
    ["has space", { mark: "looks-right" }, 404],
    [7, { mark: "looks-right" }, 404],
  ];
  for (const [task, body, status] of refused) {
    assert.equal(setMark(inbox, task, body, AT).status, status, JSON.stringify([task, body]).slice(0, 80));
  }
  assert.deepEqual(readdirSync(inbox), []);
});

test("without a usable inbox no mark is kept, and the answer says only that", (t) => {
  const dir = tempDir(t);
  const real = join(dir, "real");
  mkdirSync(real);
  symlinkSync(real, join(dir, "a-link"));
  writeFileSync(join(dir, "a-file"), "");
  for (const setting of [null, "", "   ", "relative/inbox", join(dir, "not-there"), join(dir, "a-link"), join(dir, "a-file")]) {
    const reply = setMark(setting, "T1-a", { mark: "looks-right" }, AT);
    assert.deepEqual(reply, { status: 409, body: { error: MARKS_UNSET } }, String(setting));
    assert.deepEqual(listMarks(setting), { kept: false, marks: [] });
    assert.equal(markFor(setting, "T1-a"), null);
  }
  assert.deepEqual(readdirSync(real), []);
});

test("a marks file this code did not write is never overwritten", (t) => {
  const dir = tempDir(t);
  const outside = join(dir, "outside.json");
  const cases: [string, (inbox: string) => void][] = [
    ["not json", (inbox) => writeFileSync(join(inbox, MARKS_FILE), "{ not json")],
    ["another shape", (inbox) => writeFileSync(join(inbox, MARKS_FILE), JSON.stringify({ version: 1, marks: { "T1-a": "yes" } }))],
    ["a folder", (inbox) => mkdirSync(join(inbox, MARKS_FILE))],
    ["a link", (inbox) => { writeFileSync(outside, "outside"); symlinkSync(outside, join(inbox, MARKS_FILE)); }],
    ["too large", (inbox) => writeFileSync(join(inbox, MARKS_FILE), " ".repeat(600 * 1024))],
  ];
  for (const [name, make] of cases) {
    const inbox = join(dir, `inbox-${name.replace(/ /g, "-")}`);
    mkdirSync(inbox);
    make(inbox);
    const before = readdirSync(inbox);
    const reply = setMark(inbox, "T1-a", { mark: "looks-right" }, AT);
    assert.deepEqual(reply, { status: 409, body: { error: MARKS_UNREADABLE } }, name);
    assert.deepEqual(readdirSync(inbox), before, name);
    assert.deepEqual(listMarks(inbox), { kept: false, marks: [] }, name);
  }
  assert.equal(readFileSync(outside, "utf8"), "outside");
  assert.equal(readFileSync(join(dir, "inbox-not-json", MARKS_FILE), "utf8"), "{ not json");
});

test("at most a thousand marks are kept; the oldest makes room", (t) => {
  const inbox = inboxIn(t);
  const marks: Record<string, unknown> = {};
  for (let i = 0; i < MAX_MARKS; i += 1) {
    const minute = String(i % 60).padStart(2, "0");
    const hour = String(Math.floor(i / 60) % 24).padStart(2, "0");
    marks[`T${String(i).padStart(4, "0")}`] = { mark: "looks-right", note: "", at: `2031-01-02T${hour}:${minute}:00.000Z` };
  }
  writeFileSync(join(inbox, MARKS_FILE), `${JSON.stringify({ version: 1, marks }, null, 2)}\n`);
  assert.equal(listMarks(inbox).marks.length, MAX_MARKS);
  assert.equal(setMark(inbox, "T0500", { mark: "set-aside" }, AT).status, 200);
  assert.equal(listMarks(inbox).marks.length, MAX_MARKS);
  assert.equal(setMark(inbox, "T-new", { mark: "looks-right" }, AT).status, 200);
  const after = listMarks(inbox).marks;
  assert.equal(after.length, MAX_MARKS);
  assert.equal(after.some((m) => m.task === "T0000"), false);
  assert.equal(after.some((m) => m.task === "T-new"), true);
  assert.equal(after.some((m) => m.task === "T0001"), true);
});

test("a change is there only as a plain file with a plain name", (t) => {
  const dir = tempDir(t);
  const folder = join(dir, "changes");
  mkdirSync(folder);
  writeFileSync(join(folder, "T1-a.diff"), SMALL);
  mkdirSync(join(folder, "T2-folder.diff"));
  writeFileSync(join(dir, "outside.diff"), SMALL);
  symlinkSync(join(dir, "outside.diff"), join(folder, "T3-link.diff"));
  assert.equal(hasFactoryChange(folder, "T1-a"), true);
  for (const name of ["T2-folder", "T3-link", "T9-missing", "../outside", "T1-a.diff", "", null, 7]) {
    assert.equal(hasFactoryChange(folder, name), false, String(name));
  }
  assert.equal(hasFactoryChange(null, "T1-a"), false);
  assert.equal(hasFactoryChange("changes", "T1-a"), false);
});

test("the routes: signed in only; a mark is kept, shown with its change, listed, changed and cleared", async (t) => {
  const dir = tempDir(t);
  const folder = join(dir, "changes");
  const inbox = join(dir, "inbox");
  mkdirSync(folder);
  mkdirSync(inbox);
  writeFileSync(join(folder, "T1-a.diff"), SMALL);
  writeFileSync(join(folder, "T2-b.diff"), SMALL);
  const server = await startServer({
    dataDir: join(dir, "data"), port: 0, factoryChanges: folder, factoryInbox: inbox, now: () => AT,
  });
  t.after(async () => { await server.close(); });
  const put = (cookie: string | null, task: string, body: unknown, headers: Record<string, string> = H) =>
    fetch(`${server.url}/api/factory/changes/${task}/mark`, {
      method: "PUT", headers: cookie === null ? headers : { ...headers, cookie }, body: JSON.stringify(body),
    });

  const unsigned = await put(null, "T1-a", { mark: "looks-right" });
  assert.equal(unsigned.status, 401);
  await unsigned.text();
  const unsignedList = await fetch(`${server.url}/api/factory/changes`, { headers: H });
  assert.equal(unsignedList.status, 401);
  await unsignedList.text();
  assert.deepEqual(readdirSync(inbox), []);

  const cookie = await signIn(server.url, join(dir, "data"));
  const noHeader = await put(cookie, "T1-a", { mark: "looks-right" }, { "Content-Type": "application/json" });
  assert.notEqual(noHeader.status, 200);
  await noHeader.text();
  assert.deepEqual(readdirSync(inbox), []);

  const before = await (await fetch(`${server.url}/api/factory/changes/T1-a`, { headers: { ...H, cookie } })).json() as Record<string, unknown>;
  assert.deepEqual([before.mark, before.note, before.markedAt], [null, "", null]);

  const kept = await put(cookie, "T1-a", { mark: "looks-right", note: " fine " });
  assert.equal(kept.status, 200);
  assert.deepEqual(await kept.json(), { task: "T1-a", mark: "looks-right", note: "fine", markedAt: AT });
  assert.deepEqual(readdirSync(inbox), [MARKS_FILE]);

  const shown = await (await fetch(`${server.url}/api/factory/changes/T1-a`, { headers: { ...H, cookie } })).json() as Record<string, unknown>;
  assert.deepEqual(Object.keys(shown).sort(), ["diff", "mark", "markedAt", "note", "task", "tooLarge"]);
  assert.deepEqual([shown.mark, shown.note, shown.markedAt], ["looks-right", "fine", AT]);

  assert.equal((await put(cookie, "T2-b", { mark: "needs-a-reader" })).status, 200);
  const list = await fetch(`${server.url}/api/factory/changes`, { headers: { ...H, cookie } });
  assert.equal(list.status, 200);
  assert.deepEqual(await list.json(), {
    kept: true,
    marks: [
      { task: "T1-a", mark: "looks-right", note: "fine", markedAt: AT },
      { task: "T2-b", mark: "needs-a-reader", note: "", markedAt: AT },
    ],
  });

  const cleared = await put(cookie, "T1-a", { mark: null, note: "" });
  assert.deepEqual(await cleared.json(), { task: "T1-a", mark: null, note: "", markedAt: null });

  const refusals: [string, unknown, number][] = [
    ["T9-not-waiting", { mark: "looks-right" }, 404],
    ["..%2FT1-a", { mark: "looks-right" }, 404],
    ["%E0%A4%A", { mark: "looks-right" }, 404],
    ["T1-a", { mark: "approved" }, 400],
    ["T1-a", { mark: "looks-right", by: "me" }, 400],
    ["T1-a", { mark: "looks-right", note: "x".repeat(MAX_NOTE + 1) }, 400],
  ];
  for (const [task, body, status] of refusals) {
    const response = await put(cookie, task, body);
    assert.equal(response.status, status, task);
    const text = await response.text();
    assert.equal(text.includes(dir), false, "no path in an answer");
    const answer = JSON.parse(text) as Record<string, unknown>;
    assert.deepEqual(Object.keys(answer), ["error"]);
  }
  assert.deepEqual(readdirSync(inbox), [MARKS_FILE]);
  assert.deepEqual(readdirSync(folder).sort(), ["T1-a.diff", "T2-b.diff"]);
});

test("the routes say plainly when reviewing or keeping marks is not set up", async (t) => {
  const dir = tempDir(t);
  const folder = join(dir, "changes");
  mkdirSync(folder);
  writeFileSync(join(folder, "T1-a.diff"), SMALL);
  const noInbox = await startServer({ dataDir: join(dir, "data-a"), port: 0, factoryChanges: folder, factoryInbox: null });
  const noChanges = await startServer({ dataDir: join(dir, "data-b"), port: 0, factoryChanges: null, factoryInbox: null });
  t.after(async () => { await noInbox.close(); await noChanges.close(); });

  const cookieA = await signIn(noInbox.url, join(dir, "data-a"));
  const a = await fetch(`${noInbox.url}/api/factory/changes/T1-a/mark`, {
    method: "PUT", headers: { ...H, cookie: cookieA }, body: JSON.stringify({ mark: "looks-right" }),
  });
  assert.equal(a.status, 409);
  assert.deepEqual(await a.json(), { error: MARKS_UNSET });
  const listA = await fetch(`${noInbox.url}/api/factory/changes`, { headers: { ...H, cookie: cookieA } });
  assert.deepEqual(await listA.json(), { kept: false, marks: [] });
  const oneA = await (await fetch(`${noInbox.url}/api/factory/changes/T1-a`, { headers: { ...H, cookie: cookieA } })).json() as Record<string, unknown>;
  assert.deepEqual([oneA.mark, oneA.note, oneA.markedAt], [null, "", null]);

  const cookieB = await signIn(noChanges.url, join(dir, "data-b"));
  const b = await fetch(`${noChanges.url}/api/factory/changes/T1-a/mark`, {
    method: "PUT", headers: { ...H, cookie: cookieB }, body: JSON.stringify({ mark: "looks-right" }),
  });
  assert.equal(b.status, 409);
  assert.deepEqual(await b.json(), { error: "Reviewing changes is not set up." });
  const listB = await fetch(`${noChanges.url}/api/factory/changes`, { headers: { ...H, cookie: cookieB } });
  assert.equal(listB.status, 409);
  await listB.text();
});
