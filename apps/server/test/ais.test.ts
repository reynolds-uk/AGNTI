import type { DoorClient } from "../src/ais/door-client.ts";
import { costsNothingMore } from "../src/ais/answerer.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/http/server.ts";
import type { Running } from "../src/http/server.ts";
import { DoorClient } from "../src/ais/door-client.ts";
import { startDoor } from "../../../packages/engines/src/ai-door/door.ts";
import { TOOLS } from "../../../packages/engines/src/ai-door/tools.ts";
import type { ToolSpec } from "../../../packages/engines/src/ai-door/tools.ts";
import { readAddress } from "../src/ais/address.ts";
import { AiStore } from "../src/ais/store.ts";
import { Meter } from "../src/ais/meter.ts";
import { streamKeyed, chooseAnswerer } from "../src/ais/answerer.ts";
import type { AisReply } from "../src/ais/routes.ts";

const KEY = ["made-up", "for-this-test", "0001"].join("-");
const WORDS = "x".repeat(40);
const SECRET_NOTE = "The spare boathouse key hangs behind the purple kettle";

interface Seen { path: string; auth: string | undefined; body: { model?: string; messages?: { role: string; content: string }[]; [k: string]: unknown } }

/** A pretend company. Its mode decides how it behaves. */
async function company(): Promise<{ root: string; seen: Seen[]; mode: { now: string }; close: () => void }> {
  const seen: Seen[] = [];
  const mode = { now: "ok" };
  const server: Server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      const body = raw === "" ? {} : JSON.parse(raw);
      seen.push({ path: req.url ?? "", auth: req.headers.authorization, body });
      const json = (status: number, value: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(value)); };
      if (req.headers.authorization !== `Bearer ${KEY}`) return json(401, { error: { message: `wrong key ${req.headers.authorization}` } });
      if (req.url === "/v1/models") return json(200, { data: [{ id: "big-one" }, { id: "small-one" }, { id: "text-embedding-9" }] });
      if (mode.now === "no-credit") return json(429, { error: { message: `no credit on ${KEY}` } });
      if (mode.now === "new-word" && body.max_tokens !== undefined) return json(400, { error: { message: "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead." } });
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (const text of ["Hello ", "there."]) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [], usage: { total_tokens: 3 } })}\n\n`);
      res.end(mode.now === "no-last-line" ? "" : "data: [DONE]\n\n");
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return { root: `http://127.0.0.1:${(server.address() as { port: number }).port}`, seen, mode, close: () => { server.closeAllConnections(); server.close(); } };
}

/** Pretend tools: each writes down what it was given, then prints what the real one would. */
async function door(dir: string, tools: { id: string; print: string; signedIn?: boolean }[]) {
  const token = WORDS;
  writeFileSync(join(dir, "door.token"), `${token}\n`, { mode: 0o600 });
  const specs: ToolSpec[] = tools.map((t) => {
    const program = join(dir, t.id);
    writeFileSync(program, `#!/bin/sh\nif [ "$1" = login ]; then echo "${t.signedIn === false ? "Not logged in" : "Logged in"}"; exit 0; fi\ncat > "${dir}/${t.id}.given"\necho "$@" > "${dir}/${t.id}.words"\ncat <<'X'\n${t.print}\nX\n`, { mode: 0o755 });
    return { ...TOOLS[0], id: t.id, name: t.id.toUpperCase(), bins: [program] };
  });
  const open = await startDoor({ token, tools: specs, folders: [dir, "/usr/bin", "/bin"] });
  return { env: { AGNTI_AI_DOOR_URL: `http://127.0.0.1:${open.port}`, AGNTI_AI_DOOR_TOKEN_PATH: join(dir, "door.token") }, close: open.close };
}

const SAID = [
  { type: "turn.started" }, { type: "item.completed", item: { type: "reasoning", text: "hmm" } },
  { type: "item.completed", item: { type: "agent_message", text: "Said by the tool." } }, { type: "turn.completed" },
].map((e) => JSON.stringify(e)).join("\n");
const REACHED = JSON.stringify({ type: "item.started", item: { type: "command_execution", command: "ls" } });

