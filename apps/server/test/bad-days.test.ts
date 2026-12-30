// What comes up when AGNTI runs for months: a disk that fills up, a record that another program holds, and two started on one folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { startServer } from "../src/http/server.ts";
import { dbWords } from "../src/record/db-words.ts";
import { RecordStore } from "../src/record/record.ts";
import { answerTurn, createChatState } from "../src/chat/route.ts";
import type { Answerer } from "../src/ais/answerer.ts";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const temp = (): { dir: string; done: () => void } => { const dir = mkdtempSync(join(tmpdir(), "agnti-bad-days-")); return { dir, done: () => rmSync(dir, { recursive: true, force: true }) }; };
const BUSY = "Your record is busy. Try again in a moment.";

/** AGNTI as it is started for good, on a data folder. */
function main(data: string, more: Record<string, string> = {}) {
  const child = spawn(process.execPath, [MAIN], { env: { PATH: process.env.PATH ?? "", AGNTI_DATA_DIR: data, AGNTI_PORT: "0", ...more }, stdio: ["ignore", "pipe", "pipe"] });
  let said = "";
  child.stdout.on("data", (d: Buffer) => { said += d.toString(); });
  child.stderr.on("data", (d: Buffer) => { said += d.toString(); });
  const ended = new Promise<number | null>((ok) => { child.on("exit", (code) => ok(code)); });
  const until = async (re: RegExp): Promise<string> => { for (;;) { const m = re.exec(said); if (m) return m[1] ?? m[0]; if (child.exitCode !== null) throw new Error(`it ended first: ${said}`); await new Promise((ok) => setTimeout(ok, 10)); } };
  return { child, ended, until, said: () => said, stop: async () => { child.kill("SIGKILL"); await ended; } };
}

