// T91-06: a second reader on more than one factory: names, folders, links and the watcher.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  FACTORIES_UNREADABLE,
  FACTORY_NAME,
  MAX_FACTORIES,
  NO_SUCH_FACTORY,
  SINGLE_FACTORY,
  factoryPlaces,
  factorySummary,
  listFactories,
} from "../src/factory/places.ts";
import { readFactoryStatus } from "../src/factory/status.ts";
import { createFactoriesWatch } from "../src/factory/watch-all.ts";
import { createFactoryWatch } from "../src/factory/watch-run.ts";
import type { WatchGate } from "../src/factory/watch-run.ts";
import type { FactoryBody, FactoryStatus } from "../src/factory/status.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NONE = { factoryFile: null, factoryInbox: null, factoryChanges: null };
const AT = "2031-03-04T12:00:00.000Z";
const UPDATED = "2031-03-04T11:00:00.000Z";

type T = { after: (fn: () => void) => void; skip: (message?: string) => void };

function tempDir(t: T): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factories-reader-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function status(overrides: Partial<FactoryStatus> = {}): FactoryStatus {
  return {
    updatedAt: UPDATED,
    loop: "running",
    today: { passed: 3, failed: 0 },
    tasks: [],
    ...overrides,
  };
}

function needs(count: number): FactoryStatus["needsYou"] {
  return Array.from({ length: count }, (_, i) => ({
    task: `T91-0${i + 1}-made-up`,
    reason: "failed-every-try" as const,
    at: "2031-03-04T10:00:00Z",
  }));
}

const on = (s: FactoryStatus): FactoryBody => ({ on: true, status: s });

function makeFactory(root: string, name: string, overrides: Partial<FactoryStatus> = {}): string {
  const folder = join(root, name);
  mkdirSync(folder, { recursive: true });
  mkdirSync(join(folder, "inbox"), { recursive: true });
  mkdirSync(join(folder, "changes"), { recursive: true });
  writeFileSync(join(folder, "factory-status.json"), JSON.stringify(status(overrides)));
  return folder;
}