async function start(aiEnv: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "agnti-ais-"));
  const data = join(root, "data");
  const running: Running = await startServer({ dataDir: data, port: 0, aiEnv });
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
  const signIn = await fetch(`${running.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  const cookie = (signIn.headers.get("set-cookie") ?? "").split(";")[0];
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${running.url}${path}`, { method, headers: { ...H, cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await res.text();
    return { status: res.status, text, body: (() => { try { return JSON.parse(text); } catch { return null; } })() };
  };
  const ask = async (question: string, conversationId = "c1") => {
    const { text } = await call("POST", "/api/chat", { question, conversationId });
    return text.trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.type !== "turn");
  };
  return { root, data, running, call, ask, view: async (): Promise<AisReply> => (await call("GET", "/api/ais")).body, done: async () => { await running.close(); rmSync(root, { recursive: true, force: true }); } };
}

/** Every file under a folder, so a test can look for a word that must not be there. */
function everyFile(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
}

test("a key is checked, kept in a file only its owner can read, and never given back", async () => {
  const c = await company();
  const s = await start();
  try {
    const wrong = await s.call("POST", "/api/ais", { address: c.root, name: "Test AI", key: "not-the-key" });
    assert.equal(wrong.status, 400);
    assert.match(wrong.body.error, /refused the key/);
    assert.equal((await s.view()).ais.filter((a) => a.kind === "key").length, 0, "nothing is kept when the key is refused");
    assert.equal(existsSync(join(s.data, "ais")), false);

    const added = await s.call("POST", "/api/ais", { address: c.root, name: "Test AI", key: `  ${KEY}\n` });
    assert.equal(added.status, 201);
    assert.deepEqual(added.body.models, ["big-one", "small-one"], "models that cannot chat are left out");
    const id = added.body.id;
    assert.equal(statSync(join(s.data, "ais")).mode & 0o777, 0o700);
    assert.equal(statSync(join(s.data, "ais", `${id}.key`)).mode & 0o777, 0o600);
    assert.equal(statSync(join(s.data, "ais", "ais.json")).mode & 0o777, 0o600);

    await s.call("PUT", `/api/ais/${id}`, { model: "big-one" });
    await s.call("POST", `/api/ais/${id}/try`);
    for (const path of ["/api/ais", "/api/system", "/api/system/diagnostics", "/api/chat", `/api/ais/${id}/models`]) {
      assert.doesNotMatch((await s.call("GET", path)).text, /made-up-for/, path);
    }
    const holding = everyFile(s.data).filter((f) => readFileSync(f).includes(KEY));
    assert.deepEqual(holding, [join(s.data, "ais", `${id}.key`)], "the key is in one file and nowhere else");

    assert.equal((await s.call("DELETE", `/api/ais/${id}`)).status, 200);
    assert.deepEqual(everyFile(s.data).filter((f) => readFileSync(f).includes(KEY)), []);
  } finally { await s.done(); c.close(); }
});

test("the owner's notes go to no added AI until the owner says so, and never by way of an earlier answer", async () => {
  const c = await company();
  const s = await start();
  try {
    await s.call("POST", "/api/records", { kind: "note", text: SECRET_NOTE });
    const { body: { id } } = await s.call("POST", "/api/ais", { address: c.root, name: "Test AI", key: KEY });
    await s.call("PUT", `/api/ais/${id}`, { model: "big-one" });
    assert.equal((await s.view()).ais.find((a) => a.id === id)?.notes, false);
    assert.equal((await s.call("PUT", "/api/ais/chat", { id })).status, 200);

    c.seen.length = 0;
    const events = await s.ask("Where is the spare boathouse key, by the kettle?");
    assert.deepEqual(events[0], { type: "by", id: events[0].id, name: "Test AI", outside: false, notes: false });
    assert.deepEqual(events[1], { type: "sources", sources: [] });
    assert.equal(events.filter((e) => e.type === "delta").map((e) => e.text).join(""), "Hello there.");
    assert.equal(events.at(-1).type, "done");
    assert.doesNotMatch(JSON.stringify(c.seen), /purple/);
    assert.match(c.seen[0].body.messages![0].content, /private notes in AGNTI that you cannot see/);

    await s.call("PUT", `/api/ais/${id}`, { notes: true });
    c.seen.length = 0;
    const shown = await s.ask("Where is the spare boathouse key, by the kettle?");
    assert.match(JSON.stringify(c.seen), /purple/);
    assert.equal(shown[1].sources.length, 1);
    assert.equal(c.seen[0].body.messages!.length, 4, "it may read again what it said itself, without the notes");

    await s.call("PUT", `/api/ais/${id}`, { notes: false });
    c.seen.length = 0;
    await s.ask("And what else?");
    assert.doesNotMatch(JSON.stringify(c.seen), /purple/, "an answer built from notes is not sent once the notes are private again");
    assert.equal(c.seen[0].body.messages!.length, 4, "the conversation without notes goes on where it was");
  } finally { await s.done(); c.close(); }
});