test("a disk with no room, or one that can't be written, is said in plain words wherever it is met", () => {
  const node = (code: string): Error => Object.assign(new Error(`${code}: write '/private/place'`), { code });
  assert.deepEqual([dbWords(node("ENOSPC"))?.status, dbWords(node("EDQUOT"))?.status], [507, 507]);
  assert.match(dbWords(node("EROFS"))!.error, /can't write in its data folder/);
  assert.doesNotMatch(dbWords(node("EACCES"))!.error, /private/);
  assert.equal(dbWords(node("ENOENT")), null);
  const { dir, done } = temp(), file = join(dir, "a.sqlite");
  new DatabaseSync(file).exec("CREATE TABLE a (x TEXT)");
  const db = new DatabaseSync(file, { readOnly: true });
  let e: unknown;
  try { db.exec("INSERT INTO a VALUES ('x')"); } catch (x) { e = x; }
  assert.match(dbWords(e)!.error, /can't write in its data folder/);
  db.close(); done();
});

test("a private file that finds no room to its end is not put in the place of the old one", { skip: process.platform !== "linux" }, () => {
  const { dir, done } = temp(), store = fileURLToPath(new URL("../src/ais/store.ts", import.meta.url)), file = join(dir, "sub", "list.json");
  // The shell allows a file 8 blocks. The first write then stops short without an error, as it does on a disk that is nearly full.
  const run = (words: number) => spawnSync("sh", ["-c", `ulimit -f 8; exec "$0" --input-type=module -e "$1"`, process.execPath, `
    const { writePrivate } = await import(${JSON.stringify(store)});
    try { writePrivate(${JSON.stringify(file)}, "x".repeat(${words})); console.log("written"); } catch (e) { console.log(e.code); }`], { encoding: "utf8" });
  assert.match(run(100).stdout, /written/);
  assert.match(run(200_000).stdout, /EFBIG|ENOSPC/);
  assert.equal(readFileSync(file, "utf8"), "x".repeat(100));
  assert.deepEqual(readdirSync(join(dir, "sub")), ["list.json"]);
  done();
});

test("while another program holds the record, the owner is told so, AGNTI goes on, and does its own work when the record is free", async () => {
  const { dir, done } = temp(), lines: string[] = [], error = console.error;
  console.error = (...a: unknown[]) => { lines.push(a.map(String).join(" ")); };
  process.env.AGNTI_MODEL = "small"; process.env.AGNTI_MODEL_URL = "http://127.0.0.1:9";
  const s = await startServer({ dataDir: join(dir, "data"), port: 0, aiEnv: {}, scheduleEveryMs: 10 });
  delete process.env.AGNTI_MODEL; delete process.env.AGNTI_MODEL_URL;
  const other = new DatabaseSync(join(dir, "data", "record.sqlite"));
  try {
    const r = await fetch(`${s.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: readFileSync(join(dir, "data", "sign-in-code.txt"), "utf8") }) });
    const cookie = r.headers.get("set-cookie")!.split(";")[0]!;
    const post = (path: string, body: unknown) => fetch(`${s.url}${path}`, { method: "POST", headers: { ...H, cookie }, body: JSON.stringify(body) });
    // A job whose next time was worked out while the clock was wrong. That is mended every minute, and writes.
    s.store.db.prepare("INSERT INTO standing_jobs (title, ask, web, every, hour, minute, ai, ai_name, chat_id, next_run_at, created_at) VALUES ('a', 'a', 0, 'day', 7, 0, 'local', 'Local AI', 'standing-a', '2099-01-01T00:00:00.000Z', '2026-12-29T09:00:00.000Z')").run();
    s.store.db.exec("PRAGMA busy_timeout = 0");
    other.exec("BEGIN EXCLUSIVE");
    s.store.db.exec("UPDATE standing_jobs SET next_run_at = next_run_at WHERE 0");
  } catch (e) { assert.match(String(e), /locked/); }
  try {
    lines.length = 0;
    while (!lines.some((l) => l.startsWith("The standing jobs"))) await new Promise((ok) => setTimeout(ok, 5));
    assert.ok(lines.includes(`The standing jobs could not be looked at, and is tried again: ${BUSY}`), lines.join("\n"));
    assert.throws(() => s.expireNow(), /locked/);
    assert.equal((await fetch(`${s.url}/api/health`)).status, 200);
    other.exec("ROLLBACK");
    const next = (): string => (s.store.db.prepare("SELECT next_run_at n FROM standing_jobs").get() as { n: string }).n;
    while (next().startsWith("2099")) await new Promise((ok) => setTimeout(ok, 5));
  } finally { console.error = error; other.close(); await s.close(); done(); }
});

test("a question that can't be kept is not asked, and an answer that can't be kept says why", async () => {
  const { dir, done } = temp(), file = join(dir, "record.sqlite"), store = new RecordStore({ path: file }), chat = createChatState({}), error = console.error, lines: string[] = [];
  store.db.exec("PRAGMA busy_timeout = 0");
  const other = new DatabaseSync(file);
  let asked = 0;
  const by: Answerer = { id: "tool:strong", name: "Strong AI", outside: true, notes: false, model: "big", pictures: false, words: () => "Strong AI says no.", async *stream() { asked++; yield "It is quiet."; other.exec("BEGIN EXCLUSIVE"); } };
  const ask = (emit: (e: unknown) => void) => answerTurn(chat, store, by, { question: "How are we?", conversationId: "a", place: null, instead: null, files: [], lane: "running" }, emit);
  console.error = (...a: unknown[]) => { lines.push(a.map(String).join(" ")); };
  try {
    other.exec("BEGIN EXCLUSIVE");
    await assert.rejects(ask(() => {}), /locked/);
    assert.deepEqual([asked, chat.running], [0, undefined]);
    other.exec("ROLLBACK");
    const events: any[] = [];
    const end = await ask((e) => events.push(e));
    assert.deepEqual(end === "full" ? end : [end.state, end.problem, events.at(-1).message], ["failed", BUSY, BUSY]);
    assert.deepEqual(lines, [`an answer could not be kept: ${BUSY}`]);
    other.exec("ROLLBACK");
  } finally { console.error = error; other.close(); store.close(); done(); }
});

test("the owner who asks while the record is held is told that it is busy", async () => {
  const { dir, done } = temp(), error = console.error;
  const ai = createServer((_, r) => { r.end(); });
  await new Promise<void>((ok) => { ai.listen(0, "127.0.0.1", ok); });
  process.env.AGNTI_MODEL = "small"; process.env.AGNTI_MODEL_URL = `http://127.0.0.1:${(ai.address() as AddressInfo).port}`;
  const s = await startServer({ dataDir: join(dir, "data"), port: 0, aiEnv: {} });
  delete process.env.AGNTI_MODEL; delete process.env.AGNTI_MODEL_URL;
  const other = new DatabaseSync(join(dir, "data", "record.sqlite")), lines: string[] = [];
  console.error = (...a: unknown[]) => { lines.push(a.map(String).join(" ")); };
  try {
    const r = await fetch(`${s.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: readFileSync(join(dir, "data", "sign-in-code.txt"), "utf8") }) });
    s.store.db.exec("PRAGMA busy_timeout = 0");
    other.exec("BEGIN EXCLUSIVE");
    const a = await fetch(`${s.url}/api/chat`, { method: "POST", headers: { ...H, cookie: r.headers.get("set-cookie")!.split(";")[0]! }, body: JSON.stringify({ question: "How are we?", conversationId: "a" }) });
    assert.deepEqual([a.status, await a.json()], [503, { error: BUSY }]);
    assert.deepEqual(lines, [BUSY], "one line in the log, and no program's own words");
  } finally { console.error = error; other.close(); ai.close(); await s.close(); done(); }
});

test("a second AGNTI on the same folder does not start, and the first one keeps what it is writing", { timeout: 60_000 }, async () => {
  const { dir, done } = temp(), data = join(dir, "data"), one = main(data);
  try {
    await one.until(/running at (\S+)/);
    const db = new DatabaseSync(join(data, "record.sqlite"));
    db.exec("INSERT INTO chats VALUES ('a', 'a', '2026', '2026'); INSERT INTO chat_turns (chat_id, asked, state, ai, ai_name, ai_notes, asked_at) VALUES ('a', 'a', 'writing', 'local', '', 1, '2026')");
    const two = main(data);
    assert.equal(await two.ended, 1);
    assert.match(two.said(), /^AGNTI is running already on this data folder\. Stop that one first/);
    assert.equal((db.prepare("SELECT state FROM chat_turns").get() as { state: string }).state, "writing");
    db.close();
    await one.stop();
    const again = main(data);
    await again.until(/running at (\S+)/);
    await again.stop();
  } finally { await one.stop(); done(); }
});

test("a damaged record is said to be one, with what to do", { timeout: 60_000 }, async () => {
  const { dir, done } = temp(), data = join(dir, "data");
  mkdirSync(data); writeFileSync(join(data, "record.sqlite"), "these are words and no record ".repeat(200));
  const it = main(data, { SOME_KEY: "1" });
  assert.equal(await it.ended, 1);
  assert.match(it.said(), /Your record cannot be read: file is not a database\. Put your newest backup in its place/);
  const db = new DatabaseSync(join(data, "newer.sqlite")); db.exec("PRAGMA user_version = 91; CREATE TABLE a (x)"); db.close();
  rmSync(join(data, "record.sqlite")); writeFileSync(join(data, "record.sqlite"), readFileSync(join(data, "newer.sqlite")));
  const newer = main(data, { SOME_KEY: "1" });
  assert.equal(await newer.ended, 1);
  assert.match(newer.said(), /made by a newer AGNTI \(schema 91; this one knows \d+\)/, "a switch in the surroundings that is set to 1 does not blot out the numbers");
  done();
});

test("what the log says after the start has its day and time", { timeout: 60_000 }, async () => {
  const { dir, done } = temp(), data = join(dir, "data"), it = main(data);
  try {
    const url = await it.until(/running at (\S+)/);
    await it.until(/Settings: /);
    const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: readFileSync(join(data, "sign-in-code.txt"), "utf8") }) });
    await fetch(`${url}/api/feedback`, { method: "POST", headers: { ...H, cookie: r.headers.get("set-cookie")!.split(";")[0]! }, body: JSON.stringify({ kind: "answer", note: "No." }) });
    await it.until(/^\d{4}-\d\d-\d\d \d\d:\d\d feedback: 1 open$/m);
  } finally { await it.stop(); done(); }
});
