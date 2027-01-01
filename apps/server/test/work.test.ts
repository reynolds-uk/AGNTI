// All work in one list: waiting in line, pausing and going on with what was done, moving, pausing everything, and a job whose computer is gone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/http/server.ts";
import { startDoor } from "../../../packages/engines/src/ai-door/door.ts";
import { TOOLS } from "../../../packages/engines/src/ai-door/tools.ts";
import { WorkLine } from "../src/work/line.ts";
import { parseWork } from "../../../packages/shared/src/work-item.ts";
import type { WorkItem } from "../../../packages/shared/src/work-item.ts";
import { AI, KEY, MODEL, SPELT, buildingTool, codeHost } from "./adapters/building-kit.ts";

const SHOP = { "price.js": "module.exports = (n) => n;\n", "test.js": "require('node:assert').ok(require('./price.js')(2) > 0);\n" };
const open = { files: () => ["/usr/bin/env"], packages: () => ["/usr/bin/env"], checks: () => ["/usr/bin/env"] };
/** Writes one file, then waits for a word from the test, and then the other. Begun again, it says what it was told and what it found. */
const slow = (gate: string): string => `if (SAID.includes("Too many files")) { for (let i = 0; i < 120; i++) fs.writeFileSync("f" + i + ".txt", "x"); words("Many."); return; } fs.appendFileSync(${JSON.stringify(gate)} + ".asked", SAID + "\\n====\\n" + JSON.stringify(fs.readdirSync(".").sort()) + "\\n####\\n");
fs.writeFileSync("one.txt", "one\\n"); used("edit"); while (!fs.existsSync(${JSON.stringify(gate)})) await new Promise((ok) => setTimeout(ok, 20)); fs.writeFileSync("two.txt", "two\\n"); words("Both are there.");`;