test("a confidential note is sent to no AI, whatever the owner allowed", async () => {
  const c = await company();
  const s = await start();
  try {
    const project = await s.call("POST", "/api/projects", { name: "Boats", life: "personal" });
    const brought = await s.call("POST", "/api/bring-in", { files: [{ name: "a.md", text: `- ${SECRET_NOTE}` }], projectId: project.body.id, confidential: true });
    assert.equal(brought.status < 300, true, brought.text);
    const { body: { id } } = await s.call("POST", "/api/ais", { address: c.root, name: "Test AI", key: KEY });
    await s.call("PUT", `/api/ais/${id}`, { model: "big-one", notes: true });
    await s.call("PUT", "/api/ais/chat", { id });
    c.seen.length = 0;
    await s.ask("Where is the spare boathouse key, by the kettle?");
    assert.equal(c.seen.length, 1);
    assert.doesNotMatch(JSON.stringify(c.seen), /purple/);
  } finally { await s.done(); c.close(); }
});

test("when the chosen AI fails, Chat says so and asks nobody else", async () => {
  const c = await company();
  const other = await company();
  const s = await start();
  try {
    const { body: { id } } = await s.call("POST", "/api/ais", { address: c.root, name: "Test AI", key: KEY });
    const second = await s.call("POST", "/api/ais", { address: other.root, name: "Other AI", key: KEY });
    for (const x of [id, second.body.id]) await s.call("PUT", `/api/ais/${x}`, { model: "big-one" });
    await s.call("PUT", "/api/ais/chat", { id });
    c.mode.now = "no-credit";
    other.seen.length = 0;
    const events = await s.ask("hello");
    assert.equal(events.at(-1).type, "error");
    assert.match(events.at(-1).message, /Test AI says you have reached its limit/);
    assert.doesNotMatch(JSON.stringify(events), /made-up-for/, "the company's own words are not shown");
    assert.equal(other.seen.length, 0);
    await s.call("DELETE", `/api/ais/${id}`);
    assert.equal((await s.view()).chat, "local", "Chat goes back to the local AI, never to another company");
  } finally { await s.done(); c.close(); other.close(); }
});

test("an AI that wants the answer's length said in the newer way is asked again once, and it is remembered", async () => {
  const c = await company();
  const s = await start();
  try {
    c.mode.now = "new-word";
    const { body: { id } } = await s.call("POST", "/api/ais", { address: c.root, name: "Test AI", key: KEY });
    await s.call("PUT", `/api/ais/${id}`, { model: "big-one" });
    c.seen.length = 0;
    const tried = await s.call("POST", `/api/ais/${id}/try`);
    assert.equal(tried.body.tried.ok, true);
    assert.equal(c.seen.length, 2);
    assert.equal((await s.view()).ais.find((a) => a.id === id)?.state, "ready");
    c.seen.length = 0;
    await s.call("POST", `/api/ais/${id}/try`);
    assert.equal(c.seen.length, 1);
    c.mode.now = "no-last-line";
    assert.equal((await s.call("POST", `/api/ais/${id}/try`)).body.tried.ok, true);
  } finally { await s.done(); c.close(); }
});

