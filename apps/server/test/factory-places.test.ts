// T70-01: more than one factory. One folder for each factory, found by name, never by a path.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  FACTORIES_NOT_ABSOLUTE,
  FACTORIES_UNREADABLE,
  FACTORY_NAME,
  MAX_FACTORIES,
  NO_SUCH_FACTORY,
  SINGLE_FACTORY,
  factoriesSetting,
  factoryPlaces,
  factorySummary,
  listFactories,
} from "../src/factory/places.ts";
import { settingByName } from "../src/settings/registry.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NONE = { factoryFile: null, factoryInbox: null, factoryChanges: null };

const DIFF = [
  "diff --git a/docs/notes.md b/docs/notes.md",
  "index 1111111..2222222 100644",
  "--- a/docs/notes.md",
  "+++ b/docs/notes.md",
  "@@ -1,2 +1,2 @@",
  " one",
  "-two",
  "+two, changed",
  "",
].join("\n");

type T = { after: (fn: () => void | Promise<void>) => void };

function tempDir(t: T): string {
  const dir = mkdtempSync(join(tmpdir(), "agnti-factory-places-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function status(loop: string, passed: number) {
  return {
    updatedAt: "2026-12-26T21:00:00Z",
    loop,
    today: { passed, failed: 0 },
    tasks: [{ id: "T90-01", title: "Write the notes", state: "running" }],
  };
}

/** Makes one factory's folder with its three places and returns the folder. */
function makeFactory(root: string, name: string, loop = "running", passed = 1): string {
  const folder = join(root, name);
  mkdirSync(folder);
  mkdirSync(join(folder, "inbox"));
  mkdirSync(join(folder, "changes"));
  writeFileSync(join(folder, "factory-status.json"), JSON.stringify(status(loop, passed)));
  return folder;
}

function taskInput() {
  return {
    title: "Queue a task for one factory",
    goal: "Write one task file so that factory can pick it up.",
    doneLooksLike: ["A task file waits in that factory's inbox."],
    mayTouch: ["docs/notes.md"],
    doneWhen: ["node --test apps/server/test/factory-places.test.ts"],
  };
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

test("the setting is known, is a path and is kept in the file", () => {
  const setting = settingByName("AGNTI_FACTORIES");
  assert.ok(setting);
  assert.equal(setting?.type, "path");
  assert.equal(factoriesSetting({ factories: "  /srv/factories  " }), "/srv/factories");
  assert.equal(factoriesSetting({ factories: "   " }), null);
  assert.equal(factoriesSetting({ factories: null }), null);
});

test("a factory's name is small letters, digits and hyphens", () => {
  for (const good of ["a", "desk-two", "cloud-runner-3", "0", "a".repeat(41)]) {
    assert.equal(FACTORY_NAME.test(good), true, good);
  }
  for (const bad of ["", "-a", "Desk", "a_b", "a.b", "a/b", "..", ".", "a b", "a".repeat(42), "é", "a\n", "%2e%2e"]) {
    assert.equal(FACTORY_NAME.test(bad), false, JSON.stringify(bad));
  }
});

test("with nothing set there is no factory, and the first is one with nothing set", () => {
  assert.deepEqual(listFactories({ ...NONE, factories: null }), { factories: [], more: 0, problem: null });
  const pick = factoryPlaces({ ...NONE, factories: null }, null);
  assert.deepEqual(pick, { ok: true, places: { name: SINGLE_FACTORY, file: null, inbox: null, changes: null } });
});

test("the single settings are one factory named factory, and it is first", (t) => {
  const root = tempDir(t);
  makeFactory(root, "alpha");
  const opts = { factoryFile: "/srv/one/status.json", factoryInbox: "/srv/one/inbox", factoryChanges: null, factories: root };
  const list = listFactories(opts);
  assert.deepEqual(list.factories.map((f) => f.name), [SINGLE_FACTORY, "alpha"]);
  assert.deepEqual(list.factories[0], { name: SINGLE_FACTORY, file: "/srv/one/status.json", inbox: "/srv/one/inbox", changes: null });
  const first = factoryPlaces(opts, null);
  assert.equal(first.ok && first.places.name, SINGLE_FACTORY);
});

test("each real folder with a fitting name is a factory, in name order, with fixed places", (t) => {
  const root = tempDir(t);
  makeFactory(root, "zeta");
  makeFactory(root, "alpha");
  makeFactory(root, "m-2");
  const list = listFactories({ ...NONE, factories: root });
  assert.equal(list.problem, null);
  assert.equal(list.more, 0);
  assert.deepEqual(list.factories.map((f) => f.name), ["alpha", "m-2", "zeta"]);
  assert.deepEqual(list.factories[0], {
    name: "alpha",
    file: join(root, "alpha", "factory-status.json"),
    inbox: join(root, "alpha", "inbox"),
    changes: join(root, "alpha", "changes"),
  });
  const first = factoryPlaces({ ...NONE, factories: root }, null);
  assert.equal(first.ok && first.places.name, "alpha");
});

test("a link, a file and a folder with another kind of name are passed over", (t) => {
  const root = tempDir(t);
  const outside = tempDir(t);
  makeFactory(outside, "elsewhere");
  makeFactory(root, "real");
  symlinkSync(join(outside, "elsewhere"), join(root, "linked"));
  writeFileSync(join(root, "a-file"), "not a folder\n");
  mkdirSync(join(root, "Upper"));
  mkdirSync(join(root, "under_score"));
  mkdirSync(join(root, ".hidden"));
  mkdirSync(join(root, "-dash"));
  const list = listFactories({ ...NONE, factories: root });
  assert.deepEqual(list.factories.map((f) => f.name), ["real"]);
  for (const name of ["linked", "a-file", "Upper", "under_score", ".hidden", "-dash"]) {
    assert.deepEqual(factoryPlaces({ ...NONE, factories: root }, name), { ok: false, status: 404, error: NO_SUCH_FACTORY }, name);
  }
});

test("a name that is not listed is never turned into a path", (t) => {
  const root = tempDir(t);
  makeFactory(root, "real");
  const opts = { ...NONE, factories: root };
  for (const name of ["", "..", "../real", "real/..", "real/inbox", "/etc", "real\u0000", "REAL", "Real", "nope", " real", "real "]) {
    assert.deepEqual(factoryPlaces(opts, name), { ok: false, status: 404, error: NO_SUCH_FACTORY }, JSON.stringify(name));
  }
  const good = factoryPlaces(opts, "real");
  assert.equal(good.ok && good.places.inbox, join(root, "real", "inbox"));
});

test("a folder named factory gives way to the single settings, and is used without them", (t) => {
  const root = tempDir(t);
  makeFactory(root, "factory");
  makeFactory(root, "other");
  const withSingle = listFactories({ factoryFile: "/srv/one/status.json", factoryInbox: null, factoryChanges: null, factories: root });
  assert.deepEqual(withSingle.factories.map((f) => f.name), ["factory", "other"]);
  assert.equal(withSingle.factories[0].file, "/srv/one/status.json");
  assert.equal(withSingle.more, 0);
  const without = listFactories({ ...NONE, factories: root });
  assert.deepEqual(without.factories.map((f) => f.name), ["factory", "other"]);
  assert.equal(without.factories[0].file, join(root, "factory", "factory-status.json"));
});

test("at most twenty factories are listed and the rest are counted", (t) => {
  const root = tempDir(t);
  for (let i = 0; i < MAX_FACTORIES + 3; i += 1) mkdirSync(join(root, `f-${String(i).padStart(2, "0")}`));
  const list = listFactories({ ...NONE, factories: root });
  assert.equal(list.factories.length, MAX_FACTORIES);
  assert.equal(list.more, 3);
  assert.equal(list.factories[MAX_FACTORIES - 1].name, "f-19");
  assert.deepEqual(factoryPlaces({ ...NONE, factories: root }, "f-22"), { ok: false, status: 404, error: NO_SUCH_FACTORY });
  const withSingle = listFactories({ factoryFile: "/srv/one/status.json", factoryInbox: null, factoryChanges: null, factories: root });
  assert.equal(withSingle.factories.length, MAX_FACTORIES);
  assert.equal(withSingle.more, 4);
});

test("a factories folder that is not absolute, is missing, is a file or is a link is a plain problem", (t) => {
  const dir = tempDir(t);
  const real = join(dir, "real");
  mkdirSync(real);
  makeFactory(real, "alpha");
  const file = join(dir, "a-file");
  writeFileSync(file, "x\n");
  const link = join(dir, "link");
  symlinkSync(real, link);
  assert.deepEqual(listFactories({ ...NONE, factories: "relative/folder" }), { factories: [], more: 0, problem: FACTORIES_NOT_ABSOLUTE });
  for (const bad of [join(dir, "missing"), file, link]) {
    assert.deepEqual(listFactories({ ...NONE, factories: bad }), { factories: [], more: 0, problem: FACTORIES_UNREADABLE }, bad);
  }
  for (const words of [FACTORIES_NOT_ABSOLUTE, FACTORIES_UNREADABLE, NO_SUCH_FACTORY]) {
    assert.equal(words.includes("/"), false);
  }
  // The single factory is still there when the folder cannot be used.
  const list = listFactories({ factoryFile: "/srv/one/status.json", factoryInbox: null, factoryChanges: null, factories: link });
  assert.deepEqual(list.factories.map((f) => f.name), [SINGLE_FACTORY]);
  assert.equal(list.problem, FACTORIES_UNREADABLE);
});

test("the summary of a status is a few counts and never a path", () => {
  assert.deepEqual(factorySummary({ on: false }), { on: false });
  assert.deepEqual(factorySummary({ on: true, problem: "the factory file cannot be read" }), { on: true, problem: "the factory file cannot be read" });
  const summary = factorySummary({
    on: true,
    status: {
      updatedAt: "2026-12-26T21:00:00Z",
      loop: "paused",
      today: { passed: 4, failed: 1 },
      tasks: [],
      running: [{ id: "T90-01", title: "One", lane: 1, seconds: 5 } as never],
      waiting: { total: 2, files: 3, added: 4, removed: 1, changes: [{} as never, {} as never] },
      needsYou: [{} as never],
    },
  });
  assert.deepEqual(summary, { on: true, loop: "paused", updatedAt: "2026-12-26T21:00:00Z", running: 1, waiting: 2, needsYou: 1 });
});

test("the routes list every factory and speak to the one that is named", async (t) => {
  const dir = tempDir(t);
  const root = join(dir, "factories");
  mkdirSync(root);
  const alpha = makeFactory(root, "alpha", "running", 3);
  const beta = makeFactory(root, "beta", "stopped", 7);
  writeFileSync(join(alpha, "changes", "T90-01-notes.diff"), DIFF);
  writeFileSync(join(beta, "changes", "T90-02-other.diff"), DIFF);
  const data = join(dir, "data");
  const server = await startServer({ dataDir: data, port: 0, ...NONE, factories: root });
  t.after(async () => { await server.close(); });

  for (const path of ["/api/factories", "/api/factory?factory=beta", "/api/factory/tasks?factory=beta"]) {
    assert.equal((await call(server.url, "GET", path, null)).status, 401, path);
  }
  const cookie = await signIn(server.url, data);

  const list = await call(server.url, "GET", "/api/factories", cookie);
  assert.equal(list.status, 200);
  assert.deepEqual(list.body, {
    factories: [
      { name: "alpha", on: true, loop: "running", updatedAt: "2026-12-26T21:00:00Z", running: 0, waiting: 0, needsYou: 0 },
      { name: "beta", on: true, loop: "stopped", updatedAt: "2026-12-26T21:00:00Z", running: 0, waiting: 0, needsYou: 0 },
    ],
    more: 0,
    problem: null,
  });
  assert.equal(list.text.includes(root), false);

  // No name: the first factory. A name: that factory.
  assert.equal((await call(server.url, "GET", "/api/factory", cookie)).body.status.today.passed, 3);
  assert.equal((await call(server.url, "GET", "/api/factory?factory=alpha", cookie)).body.status.today.passed, 3);
  assert.equal((await call(server.url, "GET", "/api/factory?factory=beta", cookie)).body.status.today.passed, 7);

  // A name that is not listed: 404 on every factory route, and no path in the answer.
  for (const name of ["nope", "..", "%2e%2e", "..%2Falpha", "Alpha", "alpha%2Finbox", ""]) {
    for (const [method, path, body] of [
      ["GET", "/api/factory", undefined],
      ["GET", "/api/factory/tasks", undefined],
      ["POST", "/api/factory/tasks", taskInput()],
      ["GET", "/api/factory/changes", undefined],
      ["GET", "/api/factory/changes/T90-01-notes", undefined],
      ["PUT", "/api/factory/changes/T90-01-notes/mark", { mark: "looks-right", note: "" }],
    ] as const) {
      const reply = await call(server.url, method, `${path}?factory=${name}`, cookie, body);
      assert.equal(reply.status, 404, `${method} ${path} ${name}`);
      assert.deepEqual(reply.body, { error: NO_SUCH_FACTORY });
    }
  }
  assert.deepEqual(readdirSync(join(alpha, "inbox")), []);
  assert.deepEqual(readdirSync(join(beta, "inbox")), []);

  // A task queued for beta waits in beta's inbox and nowhere else.
  const queued = await call(server.url, "POST", "/api/factory/tasks?factory=beta", cookie, taskInput());
  assert.equal(queued.status, 201, queued.text);
  const taskName = queued.body.task.name as string;
  assert.equal(existsSync(join(beta, "inbox", taskName)), true);
  assert.deepEqual(readdirSync(join(alpha, "inbox")), []);
  assert.deepEqual((await call(server.url, "GET", "/api/factory/tasks?factory=beta", cookie)).body.tasks.map((x: any) => x.name), [taskName]);
  assert.deepEqual((await call(server.url, "GET", "/api/factory/tasks?factory=alpha", cookie)).body.tasks, []);
  const held = await call(server.url, "POST", `/api/factory/tasks/${taskName}/hold?factory=beta`, cookie, {});
  assert.equal(held.status, 200, held.text);
  assert.equal(existsSync(join(beta, "inbox", `HOLD-${taskName}`)), true);
  assert.equal((await call(server.url, "POST", `/api/factory/tasks/${taskName}/hold?factory=alpha`, cookie, {})).status, 404);

  // A change is read from the factory that holds it, and only there.
  assert.equal((await call(server.url, "GET", "/api/factory/changes/T90-02-other?factory=beta", cookie)).status, 200);
  assert.equal((await call(server.url, "GET", "/api/factory/changes/T90-02-other?factory=alpha", cookie)).status, 404);
  assert.equal((await call(server.url, "GET", "/api/factory/changes/T90-02-other", cookie)).status, 404);
  assert.equal((await call(server.url, "GET", "/api/factory/changes/T90-01-notes", cookie)).status, 200);

  // A mark is kept in the named factory's own inbox.
  const marked = await call(server.url, "PUT", "/api/factory/changes/T90-02-other/mark?factory=beta", cookie, { mark: "set-aside", note: "Not this week." });
  assert.equal(marked.status, 200, marked.text);
  assert.equal(existsSync(join(beta, "inbox", "review-marks.json")), true);
  assert.equal(existsSync(join(alpha, "inbox", "review-marks.json")), false);
  const betaMarks = await call(server.url, "GET", "/api/factory/changes?factory=beta", cookie);
  assert.deepEqual(betaMarks.body.marks.map((m: any) => [m.task, m.mark]), [["T90-02-other", "set-aside"]]);
  assert.deepEqual((await call(server.url, "GET", "/api/factory/changes?factory=alpha", cookie)).body.marks, []);
  assert.equal((await call(server.url, "PUT", "/api/factory/changes/T90-02-other/mark?factory=alpha", cookie, { mark: "looks-right", note: "" })).status, 404);
});

test("with only the single settings every route behaves as it did, and the list has one factory", async (t) => {
  const dir = tempDir(t);
  const inbox = join(dir, "inbox");
  const changes = join(dir, "changes");
  mkdirSync(inbox);
  mkdirSync(changes);
  const file = join(dir, "status.json");
  writeFileSync(file, JSON.stringify(status("running", 5)));
  writeFileSync(join(changes, "T90-01-notes.diff"), DIFF);
  const data = join(dir, "data");
  const server = await startServer({ dataDir: data, port: 0, factoryFile: file, factoryInbox: inbox, factoryChanges: changes, factories: null });
  const off = await startServer({ dataDir: join(dir, "data-off"), port: 0, ...NONE, factories: null });
  t.after(async () => { await server.close(); await off.close(); });
  const cookie = await signIn(server.url, data);

  const list = await call(server.url, "GET", "/api/factories", cookie);
  assert.deepEqual(list.body.factories.map((f: any) => f.name), [SINGLE_FACTORY]);
  assert.equal(list.body.problem, null);
  assert.equal((await call(server.url, "GET", "/api/factory", cookie)).body.status.today.passed, 5);
  assert.equal((await call(server.url, "GET", "/api/factory?factory=factory", cookie)).body.status.today.passed, 5);
  assert.equal((await call(server.url, "GET", "/api/factory?factory=other", cookie)).status, 404);
  assert.equal((await call(server.url, "GET", "/api/factory/changes/T90-01-notes", cookie)).status, 200);
  assert.equal((await call(server.url, "POST", "/api/factory/tasks", cookie, taskInput())).status, 201);
  assert.equal(readdirSync(inbox).length, 1);

  const offCookie = await signIn(off.url, join(dir, "data-off"));
  assert.deepEqual((await call(off.url, "GET", "/api/factories", offCookie)).body, { factories: [], more: 0, problem: null });
  assert.deepEqual((await call(off.url, "GET", "/api/factory", offCookie)).body, { on: false });
  assert.equal((await call(off.url, "GET", "/api/factory/tasks", offCookie)).status, 409);
  assert.equal((await call(off.url, "GET", "/api/factory/changes/T90-01-notes", offCookie)).status, 409);
});

test("a factory whose folder is swapped for a link after it was listed is no longer a factory", (t) => {
  const root = tempDir(t);
  const outside = tempDir(t);
  makeFactory(outside, "elsewhere");
  makeFactory(root, "alpha");
  const opts = { ...NONE, factories: root };
  assert.equal(factoryPlaces(opts, "alpha").ok, true);
  rmSync(join(root, "alpha"), { recursive: true, force: true });
  symlinkSync(join(outside, "elsewhere"), join(root, "alpha"));
  assert.deepEqual(factoryPlaces(opts, "alpha"), { ok: false, status: 404, error: NO_SUCH_FACTORY });
});
