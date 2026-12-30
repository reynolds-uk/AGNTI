// Conversations are kept: what is kept, who may read it again, and how it goes away.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore, startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { Conversations, earlierFor, MAX_ANSWER, MAX_TURNS, mayRead, titleOf, withoutNumbers } from "../src/chat/conversations.ts";
import type { TurnBy } from "../src/chat/conversations.ts";
import { stripInvalid } from "../src/chat/citations.ts";
import { exportAll } from "../src/record/export-all.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const LOCAL: TurnBy = { id: "local", name: "Local AI", model: "small", notes: true };
const OTHER: TurnBy = { id: "tool:first", name: "First", model: null, notes: false };

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}
const line = (text: string): string => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;

interface Asked { messages: { role: string; content: string }[] }
async function model(answer: (body: Asked, res: ServerResponse) => void | Promise<void>) {
  const seen: Asked[] = [];
  const server = createServer((req: IncomingMessage, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Asked;
      seen.push(body);
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      void answer(body, res);
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const at = server.address() as { port: number };
  return { seen, url: `http://127.0.0.1:${at.port}`, close: () => { server.close(); server.closeAllConnections(); } };
}

async function app(url: string) {
  const root = mkdtempSync(join(tmpdir(), "agnti-chats-"));
  const data = join(root, "data");
  const keep = { m: process.env.AGNTI_MODEL, u: process.env.AGNTI_MODEL_URL };
  process.env.AGNTI_MODEL = "small";
  process.env.AGNTI_MODEL_URL = url;
  const open: Running[] = [];
  const start = async () => {
    const running = await startServer({ dataDir: data, port: 0 });
    open.push(running);
    const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
    const res = await fetch(`${running.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
    const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
    const call = async (method: string, path: string, body?: unknown) => {
      const r = await fetch(`${running.url}${path}`, { method, headers: { ...H, cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const text = await r.text();
      return { status: r.status, text, body: text.startsWith("{") && !text.trim().includes("\n") ? JSON.parse(text) : null };
    };
    const ask = async (question: string, conversationId = "one", more: Record<string, unknown> = {}) => {
      const r = await call("POST", "/api/chat", { question, conversationId, ...more });
      return r.text.trim().split("\n").map((l) => JSON.parse(l));
    };
    const stop = async () => { open.splice(open.indexOf(running), 1); await running.close(); };
    return { running, cookie, call, ask, stop };
  };
  return {
    start, data,
    done: async () => {
      for (const r of open) await r.close();
      if (keep.m === undefined) delete process.env.AGNTI_MODEL; else process.env.AGNTI_MODEL = keep.m;
      if (keep.u === undefined) delete process.env.AGNTI_MODEL_URL; else process.env.AGNTI_MODEL_URL = keep.u;
      rmSync(root, { recursive: true, force: true });
    },
  };
}
const says = (words: string) => (_: Asked, res: ServerResponse) => { res.end(`${line(words)}data: [DONE]\n\n`); };

test("a conversation is kept, listed, opened on another sign-in and after a restart, and goes on from there", async () => {
  const m = await model(says("Cedar, **not** pine [1]. See [9]."));
  const a = await app(m.url);
  try {
    const s = await a.start();
    await s.call("POST", "/api/records", { kind: "decision", text: "The roof is cedar." });
    const events = await s.ask("What wood is the roof?");
    assert.equal(events[0].type, "turn");
    assert.equal(events[0].unseen, false);
    assert.equal(events[1].type, "sources");
    await s.stop();

    const again = await a.start();
    const list = (await again.call("GET", "/api/chats")).body;
    assert.equal(list.more, false);
    assert.deepEqual(list.chats.map((c: { id: string; title: string; turns: number }) => [c.id, c.title, c.turns]), [["one", "What wood is the roof?", 1]]);
    const { body } = await again.call("GET", "/api/chats/one");
    assert.equal(body.turns.length, 1);
    const [turn] = body.turns;
    assert.equal(turn.id, events[0].id);
    assert.equal(turn.state, "done");
    assert.equal(turn.answer, "Cedar, **not** pine [1]. See.", "a number nobody offered is not kept");
    assert.deepEqual(turn.used, [1]);
    assert.equal(turn.sources[0].text, "The roof is cedar.");
    assert.equal(turn.by, undefined);

    m.seen.length = 0;
    await again.ask("And the door?");
    assert.deepEqual(m.seen[0].messages.slice(1, 3), [
      { role: "user", content: "What wood is the roof?" }, { role: "assistant", content: "Cedar, **not** pine. See." },
    ]);
  } finally { await a.done(); m.close(); }
});

test("an answer goes on when the app that asked is closed, can be read meanwhile, and stops when it is told to", async () => {
  let go!: () => void;
  const gate = new Promise<void>((ok) => { go = ok; });
  let cut = 0;
  const m = await model(async (body, res) => {
    res.on("close", () => { if (!res.writableEnded) cut++; });
    res.write(line("First half. "));
    if (body.messages.at(-1)!.content.includes("never")) return;
    await gate;
    res.end(`${line("Second half.")}data: [DONE]\n\n`);
  });
  const a = await app(m.url);
  try {
    const s = await a.start();
    const gone = new AbortController();
    const res = await fetch(`${s.running.url}/api/chat`, { method: "POST", headers: { ...H, cookie: s.cookie }, body: JSON.stringify({ question: "Long one", conversationId: "one" }), signal: gone.signal });
    const reader = res.body!.getReader();
    let got = "";
    while (!got.includes("First half")) got += new TextDecoder().decode((await reader.read()).value);
    gone.abort();
    const half = (await s.call("GET", "/api/chats/one")).body.turns[0];
    assert.equal(half.state, "writing");
    assert.equal(half.answer, "First half. ");
    assert.equal((await s.ask("Another"))[0].kind, "busy");
    go();
    let turn = half;
    while (turn.state === "writing") turn = (await s.call("GET", "/api/chats/one")).body.turns[0];
    assert.equal(turn.state, "done");
    assert.equal(turn.answer, "First half. Second half.");
    assert.equal(cut, 0);

    const asking = s.ask("This never ends", "two");
    let text = "";
    while (text === "") text = (await s.call("GET", "/api/chats/two")).body?.turns[0]?.answer ?? "";
    assert.deepEqual((await s.call("POST", "/api/chat/stop", { conversationId: "one" })).body, { stopped: false });
    assert.deepEqual((await s.call("POST", "/api/chat/stop", { conversationId: "two" })).body, { stopped: true });
    assert.equal((await asking).at(-1).type, "done");
    const stopped = (await s.call("GET", "/api/chats/two")).body.turns[0];
    assert.equal(stopped.state, "stopped");
    assert.equal(stopped.answer, "First half. ");
  } finally { go(); await a.done(); m.close(); }
});

test("an answer cut off by a restart says so, and a new try takes its place", async () => {
  const m = await model(says("Here it is."));
  const a = await app(m.url);
  try {
    const s = await a.start();
    await s.ask("Same words");
    const kept = new Conversations(s.running.store);
    const id = kept.ask("one", "Next words", LOCAL, null, [], null)!;
    await s.stop();
    const again = await a.start();
    const cut = (await again.call("GET", "/api/chats/one")).body.turns[1];
    assert.equal(cut.state, "failed");
    assert.match(cut.problem, /restarted/);
    await again.ask("Next words", "one", { instead: id });
    const turns = (await again.call("GET", "/api/chats/one")).body.turns;
    assert.deepEqual(turns.map((t: { asked: string; state: string }) => [t.asked, t.state]), [["Same words", "done"], ["Next words", "done"]]);
    // Only the last turn, with the same words, gives way.
    await again.ask("Next words", "one", { instead: turns[0].id });
    await again.ask("Other words", "one", { instead: turns[1].id });
    assert.equal((await again.call("GET", "/api/chats/one")).body.turns.length, 4);
    assert.equal((await again.call("POST", "/api/chat", { question: "x", conversationId: "one", instead: "1" })).status, 400);
  } finally { await a.done(); m.close(); }
});

test("a conversation is found, named and deleted, and its words leave the file", async () => {
  const m = await model(says("Marmalade is made of oranges."));
  const a = await app(m.url);
  try {
    const s = await a.start();
    await s.ask("Quixotic breakfast?", "one");
    await s.ask("100% sure_thing?", "two");
    const found = async (q: string) => (await s.call("GET", `/api/chats?q=${encodeURIComponent(q)}`)).body.chats.map((c: { id: string }) => c.id).sort();
    assert.deepEqual(await found("QUIXOTIC"), ["one"]);
    assert.deepEqual(await found("oranges"), ["one", "two"]);
    assert.deepEqual(await found("%"), ["two"]);
    assert.deepEqual(await found("e_t"), ["two"]);
    assert.deepEqual(await found("nowhere"), []);
    assert.match((await s.call("GET", "/api/chats?q=oranges")).body.chats[0].found, /made of oranges/);
    assert.equal((await s.call("GET", `/api/chats?q=${"x".repeat(201)}`)).status, 400);
    assert.equal((await s.call("GET", "/api/chats?before=soon")).status, 400);

    assert.equal((await s.call("POST", "/api/chats/one/name", { title: "  Break\nfast  " })).body.title, "Break fast");
    assert.equal((await s.call("POST", "/api/chats/one/name", { title: " " })).status, 400);
    assert.equal((await s.call("POST", "/api/chats/none/name", { title: "x" })).status, 404);
    assert.equal((await s.call("DELETE", "/api/chats/one", {})).body.deleted, true);
    assert.equal((await s.call("DELETE", "/api/chats/one", {})).status, 404);
    assert.equal((await s.call("GET", "/api/chats/one")).status, 404);
    for (const file of ["record.sqlite", "record.sqlite-wal"]) assert.equal(readFileSync(join(a.data, file)).includes("Quixotic"), false, file);
  } finally { await a.done(); m.close(); }
});

test("a turn built from a note that was made confidential or taken back is shown to no AI again, and the app is told", async () => {
  const m = await model(says("Purple, by the kettle [1]."));
  const a = await app(m.url);
  try {
    const s = await a.start();
    const { body } = await s.call("POST", "/api/records", { kind: "note", text: "The boathouse key is purple." });
    await s.ask("What colour is the boathouse key?");
    const old = s.running.store.get(body.item.id)!;
    s.running.store.supersede(old.id, { kind: "note", text: old.text, origin: "said", sourceId: old.source.id, confidential: true });
    m.seen.length = 0;
    await s.ask("And what else?");
    assert.doesNotMatch(JSON.stringify(m.seen), /urple/);
    // The second question was asked after the note was closed, so it never had the first in view.
    assert.deepEqual((await s.call("GET", "/api/chats/one")).body.turns.map((t: { closed?: boolean }) => t.closed), [true, undefined]);

    const second = await s.call("POST", "/api/records", { kind: "note", text: "The lantern is on the third shelf." });
    await s.ask("Where is the lantern?", "two");
    await s.call("POST", `/api/records/${second.body.item.id}/undo`);
    m.seen.length = 0;
    await s.ask("Which one again?", "two");
    assert.equal(m.seen[0].messages.length, 2);
  } finally { await a.done(); m.close(); }
});

test("a secret repeated by a later answer goes nowhere once its note is closed", async () => {
  const m = await model((body, res) => says(!JSON.stringify(body).includes("urple") ? "I cannot say." : body.messages.length > 2 ? "As I said, the key is purple." : "It is purple [1].")(body, res));
  const a = await app(m.url);
  try {
    const s = await a.start();
    const { body } = await s.call("POST", "/api/records", { kind: "note", text: "The boathouse key is purple." });
    await s.ask("What colour is the boathouse key?");
    await s.ask("Once more, differently");
    const old = s.running.store.get(body.item.id)!;
    assert.equal((await s.call("GET", "/api/chats/one")).body.turns.some((t: { closed?: boolean }) => t.closed), false);
    s.running.store.supersede(old.id, { kind: "note", text: old.text, origin: "said", sourceId: old.source.id, confidential: true });
    const both = (await s.call("GET", "/api/chats/one")).body.turns;
    assert.deepEqual(both.map((t: { closed?: boolean }) => t.closed), [true, true]);
    // Naming the first turn as the one tried again does not open what rests on it.
    m.seen.length = 0;
    await s.ask("And now?", "one", { instead: both[0].id });
    assert.equal(m.seen.length, 1);
    assert.doesNotMatch(JSON.stringify(m.seen), /urple/);
    m.seen.length = 0;
    await s.ask("And what else?");
    assert.doesNotMatch(JSON.stringify(m.seen), /urple/);
    const out = join(a.data, "..", "out");
    assert.equal(exportAll(s.running.store, out).files.includes("conversations.md"), true);
    assert.doesNotMatch(readFileSync(join(out, "conversations.md"), "utf8"), /purple|boathouse/, "nor its question, as the name");
  } finally { await a.done(); m.close(); }
});

test("an answer without an end is ended, one cut off by a restart keeps its words, and one that could not be saved is not waited for", async () => {
  const big = "x".repeat(50_000);
  let left = 100;
  const m = await model(async (body, res) => {
    if (body.messages.at(-1)!.content.includes("endless")) {
      res.on("error", () => {});
      while (left-- > 0 && !res.destroyed) if (!res.write(line(big))) await new Promise((ok) => { res.once("drain", ok); res.once("close", ok); });
      return;
    }
    res.write(line("The first half."));
  });
  const a = await app(m.url);
  try {
    const s = await a.start();
    await s.ask("An endless one");
    const [turn] = (await s.call("GET", "/api/chats/one")).body.turns;
    assert.equal(turn.state, "done");
    assert.equal(turn.answer.length, MAX_ANSWER);
    assert.match(turn.answer, /too long, so AGNTI stopped it here\.\)$/, "it does not look whole");

    const asking = s.ask("Cut off", "two").catch(() => null);
    let text = "";
    while (text === "") text = (await s.call("GET", "/api/chats/two")).body?.turns?.[0]?.answer ?? "";
    await s.stop();
    await asking;
    const again = await a.start();
    const cut = (await again.call("GET", "/api/chats/two")).body.turns[0];
    assert.deepEqual([cut.state, cut.answer], ["failed", "The first half."]);
    assert.match(cut.problem, /restarted/);

    new Conversations(again.running.store).ask("three", "Lost", LOCAL, null, [], null);
    const lost = (await again.call("GET", "/api/chats/three")).body.turns[0];
    assert.equal(lost.state, "failed");
    assert.match(lost.problem, /could not be saved/);
    const kept = new Conversations(again.running.store);
    const stuck = kept.ask("four", "Stuck", LOCAL, null, [], null)!;
    kept.ask("four", "Stuck", LOCAL, null, [], stuck);
    assert.equal(kept.turns("four").length, 1, "a new try takes the place of one whose end was never saved");
  } finally { await a.done(); m.close(); }
});

test("who may read an earlier turn", () => {
  const turn = (by: TurnBy, projectId: number | null = null) => ({ by, projectId });
  assert.equal(mayRead(LOCAL, null, turn(OTHER)), true, "nothing leaves the machine");
  assert.equal(mayRead(OTHER, null, turn(LOCAL)), false, "what the local AI said was built from private notes");
  assert.equal(mayRead(OTHER, null, turn({ ...OTHER, id: "tool:second" })), false, "one company's answer is not passed to another");
  assert.equal(mayRead(OTHER, null, turn({ ...OTHER, model: "x" })), false);
  assert.equal(mayRead(OTHER, null, turn({ ...OTHER, notes: true })), false);
  assert.equal(mayRead({ ...OTHER, notes: true }, null, turn(OTHER)), true);
  assert.equal(mayRead(LOCAL, 1, turn(LOCAL)), false, "a project only narrows");
  assert.equal(mayRead(LOCAL, null, turn(LOCAL, 1)), false);
});

test("what goes with a question is the newest that fits, in the order it was said", () => {
  const store = new RecordStore({ path: ":memory:", now: clock() });
  const kept = new Conversations(store, clock());
  const add = (asked: string, answer: string, state: "done" | "failed" | "stopped" = "done") => kept.end(kept.ask("c", asked, OTHER, null, [], null)!, state, answer);
  add("a".repeat(100), "A".repeat(100));
  add("b".repeat(100), "B".repeat(100));
  add("lost", "half of it", "failed");
  add("c".repeat(100), "C".repeat(100), "stopped");
  const got = (room: number) => earlierFor(store, kept.turns("c"), OTHER, null, room).messages.map((x) => `${x.role[0]}${x.content[0]}${x.content.length}`);
  assert.deepEqual(got(10_000), ["ua100", "aA100", "ub100", "aB100", "uc100", "aC100"]);
  assert.deepEqual(got(450), ["ub100", "aB100", "uc100", "aC100"]);
  assert.deepEqual(got(100), []);
  add("d".repeat(5_000), "D".repeat(5_000));
  assert.deepEqual(got(1_000), ["ud500", "aD500"], "the last turn is cut, not left out");
  add("e".repeat(5_000), "E".repeat(100));
  assert.deepEqual(got(1_000), ["ue900", "aE100"]);
  store.close();
});

test("a conversation has an end, and a full one takes nothing more", () => {
  const store = new RecordStore({ path: ":memory:", now: clock() });
  const kept = new Conversations(store, clock());
  for (let i = 0; i < MAX_TURNS; i++) kept.end(kept.ask("c", `q${i}`, LOCAL, null, [], null)!, "done", "a");
  assert.equal(kept.ask("c", "one more", LOCAL, null, [], null), null);
  assert.equal(kept.turns("c").length, MAX_TURNS);
  store.close();
});

test("more conversations than one page holds are reached with the time of the last", () => {
  const store = new RecordStore({ path: ":memory:", now: clock() });
  const kept = new Conversations(store, clock());
  for (let i = 0; i < 120; i++) kept.ask(`c${i}`, `q${i}`, LOCAL, null, [], null);
  const seen: string[] = [];
  let before: string | null = null;
  for (;;) {
    const page = kept.list("", before);
    seen.push(...page.chats.map((c) => c.id));
    if (!page.more) break;
    before = page.chats.at(-1)!.lastAt;
  }
  assert.equal(seen.length, 120);
  assert.equal(new Set(seen).size, 120);
  assert.equal(seen[0], "c119");
  store.close();
});

test("conversations are taken out with the record, without a turn that rests on a confidential item", () => {
  const store = new RecordStore({ path: ":memory:", now: clock() });
  const kept = new Conversations(store, clock());
  const sourceId = store.addSource({ kind: "conversation", title: "Said" });
  const open = store.save({ kind: "note", text: "Open", origin: "said", sourceId });
  const closed = store.save({ kind: "note", text: "Closed", origin: "said", sourceId });
  store.supersede(closed.id, { kind: "note", text: "Closed", origin: "said", sourceId, confidential: true });
  kept.end(kept.ask("c", "One?\nTwo?", LOCAL, null, [{ n: 1, id: open.id }], null)!, "done", "**Yes**.");
  kept.end(kept.ask("c", "Secret?", LOCAL, null, [{ n: 1, id: closed.id }], null)!, "done", "Hush.");
  const root = mkdtempSync(join(tmpdir(), "agnti-chats-out-"));
  try {
    const out = exportAll(store, join(root, "a"));
    assert.ok(out.files.includes("conversations.md"));
    const text = readFileSync(join(root, "a", "conversations.md"), "utf8");
    assert.match(text, /^# One\?\n/);
    assert.match(text, /> One\?\n> Two\?/);
    assert.match(text, /\*\*Yes\*\*\./);
    assert.doesNotMatch(text, /Hush/);
    assert.equal(JSON.parse(readFileSync(join(root, "a", "conversations.json"), "utf8")).turnsLeftOut, 1);
    exportAll(store, join(root, "b"), { includeConfidential: true });
    assert.match(readFileSync(join(root, "b", "conversations.md"), "utf8"), /Hush/);
  } finally { rmSync(root, { recursive: true, force: true }); store.close(); }
});

test("numbers are taken out of a very long answer without trying every space", () => {
  const gap = " ".repeat(400_000);
  assert.equal(stripInvalid(`a${gap}b [9] c [1, 9]`, 1), `a${gap}b c [1]`);
  assert.equal(stripInvalid(`${"a  ".repeat(100_000)}[7]`, 1), `${"a  ".repeat(99_999)}a`);
});

test("names and numbers", () => {
  assert.equal(titleOf("\n\n# What   now?\nMore"), "What now?");
  assert.equal(titleOf("***"), "New conversation");
  assert.equal(titleOf("one two three four five six seven eight nine ten eleven twelve thirteen"), "one two three four five six seven eight nine ten eleven…");
  assert.equal(titleOf("🙂".repeat(80)), `${"🙂".repeat(60)}…`);
  assert.equal(withoutNumbers("Yes [1]. `a[1]`\n```\nb[2]\n``` no [2, 3]"), "Yes. `a[1]`\n```\nb[2]\n``` no");
});

test("an answer that is kept as a note is the AI's in the record, and confidential when what it rests on was taken back", async () => {
  const m = await model(says("Cedar [1]."));
  const a = await app(m.url);
  try {
    const s = await a.start();
    const note = (await s.call("POST", "/api/records", { kind: "decision", text: "The roof is cedar." })).body.item;
    const [{ id: turnId }] = await s.ask("What wood is the roof?");
    const from = { conversationId: "one", turnId };
    const kept = await s.call("POST", "/api/records", { text: "Cedar.", from });
    assert.equal(kept.status, 201);
    assert.deepEqual([kept.body.item.origin, kept.body.item.source.title, kept.body.item.source.locator, kept.body.item.confidential], ["inferred", "Local AI, in “What wood is the roof?”", "/chat/one", false]);
    assert.equal((await s.call("POST", "/api/records", { text: "My own." })).body.item.origin, "said");
    await s.call("POST", `/api/records/${note.id}/undo`, {});
    // The app may not know yet that the note is gone.
    assert.equal((await s.call("POST", "/api/records", { text: "Cedar, then.", from, confidential: false })).body.item.confidential, true);
    for (const [bad, status] of [[{ ...from, turnId: 999 }, 409], [{ ...from, name: "Me" }, 400], ["one", 400]] as const) assert.equal((await s.call("POST", "/api/records", { text: "x", from: bad })).status, status);
  } finally { await a.done(); m.close(); }
});