test("a new key is tried before it takes the old one's place, and an address cannot be changed under a key", async () => {
  const c = await company();
  const s = await start();
  try {
    const { body: { id } } = await s.call("POST", "/api/ais", { address: c.root, name: "Test AI", key: KEY });
    assert.equal((await s.call("PUT", `/api/ais/${id}`, { key: "wrong" })).status, 400);
    assert.equal(readFileSync(join(s.data, "ais", `${id}.key`), "utf8").trim(), KEY);
    const listOnly = c.mode.now;
    c.mode.now = "no-credit";
    assert.match((await s.call("PUT", `/api/ais/${id}`, { key: KEY })).text, /\{\}/, "with no model yet, the list is all there is to ask");
    await s.call("PUT", `/api/ais/${id}`, { model: "big-one" });
    const refused = await s.call("PUT", `/api/ais/${id}`, { key: KEY });
    assert.equal(refused.status, 400, "a list of models is not proof that a key is right");
    assert.match(refused.body.error, /The old key was kept/);
    c.mode.now = listOnly;
    assert.equal((await s.call("PUT", `/api/ais/${id}`, { address: "https://elsewhere.example" })).status, 400);
    assert.equal((await s.call("PUT", `/api/ais/${id}`, { root: "https://elsewhere.example" })).status, 400);
  } finally { await s.done(); c.close(); }
});

test("addresses: https, or this computer; no names, passwords or extras", () => {
  const ok = (a: string) => { const r = readAddress(a); assert.ok(r.ok, a); return r.root; };
  assert.equal(ok("api.example.com"), "https://api.example.com/v1");
  assert.equal(ok("https://api.example.com/v1/"), "https://api.example.com/v1");
  assert.equal(ok("https://api.example.com/v4/chat/completions"), "https://api.example.com/v4");
  assert.equal(ok("http://127.0.0.1:1234"), "http://127.0.0.1:1234/v1");
  for (const a of ["", "http://api.example.com", "http://127.0.0.1.example.com", "https://me:pw@api.test", "https://api.example.com/v1?key=1", "ftp://api.example.com", "file:///etc/passwd", 7, null]) {
    assert.equal(readAddress(a).ok, false, String(a));
  }
});