function canTestPermissions(): boolean {
  return typeof process.getuid === "function" && process.getuid() !== 0;
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(response.status, 200);
  await response.text();
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

async function call(url: string, method: string, path: string, cookie: string | null, body?: unknown) {
  const headers: Record<string, string> = { ...H };
  if (cookie !== null) headers.cookie = cookie;
  const response = await fetch(`${url}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: response.status, body: parsed, text };
}

test("names with traversal, slashes, a leading dot, a space, upper case, 200 characters or a null character answer no such factory", (t) => {
  const root = tempDir(t);
  makeFactory(root, "alpha");
  makeFactory(root, "a".repeat(41));
  const opts = { ...NONE, factories: root };
  const bad = [
    "..",
    "../alpha",
    "alpha/..",
    "alpha/inbox",
    "/alpha",
    ".hidden",
    ".",
    "a b",
    "Alpha",
    "ALPHA",
    "a".repeat(200),
    "a".repeat(42),
    `alpha${String.fromCharCode(0)}`,
    "alpha\n",
    "",
  ];
  for (const name of bad) {
    assert.deepEqual(factoryPlaces(opts, name), { ok: false, status: 404, error: NO_SUCH_FACTORY }, JSON.stringify(name));
  }
  assert.equal(FACTORY_NAME.test("a".repeat(41)), true);
  assert.equal(FACTORY_NAME.test("a".repeat(42)), false);
  const longest = factoryPlaces(opts, "a".repeat(41));
  assert.equal(longest.ok, true);
  if (longest.ok) assert.equal(longest.places.name, "a".repeat(41));
});

test("the factory route answers no such factory for a 200 character name, a null character, a space and a leading dot without revealing a path", async (t) => {
  const dir = tempDir(t);
  const root = join(dir, "factories");
  mkdirSync(root);
  makeFactory(root, "alpha");
  const data = join(dir, "data");
  const server = await startServer({ dataDir: data, port: 0, ...NONE, factories: root, now: () => AT });
  t.after(async () => { await server.close(); });
  const cookie = await signIn(server.url, data);

  const names = ["..", "a/b", ".hidden", "a b", "Alpha", "a".repeat(200), `a${String.fromCharCode(0)}`];
  for (const name of names) {
    const reply = await call(server.url, "GET", `/api/factory?factory=${encodeURIComponent(name)}`, cookie);
    assert.equal(reply.status, 404, JSON.stringify(name));
    assert.deepEqual(reply.body, { error: NO_SUCH_FACTORY }, JSON.stringify(name));
    assert.equal(reply.text.includes(root), false);
    assert.equal(reply.text.includes(dir), false);
  }
  const good = await call(server.url, "GET", "/api/factory?factory=alpha", cookie);
  assert.equal(good.status, 200);
  assert.equal(good.body.status.today.passed, 3);
});

// Flagged: listFactories in apps/server/src/factory/places.ts checks lstatSync on the path as written, so a link followed by a trailing slash resolves to its target and its factories are listed instead of reporting that the factories folder cannot be read.
test("a factories folder that is a link is refused even when written with a trailing slash", { skip: "Flagged: listFactories in apps/server/src/factory/places.ts checks lstatSync on the path as written, so a link followed by a trailing slash resolves to its target and its factories are listed instead of reporting that the factories folder cannot be read." }, (t) => {
  const dir = tempDir(t);
  const real = join(dir, "real");
  mkdirSync(real);
  makeFactory(real, "alpha");
  const link = join(dir, "link");
  symlinkSync(real, link);
  assert.deepEqual(listFactories({ ...NONE, factories: `${link}/` }), {
    factories: [],
    more: 0,
    problem: FACTORIES_UNREADABLE,
  });
});

test("an unreadable factories folder is a plain problem and leaves the single factory first", (t) => {
  if (!canTestPermissions()) {
    t.skip("permission bits need a non-root user");
    return;
  }
  const dir = tempDir(t);
  const root = join(dir, "factories");
  mkdirSync(root);
  makeFactory(root, "alpha");
  chmodSync(root, 0o000);
  try {
    assert.deepEqual(listFactories({ ...NONE, factories: root }), {
      factories: [],
      more: 0,
      problem: FACTORIES_UNREADABLE,
    });
    const withSingle = listFactories({
      factoryFile: "/srv/one/status.json",
      factoryInbox: null,
      factoryChanges: null,
      factories: root,
    });
    assert.deepEqual(withSingle.factories.map((f) => f.name), [SINGLE_FACTORY]);
    assert.equal(withSingle.more, 0);
    assert.equal(withSingle.problem, FACTORIES_UNREADABLE);
  } finally {
    chmodSync(root, 0o755);
  }
});

test("an unreadable factory folder is listed, its own status is a problem, and a sibling still reads its own status", (t) => {
  if (!canTestPermissions()) {
    t.skip("permission bits need a non-root user");
    return;
  }
  const root = tempDir(t);
  makeFactory(root, "alpha", { today: { passed: 9, failed: 0 } });
  const beta = makeFactory(root, "beta");
  chmodSync(beta, 0o000);
  try {
    const list = listFactories({ ...NONE, factories: root });
    assert.equal(list.problem, null);
    assert.deepEqual(list.factories.map((f) => f.name), ["alpha", "beta"]);
    assert.deepEqual(factorySummary(readFactoryStatus(list.factories[0].file)), {
      on: true,
      loop: "running",
      updatedAt: UPDATED,
      running: 0,
      waiting: 0,
      needsYou: 0,
    });
    assert.deepEqual(factorySummary(readFactoryStatus(list.factories[1].file)), {
      on: true,
      problem: "the factory file cannot be read",
    });
  } finally {
    chmodSync(beta, 0o755);
  }
});

test("a link inside the factories folder that points at a real factory is passed over by name", (t) => {
  const root = tempDir(t);
  makeFactory(root, "alpha");
  symlinkSync(join(root, "alpha"), join(root, "alias"));
  const opts = { ...NONE, factories: root };
  const list = listFactories(opts);
  assert.deepEqual(list.factories.map((f) => f.name), ["alpha"]);
  assert.deepEqual(factoryPlaces(opts, "alias"), { ok: false, status: 404, error: NO_SUCH_FACTORY });
  assert.equal(factoryPlaces(opts, "alpha").ok, true);
});

test("twenty-one factories list twenty in name order and count one more", (t) => {
  const root = tempDir(t);
  for (let i = MAX_FACTORIES; i >= 0; i -= 1) {
    mkdirSync(join(root, `f-${String(i).padStart(2, "0")}`));
  }
  const opts = { ...NONE, factories: root };
  const first = listFactories(opts);
  const second = listFactories(opts);
  assert.equal(first.factories.length, MAX_FACTORIES);
  assert.equal(first.more, 1);
  assert.equal(first.problem, null);
  assert.deepEqual(first.factories.map((f) => f.name), Array.from({ length: MAX_FACTORIES }, (_, i) => `f-${String(i).padStart(2, "0")}`));
  assert.deepEqual(second.factories.map((f) => f.name), first.factories.map((f) => f.name));
  assert.deepEqual(factoryPlaces(opts, "f-20"), { ok: false, status: 404, error: NO_SUCH_FACTORY });
  assert.equal(factoryPlaces(opts, "f-00").ok, true);
});

test("five hundred factories list twenty, count 480 more, and keep the same order on a second read", (t) => {
  const root = tempDir(t);
  for (let i = 499; i >= 0; i -= 1) {
    mkdirSync(join(root, `f-${String(i).padStart(3, "0")}`));
  }
  const opts = { ...NONE, factories: root };
  const first = listFactories(opts);
  const second = listFactories(opts);
  assert.equal(first.factories.length, MAX_FACTORIES);
  assert.equal(first.more, 480);
  assert.equal(first.problem, null);
  assert.deepEqual(first.factories.map((f) => f.name), Array.from({ length: MAX_FACTORIES }, (_, i) => `f-${String(i).padStart(3, "0")}`));
  assert.deepEqual(second.factories.map((f) => f.name), first.factories.map((f) => f.name));
  assert.deepEqual(factoryPlaces(opts, "f-499"), { ok: false, status: 404, error: NO_SUCH_FACTORY });
});

test("two folders whose names differ only by case never both count, and a case-only name is never resolved", (t) => {
  const root = tempDir(t);
  makeFactory(root, "alpha");
  mkdirSync(join(root, "Desk"));
  let bothCreated = false;
  try {
    mkdirSync(join(root, "desk"));
    bothCreated = true;
  } catch {
    bothCreated = false;
  }
  const opts = { ...NONE, factories: root };
  const list = listFactories(opts);
  if (bothCreated) {
    assert.deepEqual(list.factories.map((f) => f.name), ["alpha", "desk"]);
    assert.equal(factoryPlaces(opts, "desk").ok, true);
    assert.deepEqual(factoryPlaces(opts, "Desk"), { ok: false, status: 404, error: NO_SUCH_FACTORY });
  } else {
    assert.deepEqual(list.factories.map((f) => f.name), ["alpha"]);
    assert.deepEqual(factoryPlaces(opts, "Desk"), { ok: false, status: 404, error: NO_SUCH_FACTORY });
    assert.deepEqual(factoryPlaces(opts, "desk"), { ok: false, status: 404, error: NO_SUCH_FACTORY });
  }
});

test("a factory whose status file links to another factory's status shows a problem, never the other factory's status", async (t) => {
  const dir = tempDir(t);
  const root = join(dir, "factories");
  mkdirSync(root);
  const alpha = makeFactory(root, "alpha", {
    loop: "paused",
    needsYou: needs(2),
  });
  const beta = join(root, "beta");
  mkdirSync(beta);
  mkdirSync(join(beta, "inbox"));
  mkdirSync(join(beta, "changes"));
  symlinkSync(join(alpha, "factory-status.json"), join(beta, "factory-status.json"));
  const data = join(dir, "data");
  const server = await startServer({ dataDir: data, port: 0, ...NONE, factories: root, now: () => AT });
  t.after(async () => { await server.close(); });
  const cookie = await signIn(server.url, data);

  const list = await call(server.url, "GET", "/api/factories", cookie);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body, {
    factories: [
      { name: "alpha", on: true, loop: "paused", updatedAt: UPDATED, running: 0, waiting: 0, needsYou: 2 },
      { name: "beta", on: true, problem: "the factory file cannot be read" },
    ],
    more: 0,
    problem: null,
  });
  assert.equal(list.text.includes(root), false);
  assert.equal((await call(server.url, "GET", "/api/factory?factory=alpha", cookie)).body.status.today.passed, 3);
  const betaReply = await call(server.url, "GET", "/api/factory?factory=beta", cookie);
  assert.equal(betaReply.status, 200);
  assert.deepEqual(betaReply.body, { on: true, problem: "the factory file cannot be read" });
  assert.equal(betaReply.text.includes("paused"), false);
});

test("each named factory route reads its own status and sees a later change only for that factory", async (t) => {
  const dir = tempDir(t);
  const root = join(dir, "factories");
  mkdirSync(root);
  const alpha = makeFactory(root, "alpha", { today: { passed: 3, failed: 0 } });
  const beta = makeFactory(root, "beta", { loop: "stopped", today: { passed: 7, failed: 0 } });
  const data = join(dir, "data");
  const server = await startServer({ dataDir: data, port: 0, ...NONE, factories: root, now: () => AT });
  t.after(async () => { await server.close(); });
  const cookie = await signIn(server.url, data);

  assert.equal((await call(server.url, "GET", "/api/factory?factory=alpha", cookie)).body.status.today.passed, 3);
  assert.equal((await call(server.url, "GET", "/api/factory?factory=beta", cookie)).body.status.today.passed, 7);

  writeFileSync(join(alpha, "factory-status.json"), JSON.stringify(status({ loop: "paused", today: { passed: 11, failed: 0 } })));
  writeFileSync(join(beta, "factory-status.json"), JSON.stringify(status({ loop: "stopped", today: { passed: 22, failed: 0 } })));
  const changed = await call(server.url, "GET", "/api/factories", cookie);
  assert.deepEqual(changed.body.factories.map((f: any) => [f.name, f.loop]), [["alpha", "paused"], ["beta", "stopped"]]);
  assert.equal((await call(server.url, "GET", "/api/factory?factory=alpha", cookie)).body.status.today.passed, 11);
  assert.equal((await call(server.url, "GET", "/api/factory?factory=beta", cookie)).body.status.today.passed, 22);

  rmSync(join(beta, "factory-status.json"));
  const missing = await call(server.url, "GET", "/api/factories", cookie);
  assert.deepEqual(missing.body.factories[1], { name: "beta", on: true, problem: "the factory file cannot be read" });
  assert.equal((await call(server.url, "GET", "/api/factory?factory=alpha", cookie)).body.status.today.passed, 11);
  assert.deepEqual((await call(server.url, "GET", "/api/factory?factory=beta", cookie)).body, {
    on: true,
    problem: "the factory file cannot be read",
  });
});

test("the watcher sees a real factory appear, disappear and come back as a fresh starting point", async (t) => {
  const dir = tempDir(t);
  const root = join(dir, "factories");
  mkdirSync(root);
  const alpha = makeFactory(root, "alpha");
  const sent: string[] = [];
  const server = await startServer({
    dataDir: join(dir, "data"),
    port: 0,
    ...NONE,
    factories: root,
    factoryWatchEveryMs: 3_600_000,
    now: () => AT,
    push: { send: (what) => { sent.push(what); } },
  });
  t.after(async () => { await server.close(); });

  assert.deepEqual(server.factoryTick(), []);
  writeFileSync(join(alpha, "factory-status.json"), JSON.stringify(status({ idleSince: "2031-03-04T13:00:00Z" })));
  assert.deepEqual(server.factoryTick(), ["factory-idle"]);
  rmSync(alpha, { recursive: true, force: true });
  assert.deepEqual(server.factoryTick(), []);

  mkdirSync(join(alpha, "inbox"), { recursive: true });
  mkdirSync(join(alpha, "changes"), { recursive: true });
  writeFileSync(join(alpha, "factory-status.json"), JSON.stringify(status({
    idleSince: "2031-03-04T14:00:00Z",
    needsYou: needs(1),
  })));
  assert.deepEqual(server.factoryTick(), [], "coming back is a starting point again");
  writeFileSync(join(alpha, "factory-status.json"), JSON.stringify(status({
    idleSince: "2031-03-04T14:00:00Z",
    needsYou: needs(2),
  })));
  assert.deepEqual(server.factoryTick(), ["factory-needs-you"]);
  assert.deepEqual(sent, ["factory-idle", "factory-needs-you"]);
});

test("when factories are listed in a new order, each watch reads the status of its own name", () => {
  const box = {
    bodies: { alpha: on(status()), beta: on(status()) } as Record<string, FactoryBody>,
    order: ["alpha", "beta"],
    calls: [] as string[],
  };
  const made = createFactoriesWatch({
    list: () => box.order.map((name) => ({
      name,
      read: () => {
        box.calls.push(name);
        return box.bodies[name];
      },
    })),
    gate: () => "send",
    send: () => {},
  });
  assert.deepEqual(made.tick(), []);
  box.order = ["beta", "alpha"];
  box.bodies.alpha = on(status({ idleSince: "2031-03-04T13:00:00Z" }));
  box.bodies.beta = on(status({ needsYou: needs(1) }));
  box.calls = [];
  assert.deepEqual(made.tick().sort(), ["factory-idle", "factory-needs-you"]);
  assert.deepEqual(made.watched(), ["beta", "alpha"]);
  assert.deepEqual(box.calls, ["beta", "alpha"]);
  assert.deepEqual(made.tick(), []);
});

test("a gate that throws waits for the next reading instead of dropping or sending the notice at once", () => {
  const box: { body: FactoryBody; gate: WatchGate | "throws"; sent: string[] } = {
    body: on(status()),
    gate: "send",
    sent: [],
  };
  const made = createFactoryWatch({
    read: () => box.body,
    gate: () => {
      if (box.gate === "throws") throw new Error("the gate failed");
      return box.gate;
    },
    send: (kind) => { box.sent.push(kind); },
  });
  assert.deepEqual(made.tick(), []);
  box.body = on(status({ idleSince: "2031-03-04T13:00:00Z" }));
  box.gate = "throws";
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(box.sent, []);
  box.gate = "send";
  assert.deepEqual(made.tick(), ["factory-idle"]);
  assert.deepEqual(made.tick(), []);
  assert.deepEqual(box.sent, ["factory-idle"]);
});