async function kit() {
  const root = mkdtempSync(join(tmpdir(), "agnti-work-"));
  const gate = join(root, "go");
  mkdirSync(join(root, "bin"));
  buildingTool(join(root, "bin"), slow(gate));
  const token = "w".repeat(40);
  writeFileSync(join(root, "token"), token, { mode: 0o600 });
  let door = await startDoor({ token, tools: TOOLS, folders: [join(root, "bin"), "/usr/bin", "/bin"], walls: open });
  const host = await codeHost(SHOP);
  const box = { cookie: "", url: "" };
  const start = async () => {
    const s = await startServer({ dataDir: join(root, "data"), port: 0, codeHostApi: host.api, aiEnv: { AGNTI_AI_DOOR_URL: `http://127.0.0.1:${door.port}`, AGNTI_AI_DOOR_TOKEN_PATH: join(root, "token") } });
    box.url = s.url;
    await call("POST", "/api/session", { code: readFileSync(join(root, "data", "sign-in-code.txt"), "utf8").trim() });
    return s;
  };
  const call = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    const r = await fetch(box.url + path, { method, headers: { "Content-Type": "application/json", "X-AGNTI": "1", cookie: box.cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    box.cookie = r.headers.get("set-cookie")?.split(";")[0] ?? box.cookie;
    return { status: r.status, body: await r.json() };
  };
  const doorAgain = { stop: () => door.close(), start: async () => { door = await startDoor({ token, tools: TOOLS, port: door.port, folders: [join(root, "bin"), "/usr/bin", "/bin"], walls: open }); } };
  let s = await start();
  const project = (await call("POST", "/api/projects", { name: "Corner shop", life: "work" })).body.id as number;
  assert.equal((await call("PUT", `/api/ais/${AI}`, { model: MODEL })).status, 200);
  assert.equal((await call("PUT", "/api/building/key", { key: KEY })).status, 200);
  assert.equal((await call("PUT", `/api/building/code/${project}`, { repo: SPELT[1], checks: ["node test.js"] })).status, 200);
  const items = async (): Promise<WorkItem[]> => parseWork((await call("GET", "/api/work")).body)!.items;
  const it = async (id: string): Promise<WorkItem> => (await items()).find((i) => i.key === `change:${id}`)!;
  const until = async (what: () => Promise<boolean> | boolean): Promise<void> => { while (!await what()) await new Promise((ok) => setTimeout(ok, 30)); };
  const ask = async (words: string, from: string | null = null): Promise<string> => { const r = await call("POST", "/api/building", { ask: words, projectId: project, ai: AI, from }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body.made; };
  const act = (id: string, what: string, more: Record<string, unknown> = {}) => call("POST", "/api/work/do", { key: `change:${id}`, what, ...more });
  const change = async (id: string): Promise<any> => (await call("GET", `/api/building/${id}`)).body.change;
  /** The tool has been asked this many times and has written its first file. */
  const asked = (n: number) => until(() => existsSync(`${gate}.asked`) && readFileSync(`${gate}.asked`, "utf8").split("\n####\n").length > n);
  const told = (n: number): string => readFileSync(`${gate}.asked`, "utf8").split("\n####\n")[n]!;
  return { root, host, doorAgain, call, items, it, until, ask, act, change, asked, told, letGo: () => writeFileSync(gate, ""), again: async () => { await s.close(); s = await start(); }, close: async () => { await s.close(); await door.close(); host.close(); rmSync(root, { recursive: true, force: true }); } };
}

test("a second change waits its turn, can be moved up, and is made when the one before it is done", async () => {
  const k = await kit();
  try {
    const a = await k.ask("Make the first thing."), b = await k.ask("Make the second thing."), c = await k.ask("Make the third thing.");
    await k.asked(1);
    assert.deepEqual((await k.items()).map((i) => [i.title, i.state]).sort(), [["Make the first thing", "working"], ["Make the second thing", "next"], ["Make the third thing", "next"]]);
    assert.deepEqual((await k.it(a)).can, ["pause", "more", "stop"]);
    assert.equal((await k.it(c)).line, "One is before it.");
    const moved = await k.call("POST", "/api/work/move", { key: `change:${c}`, before: `change:${b}` });
    assert.equal(moved.status, 200);
    assert.deepEqual(moved.body.items.filter((i: WorkItem) => i.state === "next").map((i: WorkItem) => i.title), ["Make the third thing", "Make the second thing"]);
    assert.equal((await k.act(b, "stop")).status, 200);
    assert.deepEqual([(await k.it(b)).state, (await k.it(b)).line], ["stopped", "You stopped it."]);
    k.letGo();
    await k.until(async () => (await k.it(c)).state === "you");
    assert.equal((await k.it(a)).line, "Ready for you to look at.");
    assert.equal((await k.change(b)).state, "stopped", "one that was taken out of the line is not made");
  } finally { await k.close(); }
});

test("pausing a change keeps what was done, and it goes on from there, also after AGNTI was started again", async () => {
  const k = await kit();
  try {
    const id = await k.ask("Make two files.");
    await k.asked(1);
    assert.equal((await k.act(id, "pause")).status, 200);
    await k.until(async () => (await k.it(id)).state === "paused");
    let c = await k.change(id);
    assert.deepEqual([c.state, c.files, c.diff.files.map((f: any) => f.path), c.problem], ["paused", 1, ["one.txt"], null]);
    assert.equal((await k.it(id)).line, "Paused, with one file changed so far.");
    assert.equal((await k.call("POST", `/api/building/${id}/put-in`, {})).status, 409, "nothing half done is put in");
    await k.again();
    assert.equal((await k.it(id)).state, "paused");
    assert.equal((await k.act(id, "go")).status, 200);
    await k.asked(2);
    assert.match(k.told(1), /This was begun before and paused/);
    assert.match(k.told(1), /one\.txt/, "what was done is there");
    k.letGo();
    await k.until(async () => (await k.it(id)).state === "you");
    c = await k.change(id);
    assert.deepEqual([c.state, c.diff.files.map((f: any) => f.path), c.checks.length], ["ready", ["one.txt", "two.txt"], 1]);
  } finally { await k.close(); }
});

test("a pause that comes before the work has begun is not lost", async () => {
  const k = await kit();
  try {
    const id = await k.ask("Make two files.");
    assert.equal((await k.act(id, "pause")).status, 200);
    await k.until(async () => (await k.it(id)).state !== "working");
    assert.equal((await k.it(id)).state, "paused");
    k.letGo();
    await k.act(id, "go");
    await k.until(async () => (await k.it(id)).state === "you");
    assert.deepEqual((await k.change(id)).diff.files.map((f: any) => f.path), ["one.txt", "two.txt"]);
  } finally { await k.close(); }
});

test("more can be said while it works, and it goes on at once with both", async () => {
  const k = await kit();
  try {
    const id = await k.ask("Make two files.");
    await k.asked(1);
    assert.equal((await k.act(id, "more", { words: "" })).status, 400);
    assert.equal((await k.act(id, "more", { words: "And be quick." })).status, 200);
    await k.asked(2);
    assert.match(k.told(1), /Make two files\.\n\nThen: And be quick\./);
    k.letGo();
    await k.until(async () => (await k.it(id)).state === "you");
    assert.equal((await k.change(id)).ask, "Make two files.\n\nThen: And be quick.");
  } finally { await k.close(); }
});

test("an update of AGNTI does not stop a change: it goes on by itself, before the one that waits", async () => {
  const k = await kit();
  try {
    const a = await k.ask("Make two files."), b = await k.ask("Make the second thing.");
    await k.asked(1);
    await k.again();
    await k.asked(2);
    assert.deepEqual([(await k.it(a)).state, (await k.it(b)).state], ["working", "next"]);
    assert.match(k.told(1), /This was begun before and paused/);
    assert.match(k.told(1), /one\.txt/, "what was done is there");
    k.letGo();
    await k.until(async () => (await k.items()).every((i) => i.state === "you"));
    assert.deepEqual((await k.change(a)).diff.files.map((f: any) => f.path), ["one.txt", "two.txt"]);
  } finally { await k.close(); }
});

test("one the owner stopped stays stopped, also when AGNTI is started again right after", async () => {
  const k = await kit();
  try {
    const id = await k.ask("Make two files.");
    await k.asked(1);
    await k.act(id, "stop");
    await k.again();
    await k.until(async () => (await k.it(id)).state !== "working");
    assert.equal((await k.it(id)).state, "stopped");
    k.letGo();
  } finally { await k.close(); }
});

test("pausing everything rests what is being made and starts nothing, and letting go takes it all up again", async () => {
  const k = await kit();
  try {
    const a = await k.ask("Make the first thing."), b = await k.ask("Make the second thing.");
    await k.asked(1);
    const held = await k.call("POST", "/api/work/hold", { held: true });
    assert.equal(typeof held.body.held, "string");
    await k.until(async () => (await k.it(a)).state === "paused");
    assert.deepEqual([(await k.it(b)).state, (await k.it(b)).line], ["next", "Everything is paused."]);
    await k.again();
    assert.equal((await k.it(b)).state, "next", "it is still paused after a restart");
    const c = await k.ask("Make the third thing.");
    assert.equal((await k.it(c)).state, "next");
    k.letGo();
    assert.equal((await k.call("POST", "/api/work/hold", { held: false })).body.held, null);
    await k.until(async () => (await k.items()).every((i) => i.state === "you"));
    assert.deepEqual((await k.change(a)).diff.files.map((f: any) => f.path), ["one.txt", "two.txt"]);
  } finally { await k.close(); }
});

test("one the owner paused alone stays paused when everything goes on; stopping, doing again and putting away do what they say", async () => {
  const k = await kit();
  try {
    const id = await k.ask("Make two files.");
    await k.asked(1);
    await k.act(id, "pause");
    await k.until(async () => (await k.it(id)).state === "paused");
    await k.call("POST", "/api/work/hold", { held: true });
    await k.call("POST", "/api/work/hold", { held: false });
    assert.equal((await k.it(id)).state, "paused");
    assert.equal((await k.act(id, "now")).status, 409, "what does not fit is not done");
    await k.act(id, "go");
    await k.asked(2);
    await k.act(id, "stop");
    assert.equal((await k.it(id)).state, "stopped");
    k.letGo();
    assert.equal((await k.act(id, "again")).status, 200);
    assert.equal(await k.it(id), undefined, "the one that is done again does not stand there twice");
    await k.until(async () => (await k.items()).some((i) => i.state === "you"));
    const [now] = await k.items();
    assert.deepEqual([now!.title, now!.can], ["Make two files", ["away"]]);
    assert.equal((await k.call("POST", "/api/work/do", { key: now!.key, what: "away" })).status, 200);
    assert.deepEqual(await k.items(), []);
  } finally { await k.close(); }
});

test("a job whose computer is gone says so, and can be let go", async () => {
  const k = await kit();
  try {
    const db = new DatabaseSync(join(k.root, "data", "record.sqlite"));
    db.prepare("INSERT INTO jobs (id, title, lane, status, ask, budget_pence, created_at, started_at) VALUES ('j1', 'What do names cost?', 'research', 'stopping', 'x', 0, '2026-12-29T11:00:00.000Z', '2026-12-29T11:00:00.000Z')").run();
    db.prepare("INSERT INTO jobs (id, title, lane, status, ask, budget_pence, created_at, started_at) VALUES ('j2', 'One that may spend', 'research', 'running', 'x', 200, '2026-12-29T11:00:00.000Z', '2026-12-29T11:00:00.000Z')").run();
    db.close();
    const [one, two] = ["job:j1", "job:j2"].map((key) => async () => (await k.items()).find((i) => i.key === key)!);
    assert.deepEqual([(await one!()).state, (await one!()).bad, (await one!()).can], ["you", true, ["away"]]);
    assert.deepEqual((await two!()).can, [], "what it spent is not known yet");
    assert.equal((await k.call("POST", "/api/work/do", { key: "job:j1", what: "away" })).status, 200);
    assert.deepEqual([(await one!()).state, (await one!()).line], ["stopped", "Its computer did not answer, so it was let go."]);
    await k.call("POST", "/api/work/do", { key: "job:j1", what: "away" });
    assert.equal(await one!(), undefined);
  } finally { await k.close(); }
});

test("a change that goes on from another keeps it, also when it is paused before it began or the other is thrown away", async () => {
  const k = await kit();
  try {
    k.letGo();
    const a = await k.ask("Make two files.");
    await k.until(async () => (await k.it(a)).state === "you");
    const b = await k.ask("Now more.", a);
    await k.act(b, "more", { words: "And quickly." });
    await k.act(b, "pause");
    await k.until(async () => (await k.it(b)).state !== "working" && (await k.it(b)).state !== "next");
    if ((await k.it(b)).state === "paused") await k.act(b, "go");
    await k.until(async () => (await k.it(b)).state === "you");
    assert.equal((await k.change(b)).state, "nothing", "it has all of the first, so there was nothing more to do");
    await k.call("POST", "/api/work/hold", { held: true });
    const c = await k.ask("Now more still.", a);
    await k.act(a, "away");
    await k.call("POST", "/api/work/hold", { held: false });
    await k.until(async () => (await k.it(c)).state === "you");
    assert.equal((await k.change(c)).state, "nothing");
    assert.equal((await k.act(c, "again")).status, 409, "what it went on from is gone, and that is said");
  } finally { await k.close(); }
});

test("one that goes on from another is never made without it: not when its own work can't be taken, and not when the other is gone", async () => {
  const k = await kit();
  try {
    k.letGo();
    const a = await k.ask("Make two files.");
    await k.until(async () => (await k.it(a)).state === "you");
    const b = await k.ask("Too many files.", a);
    await k.until(async () => (await k.it(b)).state !== "working" && (await k.it(b)).state !== "next");
    const kept = JSON.parse(readFileSync(join(k.root, "data", "building", `${b}.json`), "utf8"));
    assert.deepEqual([kept.state, kept.files.map((f: any) => f.path)], ["failed", ["one.txt", "two.txt"]]);
    // As a version of AGNTI before this one left it, cut off halfway.
    const file = join(k.root, "data", "building", `${b}.json`);
    writeFileSync(file, JSON.stringify({ ...kept, state: "working", commit: null, files: [], ask: "Go on.", problem: null }), { mode: 0o600 });
    await k.again();
    assert.equal((await k.it(b)).state, "paused");
    await k.act(a, "away");
    await k.act(b, "go");
    await k.until(async () => (await k.it(b)).state === "you");
    assert.match((await k.it(b)).line, /goes on from is gone/);
  } finally { await k.close(); }
});

test("one that waits is not lost when the part that builds is away for a while", async () => {
  const k = await kit();
  try {
    await k.call("POST", "/api/work/hold", { held: true });
    const id = await k.ask("Make two files.");
    await k.doorAgain.stop();
    await k.call("POST", "/api/work/hold", { held: false });
    await k.until(async () => (await k.it(id)).line === "The part of AGNTI that talks to your subscriptions is not running.");
    assert.equal((await k.it(id)).state, "next");
    await k.doorAgain.start();
    k.letGo();
    await k.until(async () => (await k.it(id)).state === "you");
    assert.equal((await k.change(id)).state, "ready");
  } finally { await k.close(); }
});

test("one that is being made when the part that builds is started again is made anew, once by itself", async () => {
  const k = await kit();
  try {
    const id = await k.ask("Make two files.");
    await k.asked(1);
    await k.doorAgain.stop();
    await k.until(async () => (await k.it(id)).state !== "working");
    assert.equal((await k.it(id)).state, "next", (await k.it(id)).line);
    await k.doorAgain.start();
    await k.until(async () => (await k.it(id)).state === "working");
    await k.asked(2);
    await k.doorAgain.stop();
    await k.until(async () => (await k.it(id)).state !== "working");
    assert.deepEqual([(await k.it(id)).state, (await k.it(id)).can.includes("again")], ["you", true], "it may be the change itself that brings that part down");
    await k.doorAgain.start();
  } finally { await k.close(); }
});

test("going on before it has come to rest takes it up again, and pressing twice does it again once", async () => {
  const k = await kit();
  try {
    const id = await k.ask("Make two files.");
    await k.asked(1);
    await Promise.all([k.call("POST", "/api/work/hold", { held: true }), k.call("POST", "/api/work/hold", { held: false })]);
    await k.until(async () => ["working", "paused"].includes((await k.it(id)).state) && (await k.it(id)).line !== "Coming to rest.");
    assert.equal((await k.it(id)).state, "working");
    await k.act(id, "stop");
    const both = await Promise.all([k.call("POST", `/api/building/${id}/again`, {}), k.call("POST", `/api/building/${id}/again`, {})]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 201]);
    assert.equal((await k.items()).length, 1);
  } finally { await k.close(); }
});

test("the line keeps its order and what was put away, and takes nothing it does not know", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-line-"));
  try {
    const l = new WorkLine(dir);
    l.add("change:a"); l.add("standing:1"); l.add("change:b"); l.add("change:a");
    assert.equal(l.move("change:b", "change:a"), true);
    assert.equal(l.move("change:c", null), false);
    l.away("job:1"); l.hold("2026-12-30T10:00:00.000Z");
    const again = new WorkLine(dir);
    assert.deepEqual([again.waiting, again.first("change"), again.isAway("job:1"), again.held], [["change:b", "change:a", "standing:1"], "change:b", true, "2026-12-30T10:00:00.000Z"]);
    writeFileSync(join(dir, "work", "line.json"), '{"order":["../x",5,"change:z"],"away":"no","held":"never"}', { mode: 0o600 });
    const odd = new WorkLine(dir);
    assert.deepEqual([odd.waiting, odd.isAway("job:1"), odd.held], [["change:z"], false, null]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// Fault: a comparison with none of its answers chosen stood in "For you" for good, and counted there. So did one that was stopped, with "2 answers to choose from".
test("a comparison waits for the owner until they choose, and none of them is a choice", async () => {
  const root = mkdtempSync(join(tmpdir(), "agnti-work-none-")), data = join(root, "data");
  mkdirSync(join(data, "ais"), { recursive: true, mode: 0o700 });
  const answer = (name: string) => ({ ai: name, model: null, name, state: "done", text: "Yes.", problem: null, ms: 900 });
  const cut = (name: string) => ({ ...answer(name), state: "failed", text: "", problem: "Stopped.", ms: null });
  const one = (id: string, pick: number | string | null) => ({ id: id.repeat(16), task: `Task ${id}`, at: "2026-12-30T10:00:00.000Z", answers: [answer("One"), answer("Two")], best: null, pick });
  writeFileSync(join(data, "ais", "compared.json"), JSON.stringify({ version: 1, all: [one("a", "none"), one("b", 1), one("c", null), { ...one("d", null), answers: [cut("One"), cut("Two")] }, { ...one("e", null), answers: [answer("One"), { ...cut("Two"), problem: "It is off." }] }] }), { mode: 0o600 });
  const s = await startServer({ dataDir: data, port: 0 });
  try {
    const headers = { "Content-Type": "application/json", "X-AGNTI": "1" };
    const signed = await fetch(`${s.url}/api/session`, { method: "POST", headers, body: JSON.stringify({ code: readFileSync(join(data, "sign-in-code.txt"), "utf8").trim() }) });
    const r = await fetch(`${s.url}/api/work`, { headers: { ...headers, cookie: signed.headers.get("set-cookie")!.split(";")[0]! } });
    const seen = parseWork(await r.json())!.items.map((i) => [i.title, i.state, i.line]).sort();
    assert.deepEqual(seen, [["Task a", "done", "You chose none of them."], ["Task b", "done", "You chose Two."], ["Task c", "you", "2 answers to choose from."], ["Task d", "done", "Stopped."], ["Task e", "done", "Only one of them gave an answer."]]);
  } finally { await s.close(); rmSync(root, { recursive: true, force: true }); }
});