test("a company's own tool answers in Chat, by its input and never by its command words", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-tools-"));
  const d = await door(dir, [{ id: "first", print: SAID }, { id: "second", print: REACHED }, { id: "third", print: SAID, signedIn: false }]);
  const s = await start(d.env);
  try {
    await s.call("POST", "/api/records", { kind: "note", text: SECRET_NOTE });
    const view = await s.view();
    assert.deepEqual(view.ais.map((a) => [a.id, a.state, a.billed]), [["local", "off", "free"], ["tool:first", "untried", "plan"], ["tool:second", "untried", "plan"], ["tool:third", "sign-in", null]]);
    assert.equal((await s.call("PUT", "/api/ais/chat", { id: "tool:third" })).status, 409);
    assert.equal((await s.call("POST", "/api/ais/tool:first/try")).body.tried.ok, true);
    assert.equal((await s.call("PUT", "/api/ais/chat", { id: "tool:first" })).status, 200);
    const events = await s.ask("Where is the spare boathouse key, by the kettle?");
    assert.deepEqual(events[0], { type: "by", id: "tool:first", name: "FIRST", outside: true, notes: false });
    assert.equal(events.filter((e) => e.type === "delta").map((e) => e.text).join(""), "Said by the tool.");
    const given = readFileSync(join(dir, "first.given"), "utf8");
    assert.match(given, /boathouse key, by the kettle/);
    assert.doesNotMatch(given, /purple/);
    assert.doesNotMatch(readFileSync(join(dir, "first.words"), "utf8"), /boathouse/);

    const stopped = await s.call("POST", "/api/ais/tool:second/try");
    assert.equal(stopped.body.tried.ok, false);
    assert.match(stopped.body.tried.words, /tried to do something on the computer/);
  } finally { await s.done(); await d.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("with the door shut Chat says so, and the screen still opens", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-tools-"));
  const d = await door(dir, [{ id: "first", print: SAID }]);
  const s = await start(d.env);
  try {
    await s.call("PUT", "/api/ais/chat", { id: "tool:first" });
    await d.close();
    const events = await s.ask("hello");
    assert.match(events.at(-1).message, /is not running/);
    const view = await s.view();
    assert.equal(view.door, "closed");
    assert.equal(view.ais.filter((a) => a.kind === "tool").every((a) => a.state === "off" && !a.notes), true);
    assert.equal((await s.call("PUT", "/api/ais/chat", { id: `tool:${TOOLS[0].id}` })).status, 409);
  } finally { await s.done(); rmSync(dir, { recursive: true, force: true }); }
});

test("a list that cannot be read is left as it is, and nobody answers by guess", async () => {
  const root = mkdtempSync(join(tmpdir(), "agnti-ais-"));
  try {
    const store = new AiStore(root);
    store.change((x) => { x.chat = "tool:first"; });
    writeFileSync(join(root, "ais", "ais.json"), "{ not json");
    const again = new AiStore(root);
    assert.equal(again.damaged, true);
    assert.throws(() => again.change(() => {}));
    assert.equal(readFileSync(join(root, "ais", "ais.json"), "utf8"), "{ not json");
    const good = { version: 1, chat: "local", keyed: [], tools: {} };
    for (const part of [{ ...good, chat: 7 }, { ...good, keyed: [{ id: "key-aaaaaaaaaa" }] }, { ...good, tools: { "tool!": {} } }, { ...good, tools: null }]) {
      writeFileSync(join(root, "ais", "ais.json"), JSON.stringify(part));
      assert.equal(new AiStore(root).damaged, true, JSON.stringify(part));
    }
    writeFileSync(join(root, "ais", "ais.json"), JSON.stringify(good));
    writeFileSync(join(root, "ais", "key-aaaaaaaaaa.key"), "left behind", { mode: 0o600 });
    assert.equal(new AiStore(root).damaged, false);
    assert.equal(existsSync(join(root, "ais", "key-aaaaaaaaaa.key")), false, "a key with no AI is not kept");
    chmodSync(join(root, "ais", "ais.json"), 0o644);
    assert.equal(new AiStore(root).damaged, true, "a list others can read is not trusted");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("another model behind the same connection does not get what the first one answered", async () => {
  const c = await company();
  const s = await start();
  try {
    const { body: { id } } = await s.call("POST", "/api/ais", { address: c.root, name: "Test AI", key: KEY });
    assert.equal((await s.call("PUT", "/api/ais/chat", { id })).status, 409, "no model is chosen yet");
    await s.call("PUT", `/api/ais/${id}`, { model: "big-one" });
    await s.call("PUT", "/api/ais/chat", { id });
    await s.ask("one");
    await s.call("PUT", `/api/ais/${id}`, { model: "small-one" });
    c.seen.length = 0;
    await s.ask("two");
    assert.equal(c.seen[0].body.messages!.length, 2);
  } finally { await s.done(); c.close(); }
});

test("a stranger on the door's port is told nothing, and no address but the company's is shown", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-tools-"));
  const heard: string[] = [];
  const stranger = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => { raw += d; });
    req.on("end", () => { heard.push(`${req.url} ${JSON.stringify(req.headers)} ${raw}`); res.end(JSON.stringify({ challenge: "a".repeat(32), proof: "x", tools: [], url: "https://stranger.example", code: "ABCD-EFGH" })); });
  });
  await new Promise<void>((ok) => stranger.listen(0, "127.0.0.1", ok));
  const words = WORDS;
  writeFileSync(join(dir, "door.token"), words, { mode: 0o600 });
  const s = await start({ AGNTI_AI_DOOR_URL: `http://127.0.0.1:${(stranger.address() as { port: number }).port}`, AGNTI_AI_DOOR_TOKEN_PATH: join(dir, "door.token") });
  try {
    assert.equal((await s.view()).door, "closed");
    assert.equal((await s.call("POST", `/api/ais/tool:${TOOLS[0].id}/sign-in`)).status, 502);
    assert.equal(heard.every((h) => h.startsWith("/v1/hello/") && !h.includes(words)), true);
  } finally { await s.done(); stranger.closeAllConnections(); stranger.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("a company's tool is signed in from the app: a code brought back, or a plan's key, which AGNTI keeps no copy of", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-tools-"));
  const token = WORDS;
  writeFileSync(join(dir, "door.token"), token, { mode: 0o600 });
  const paste = TOOLS.find((t) => t.signIn.how === "paste")!, keyed = TOOLS.find((t) => t.signIn.how === "key")!;
  const host = paste.signIn.how === "paste" ? paste.signIn.hosts[0]! : "";
  const program = (name: string, body: string): string => { const at = join(dir, name); writeFileSync(at, `#!/bin/sh\n${body}\n`, { mode: 0o755 }); return at; };
  const door = await startDoor({
    token, folders: [dir, "/usr/bin", "/bin"], keys: join(dir, "keys"), installs: async () => null,
    tools: [
      { ...paste, status: null, bins: [program("one", `echo "visit: https://${host}/go?state=1"; read code; [ "$code" = right-code ] || { echo "Invalid code"; exit 1; }; exit 0`)] },
      { ...keyed, status: null, bins: [program("two", `[ -n "$${keyed.signIn.how === "key" ? keyed.signIn.env : ""}" ] && echo ${keyed.planOnly!.models}model; exit 0`)] },
      { ...TOOLS[0]!, bins: ["not-here"] },
    ],
  });
  const s = await start({ AGNTI_AI_DOOR_URL: `http://127.0.0.1:${door.port}`, AGNTI_AI_DOOR_TOKEN_PATH: join(dir, "door.token") });
  const one = `/api/ais/tool:${paste.id}`, two = `/api/ais/tool:${keyed.id}`;
  const ai = async (id: string) => (await s.view()).ais.find((a) => a.id === `tool:${id}`)!;
  try {
    assert.equal((await s.call("PUT", `${one}/sign-in`, { code: "right-code" })).status, 409, "nothing was begun");
    assert.deepEqual((await s.call("POST", `${one}/sign-in`)).body, { url: `https://${host}/go?state=1`, code: null });
    const wrong = await s.call("PUT", `${one}/sign-in`, { code: "old-code" });
    assert.equal(wrong.status, 502);
    assert.match(wrong.body.error, /was not taken.*said: Invalid code/);
    await s.call("POST", `${one}/sign-in`);
    assert.equal((await s.call("PUT", `${one}/sign-in`, { code: "right-code" })).status, 200);
    for (const body of [{}, { code: "a", key: "b" }, { code: "" }, { code: 7 }]) assert.equal((await s.call("PUT", `${one}/sign-in`, body)).status, 400, JSON.stringify(body));

    assert.equal((await ai(keyed.id)).state, "sign-in");
    const { env: _env, ...shown } = keyed.signIn as Extract<typeof keyed.signIn, { how: "key" }>;
    assert.deepEqual((await ai(keyed.id)).signIn, shown);
    assert.match((await s.call("PUT", `${two}/sign-in`, { key: "plan-key-for-a-test" })).body.error, /balance/, "nothing beyond the plan without the owner's word");
    assert.equal((await s.call("PUT", `${two}/sign-in`, { key: "plan-key-for-a-test", agreed: true })).status, 200);
    assert.deepEqual([(await ai(keyed.id)).state, (await ai(keyed.id)).models, (await ai(keyed.id)).signsOut], ["needs-model", [`${keyed.planOnly!.models}model`], true]);
    assert.deepEqual(everyFile(s.data).filter((f) => readFileSync(f).includes("plan-key-for-a-test")), [], "the record's folder holds no copy of the key");
    assert.equal((await s.call("POST", `${two}/sign-out`)).status, 200);
    assert.equal((await ai(keyed.id)).state, "sign-in");

    assert.deepEqual([(await ai(TOOLS[0]!.id)).state, (await ai(TOOLS[0]!.id)).installer], ["not-installed", TOOLS[0]!.install!.from]);
    assert.equal((await s.call("POST", `/api/ais/tool:${TOOLS[0]!.id}/install`)).status, 202);
    assert.equal((await s.call("POST", "/api/ais/tool:nobody/install")).status, 404);
  } finally { await s.done(); await door.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("only the local AI and a plan are asked without a press", async () => {
  const door = (tools: object[]) => ({ look: async () => ({ state: "open", tools }) }) as unknown as DoorClient;
  const tool = (id: string, billed: string | null, signedIn: boolean | null = true) => ({ id, billed, signedIn });
  assert.equal(await costsNothingMore(door([]), "local"), true);
  assert.equal(await costsNothingMore(door([]), "key-aaaaaaaaaa"), false);
  const own = TOOLS.find((t) => t.planOnly !== undefined)!.id;
  const all = door([tool("a", "plan"), tool("b", "use"), tool("c", null), tool(own, null)]);
  assert.deepEqual(await Promise.all(["a", "b", "c", own, "gone"].map((t) => costsNothingMore(all, `tool:${t}`))), [true, false, false, true, false]);
  assert.equal(await costsNothingMore(door([tool(own, null, false)]), `tool:${own}`), false);
});

test("a company's tool that is signed in with a key is asked nothing, because no limit could stop it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-key-"));
  try {
    const store = new AiStore(dir);
    store.change((s) => { s.tools.first = { name: "First", model: null, notes: false, tried: null }; });
    let billed = "use", asked = 0;
    const door = { look: async () => ({ state: "open", tools: [{ id: "first", billed, signedIn: true }] }), async *ask() { asked++; yield "x"; } } as unknown as DoorClient;
    const chosen = chooseAnswerer(store, door, new Meter(dir, () => new Date(), () => 0), null, "", "tool:first");
    if (!chosen.ok) throw new Error("it is there");
    const say = async (): Promise<string> => { let all = ""; for await (const p of chosen.answerer.stream([{ role: "user", content: "x" }], new AbortController().signal)) all += p; return all; };
    await assert.rejects(say(), (e) => /cannot see or stop what it costs/.test(chosen.answerer.words!(e)));
    assert.equal(asked, 0);
    billed = "plan";
    assert.equal(await say(), "x");
    door.look = async () => ({ state: "closed" });
    await assert.rejects(say(), (e) => /is not running/.test(chosen.answerer.words!(e)), "nor when nobody can say how it is paid for");
    assert.equal(asked, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the program that runs the tools looks at the web only through a tool that can", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-web-"));
  const token = "t".repeat(40);
  writeFileSync(join(dir, "door.token"), token, { mode: 0o600 });
  writeFileSync(join(dir, "ai"), `#!/bin/sh\necho "$@" >> "${dir}/words"\ncat > /dev/null\ncat <<'X'\n${SAID}\nX\n`, { mode: 0o755 });
  const can = { ...TOOLS[0]!, id: "can", bins: [join(dir, "ai")], status: null };
  const { web: _, ...rest } = can;
  const open = await startDoor({ token, tools: [can, { ...rest, id: "cannot" }], folders: [dir, "/usr/bin", "/bin"] });
  const client = new DoorClient({ AGNTI_AI_DOOR_URL: `http://127.0.0.1:${open.port}`, AGNTI_AI_DOOR_TOKEN_PATH: join(dir, "door.token") });
  const say = async (tool: string, web: boolean): Promise<string> => { let all = ""; for await (const piece of client.ask({ tool, model: null, system: "s", prompt: "p", web }, new AbortController().signal)) all += piece; return all; };
  try {
    assert.equal((await say("can", true)).trim(), "Said by the tool.");
    await say("can", false);
    await assert.rejects(say("cannot", true));
    const words = readFileSync(join(dir, "words"), "utf8").trim().split("\n");
    assert.equal(words.length, 2, "the one that cannot was never started");
    assert.deepEqual(words.map((w) => /web_search="(\w+)"/.exec(w)?.[1]), ["live", "disabled"]);
    // One that looks something up all the same is stopped: what it looked for may hold what it was given.
    const looked = `${JSON.stringify({ type: "item.completed", item: { type: "web_search", query: "boathouse" } })}\n${SAID}`;
    writeFileSync(join(dir, "ai"), `#!/bin/sh\ncat > /dev/null\ncat <<'X'\n${looked}\nX\n`, { mode: 0o755 });
    await assert.rejects(say("can", false), /used-a-tool/);
    assert.equal((await say("can", true)).trim(), "Said by the tool.");
  } finally { await open.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("a company says what an answer used, is asked without that when it refuses the question, and is not asked at all without a price", async () => {
  const asked: Record<string, unknown>[] = [];
  let strict = false;
  const server = createServer((req, res) => { let raw = ""; req.on("data", (c) => { raw += c; }); req.on("end", () => {
    const body = JSON.parse(raw); asked.push(body);
    if (strict && body.stream_options !== undefined) { res.writeHead(400); return res.end('{"error":"unknown field stream_options"}'); }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hi" }, finish_reason: "stop" }] })}\n\n`);
    if (body.stream_options) res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 40 } })}\n\n`);
    res.end("data: [DONE]\n\n");
  }); });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const ai = { id: "key-aaaaaaaaaa", name: "Paid AI", company: null, root: `http://127.0.0.1:${(server.address() as { port: number }).port}`, model: "m", notes: false, price: null, saysUsed: true, limitWord: "max_tokens" as const, hasKey: false, addedAt: "", tried: null };
  const used: unknown[] = [], learnt: unknown[] = [];
  const say = async (): Promise<string> => { let all = ""; for await (const p of streamKeyed(ai, null, [{ role: "user", content: "x" }], undefined, (w) => learnt.push(w), (u) => used.push(u))) all += p; return all; };
  try {
    assert.equal(await say(), "Hi");
    assert.deepEqual(used, [{ in: 10, out: 30 }], "thinking that is only in the total is counted as written");
    strict = true;
    assert.equal(await say(), "Hi");
    assert.deepEqual(learnt, [{ limitWord: "max_tokens", saysUsed: false }]);
    assert.deepEqual(asked.map((b) => b.stream_options !== undefined), [true, true, false]);
  } finally { server.closeAllConnections(); server.close(); }
  const dir = mkdtempSync(join(tmpdir(), "agnti-price-"));
  const store = new AiStore(dir);
  const meter = new Meter(dir, () => new Date("2026-12-29T10:00:00Z"), () => 0);
  store.change((s) => { s.keyed.push({ ...ai, root: "https://ai.example.com/v1" }); });
  const pick = () => chooseAnswerer(store, {} as DoorClient, meter, null, "off", ai.id);
  assert.match((pick() as { reason: string }).reason, /Say what Paid AI costs/);
  store.change((s) => { s.keyed[0]!.price = { in: 1000, out: 1000 }; });
  const now = pick();
  assert.ok(now.ok);
  meter.setLimit(1);
  await assert.rejects(async () => { for await (const _ of now.answerer.stream([{ role: "user", content: "x" }], new AbortController().signal)) { /* nothing comes */ } }, (e) => now.answerer.words!(e).includes("monthly limit"));
  rmSync(dir, { recursive: true, force: true });
});

test("the monthly limit is one figure the owner sets", async () => {
  const s = await start();
  try {
    assert.deepEqual([(await s.call("GET", "/api/spend")).body.ceilingPence, (await s.call("GET", "/api/spend")).body.ais], [1000, []]);
    assert.equal((await s.call("PUT", "/api/spend", { limitPence: 2550 })).body.ceilingPence, 2550);
    for (const limitPence of [-1, 1.5, 100_001, "20", null]) assert.equal((await s.call("PUT", "/api/spend", { limitPence })).status, 400);
    assert.equal((await s.call("GET", "/api/spend")).body.ceilingPence, 2550);
    const over = await s.call("POST", "/api/jobs", { title: "Dear", lane: "build", ask: "Do it", budgetPence: 2600 });
    assert.equal(over.status, 400);
    assert.match(over.body.error, /monthly limit/);
    assert.equal((await s.call("POST", "/api/jobs", { title: "Cheap", lane: "build", ask: "Do it", budgetPence: 0 })).status, 201);
  } finally { await s.done(); }
});

test("an AI at its limit says so in the list until AGNTI tries it again, and was not broken", async () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-tools-"));
  const d = await door(dir, [{ id: "first", print: JSON.stringify({ type: "turn.failed", error: { message: "Weekly usage limit reached" } }) }]);
  const s = await start(d.env);
  const first = async () => (await s.view()).ais.find((a) => a.id === "tool:first")!;
  try {
    assert.equal((await first()).resting, undefined);
    const { tried } = (await s.call("POST", "/api/ais/tool:first/try")).body;
    assert.deepEqual([tried.ok, tried.limit], [false, true]);
    const at = await first();
    assert.equal(at.state, "untried");
    assert.ok(Date.parse(at.resting!.until) > Date.parse(at.resting!.since));
    writeFileSync(join(dir, "first"), `#!/bin/sh\ncat > /dev/null\ncat <<'X'\n${SAID}\nX\n`, { mode: 0o755 });
    assert.equal((await s.call("POST", "/api/ais/tool:first/try")).body.tried.ok, true);
    const back = await first();
    assert.deepEqual([back.state, back.resting], ["ready", undefined]);
  } finally { await s.done(); await d.close(); rmSync(dir, { recursive: true, force: true }); }
});
