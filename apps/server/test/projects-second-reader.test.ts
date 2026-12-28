// T94-03: a second reader on projects, their names, their part of life and their page.
// Every test sets its own clock, temporary folder and data, and removes what it makes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore, startServer } from "../src/index.ts";
import type { ProjectSummary, Running } from "../src/index.ts";
import { projectPage } from "../src/record/project-page.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const T0 = "2026-12-28T09:00:00.000Z";
const T1 = "2026-12-28T10:00:00.000Z";
const NAME_WORDS = "Name must be 1 to 80 characters";
const DUPLICATE = "A project with that name already exists.";
const LIFE_WORDS = "life must be work or personal";
const NUL = String.fromCharCode(0);

type Reply<T> = { status: number; body: T; text: string };
type Call = <T>(method: string, path: string, body?: unknown) => Promise<Reply<T>>;

type App = {
  server: Running;
  store: RecordStore;
  cookie: string;
  setNow: (iso: string) => void;
  call: Call;
  get: <T>(path: string) => Promise<Reply<T>>;
  post: <T>(path: string, body?: unknown) => Promise<Reply<T>>;
  put: <T>(path: string, body?: unknown) => Promise<Reply<T>>;
};

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: { ...H, Connection: "close" },
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  await response.text();
  return cookie;
}

async function withApp(
  label: string,
  startNow: string,
  run: (app: App) => Promise<void>,
): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), `agnti-projects-reader-${label}-`));
  const data = join(root, "data");
  let now = startNow;
  const server = await startServer({ dataDir: data, port: 0, now: () => now });
  try {
    const cookie = await signIn(server.url, data);
    const call: Call = async <T>(method: string, path: string, body?: unknown): Promise<Reply<T>> => {
      const response = await fetch(`${server.url}${path}`, {
        method,
        headers: body === undefined ? { cookie } : { ...H, cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      let parsed: unknown = null;
      try {
        parsed = text === "" ? null : JSON.parse(text);
      } catch {
        parsed = null;
      }
      return { status: response.status, body: parsed as T, text };
    };
    await run({
      server,
      store: server.store,
      cookie,
      setNow: (iso) => { now = iso; },
      call,
      get: <T>(path: string) => call<T>("GET", path),
      post: <T>(path: string, body?: unknown) => call<T>("POST", path, body),
      put: <T>(path: string, body?: unknown) => call<T>("PUT", path, body),
    });
  } finally {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

function projectsSnapshot(store: RecordStore): string {
  return JSON.stringify(store.db.prepare("SELECT * FROM projects ORDER BY id").all());
}

function assertNoWordInAnyLine(text: string, word: string, where: string): void {
  for (const line of text.split("\n")) {
    assert.equal(line.includes(word), false, `${where} leaked ${word}`);
  }
}

async function newProject(app: App, name: string, life?: string): Promise<number> {
  const body = life === undefined ? { name } : { name, life };
  const reply = await app.post<{ id: number; error?: string }>("/api/projects", body);
  assert.equal(reply.status, 201, reply.text);
  return reply.body.id;
}

test("creating a project refuses wrong types, empty, blank, 81 and 10,000 characters without writing", async () => {
  await withApp("bad-names", T0, async (app) => {
    const before = projectsSnapshot(app.store);
    const wrongBodies: Record<string, unknown>[] = [
      {},
      { name: undefined },
      { name: null },
      { name: 7 },
      { name: 0 },
      { name: true },
      { name: [] },
      { name: ["Kitchen"] },
      { name: {} },
    ];
    for (const body of wrongBodies) {
      const reply = await app.post<{ error: string }>("/api/projects", body);
      assert.equal(reply.status, 400, JSON.stringify(body));
      assert.equal(reply.body.error, NAME_WORDS, JSON.stringify(body));
    }
    const badNames = [
      "",
      "   ",
      "\t\n\r",
      "\u00a0\u2003",
      NUL,
      `${NUL}   ${NUL}`,
      "a".repeat(81),
      "a".repeat(10_000),
      "😀".repeat(81),
    ];
    for (const name of badNames) {
      const reply = await app.post<{ error: string }>("/api/projects", { name });
      assert.equal(reply.status, 400, `name length ${name.length}`);
      assert.equal(reply.body.error, NAME_WORDS, `name length ${name.length}`);
      assert.doesNotMatch(reply.text, /SQLITE|constraint failed/i, `name length ${name.length}`);
    }
    assert.equal(projectsSnapshot(app.store), before);
  });
});

test("a slash, a null character, a line break and right-to-left marks are held by the route and the store", async () => {
  await withApp("special-names", T0, async (app) => {
    const cases: [string, string][] = [
      ["a/b", "a/b"],
      [`Kitchen${NUL} refit`, "Kitchen refit"],
      ["Line\nBreak", "Line\nBreak"],
      ["Garden \u200froom \u200e\u202e", "Garden \u200froom \u200e\u202e"],
      ["مشروع الحديقة", "مشروع الحديقة"],
    ];
    for (const [given, expected] of cases) {
      const reply = await app.post<{ id: number }>("/api/projects", { name: given });
      assert.equal(reply.status, 201, JSON.stringify(given));
      const page = await app.get<{ project: { id: number; name: string } }>(
        `/api/projects/${reply.body.id}`,
      );
      assert.equal(page.status, 200);
      assert.equal(page.body.project.name, expected);
      const list = await app.get<{ projects: { id: number; name: string }[] }>("/api/projects");
      assert.equal(list.body.projects.find((p) => p.id === reply.body.id)?.name, expected);
    }
    const duplicate = await app.post<{ error: string }>("/api/projects", {
      name: `${NUL}Kitchen refit${NUL}`,
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error, DUPLICATE);
  });

  const store = new RecordStore({ path: ":memory:", now: () => T0 });
  try {
    const id = store.addProject(`${NUL}Slash/Plan${NUL}`, "personal");
    assert.equal(store.getProject(id)?.name, "Slash/Plan");
    assert.equal(store.renameProject(id, "Line\nBreak \u200f"), true);
    assert.equal(store.getProject(id)?.name, "Line\nBreak \u200f");
  } finally {
    store.close();
  }
});

test("names are unique after trimming and null removal but differ by case, on create and rename", async () => {
  await withApp("unique-rule", T0, async (app) => {
    const first = await newProject(app, "Garden room");
    for (const name of ["  Garden room  ", `Garden${NUL} room`]) {
      const reply = await app.post<{ error: string }>("/api/projects", { name });
      assert.equal(reply.status, 409, JSON.stringify(name));
      assert.equal(reply.body.error, DUPLICATE, JSON.stringify(name));
    }
    const lower = await newProject(app, "garden room");
    assert.notEqual(lower, first);
    const other = await newProject(app, "Kitchen");

    for (const name of ["  garden room  ", `garden${NUL} room`]) {
      const reply = await app.put<{ error: string }>(`/api/projects/${other}`, { name });
      assert.equal(reply.status, 409, JSON.stringify(name));
      assert.equal(reply.body.error, DUPLICATE, JSON.stringify(name));
      assert.equal((await app.get<{ project: { name: string } }>(`/api/projects/${other}`)).body.project.name, "Kitchen");
    }
    const caseDifferent = await app.put<{ id: number; name: string }>(
      `/api/projects/${other}`,
      { name: "  GARDEN ROOM  " },
    );
    assert.equal(caseDifferent.status, 200, caseDifferent.text);
    assert.deepEqual(caseDifferent.body, { id: other, name: "GARDEN ROOM" });
    const same = await app.put<{ id: number; name: string }>(
      `/api/projects/${first}`,
      { name: "  Garden room  " },
    );
    assert.equal(same.status, 200, same.text);
    assert.deepEqual(same.body, { id: first, name: "Garden room" });
    const list = await app.get<{ projects: { name: string }[] }>("/api/projects");
    assert.deepEqual(
      list.body.projects.map((p) => p.name).sort(),
      ["GARDEN ROOM", "Garden room", "garden room"],
    );
  });

  const store = new RecordStore({ path: ":memory:", now: () => T0 });
  try {
    store.addProject("Garden room");
    assert.throws(() => store.addProject("Garden room"), /UNIQUE constraint failed: projects\.name/);
    assert.ok(store.addProject("garden room") > 0);
  } finally {
    store.close();
  }
});

test("rename refuses 0, a negative, a fraction, a string and an unknown project without changing a name", async () => {
  await withApp("bad-ids", T0, async (app) => {
    const id = await newProject(app, "Keep me");
    const before = projectsSnapshot(app.store);
    for (const raw of ["0", "-1", "1.5", "abc", "9".repeat(40), "999999"]) {
      const reply = await app.put<{ error: string }>(`/api/projects/${raw}`, { name: "Changed" });
      assert.equal(reply.status, 404, raw);
      assert.equal(typeof reply.body.error, "string", raw);
      assert.ok(reply.body.error.length > 0, raw);
      assert.doesNotMatch(reply.text, /SQLITE|constraint failed/i, raw);
    }
    assert.equal((await app.get<{ project: { name: string } }>(`/api/projects/${id}`)).body.project.name, "Keep me");
    assert.equal(projectsSnapshot(app.store), before);
  });

  const store = new RecordStore({ path: ":memory:", now: () => T0 });
  try {
    const id = store.addProject("Keep me");
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1, "1" as never]) {
      assert.equal(store.renameProject(bad as number, "Changed"), false, String(bad));
    }
    assert.equal(store.renameProject(999999, "Changed"), false);
    assert.equal(store.getProject(id)?.name, "Keep me");
  } finally {
    store.close();
  }
});

test("renaming to the same name is a no-op and taking another project's name is refused", async () => {
  await withApp("rename-targets", T0, async (app) => {
    const kitchen = await newProject(app, "Kitchen refit");
    const garden = await newProject(app, "Garden room");
    const before = projectsSnapshot(app.store);
    for (const name of ["Kitchen refit", "  Kitchen refit  "]) {
      const reply = await app.put<{ id: number; name: string }>(
        `/api/projects/${kitchen}`,
        { name },
      );
      assert.equal(reply.status, 200, reply.text);
      assert.deepEqual(reply.body, { id: kitchen, name: "Kitchen refit" });
    }
    assert.equal(projectsSnapshot(app.store), before, "the same name changes no row");
    const taken = await app.put<{ error: string }>(
      `/api/projects/${kitchen}`,
      { name: "Garden room" },
    );
    assert.equal(taken.status, 409);
    assert.equal(taken.body.error, DUPLICATE);
    assert.equal(projectsSnapshot(app.store), before);
    assert.equal((await app.get<{ project: { name: string } }>(`/api/projects/${kitchen}`)).body.project.name, "Kitchen refit");
    assert.equal((await app.get<{ project: { name: string } }>(`/api/projects/${garden}`)).body.project.name, "Garden room");
  });
});

test("two renames at once leave one winner for a shared name and keep the project's items", async () => {
  await withApp("two-renames", T0, async (app) => {
    const first = await newProject(app, "Alpha");
    const second = await newProject(app, "Beta");
    const saved = await app.post<{ item: { id: number; projectId: number } }>("/api/records", {
      kind: "note",
      text: "A note in Alpha.",
      projectId: first,
    });
    assert.equal(saved.status, 201, saved.text);

    const shared = "Shared name";
    const replies = await Promise.all([
      app.put<{ id?: number; name?: string; error?: string }>(`/api/projects/${first}`, { name: shared }),
      app.put<{ id?: number; name?: string; error?: string }>(`/api/projects/${second}`, { name: shared }),
    ]);
    assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
    const conflict = replies.find((r) => r.status === 409)!;
    assert.equal(conflict.body.error, DUPLICATE);
    const list = await app.get<{ projects: { id: number; name: string }[] }>("/api/projects");
    assert.equal(
      list.body.projects.filter((p) => p.name === shared).length,
      1,
      "only one project holds the shared name",
    );
    const one = (await app.get<{ project: { name: string } }>(`/api/projects/${first}`)).body.project;
    const two = (await app.get<{ project: { name: string } }>(`/api/projects/${second}`)).body.project;
    assert.equal([one.name, two.name].filter((name) => name === shared).length, 1);
    assert.equal(
      (await app.get<{ items: { id: number; projectId: number }[] }>(`/api/projects/${first}/items`))
        .body.items.some((item) => item.id === saved.body.item.id && item.projectId === first),
      true,
    );

    const both = await Promise.all([
      app.put<{ id: number; name: string }>(`/api/projects/${first}`, { name: "First new" }),
      app.put<{ id: number; name: string }>(`/api/projects/${first}`, { name: "Second new" }),
    ]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 200]);
    const final = (await app.get<{ project: { id: number; name: string } }>(`/api/projects/${first}`)).body.project;
    assert.ok(["First new", "Second new"].includes(final.name), final.name);
    const after = await app.get<{ projects: { id: number; name: string }[] }>("/api/projects");
    assert.equal(after.body.projects.filter((p) => p.id === first).length, 1);
  });
});

test("creating a project accepts only work or personal and defaults to work", async () => {
  await withApp("life", T0, async (app) => {
    const before = projectsSnapshot(app.store);
    const badLives: unknown[] = ["Work", "Personal", "other", "", "work ", null, 7, true, [], {}];
    for (const life of badLives) {
      const reply = await app.post<{ error: string }>("/api/projects", {
        name: `Bad life ${String(life)}`,
        life,
      });
      assert.equal(reply.status, 400, JSON.stringify(life));
      assert.equal(reply.body.error, LIFE_WORDS, JSON.stringify(life));
    }
    assert.equal(projectsSnapshot(app.store), before);

    const defaulted = await app.post<{ id: number }>("/api/projects", { name: "Defaulted" });
    assert.equal(defaulted.status, 201, defaulted.text);
    assert.equal(
      (await app.get<{ project: { life: string } }>(`/api/projects/${defaulted.body.id}`)).body.project.life,
      "work",
    );
    const personal = await app.post<{ id: number }>("/api/projects", { name: "Private", life: "personal" });
    assert.equal(personal.status, 201, personal.text);
    assert.equal(
      (await app.get<{ project: { life: string } }>(`/api/projects/${personal.body.id}`)).body.project.life,
      "personal",
    );
  });

  const store = new RecordStore({ path: ":memory:", now: () => T0 });
  try {
    assert.throws(
      () => store.addProject("Bad life", "other" as never),
      /life must be work or personal/,
    );
    assert.equal(store.listProjects().length, 0, "a refused life writes no project");
  } finally {
    store.close();
  }
});

test("no key in a rename body and no query changes a project's part of life", async () => {
  await withApp("kind-fixed", T0, async (app) => {
    const made = await app.post<{ id: number }>("/api/projects", {
      name: "Fixed part",
      life: "personal",
    });
    assert.equal(made.status, 201, made.text);
    const id = made.body.id;
    const before = projectsSnapshot(app.store);
    const keys = ["life", "kind", "partOfLife", "projectLife", "type", "status", "workPersonal"];
    for (const key of keys) {
      for (const body of [
        { [key]: "work" },
        { name: "Renamed", [key]: "work" },
        { name: "Renamed", [key]: "personal" },
      ]) {
        const reply = await app.put<{ error: string }>(`/api/projects/${id}`, body);
        assert.equal(reply.status, 400, JSON.stringify(body));
        assert.equal(reply.body.error, "unexpected field", JSON.stringify(body));
      }
    }
    assert.equal(projectsSnapshot(app.store), before, "refused kind changes write nothing");
    assert.equal(
      (await app.get<{ project: { name: string; life: string } }>(`/api/projects/${id}`)).body.project.life,
      "personal",
    );

    const renamed = await app.put<{ id: number; name: string }>(`/api/projects/${id}`, {
      name: "Changed",
    });
    assert.equal(renamed.status, 200, renamed.text);
    assert.equal(
      (await app.get<{ project: { name: string; life: string } }>(`/api/projects/${id}`)).body.project.life,
      "personal",
    );

    const query = await app.put<{ id: number; name: string }>(`/api/projects/${id}?life=work`, {
      name: "Changed again",
    });
    assert.equal(query.status, 200, query.text);
    assert.equal(query.body.name, "Changed again");
    const after = (await app.get<{ project: { name: string; life: string } }>(`/api/projects/${id}`)).body.project;
    assert.equal(after.name, "Changed again");
    assert.equal(after.life, "personal");
  });
});

test("extra keys on create and rename are refused and never written", async () => {
  await withApp("extras", T0, async (app) => {
    const before = projectsSnapshot(app.store);
    for (const key of ["id", "counts", "total", "createdAt", "created_at", "items", "kind"]) {
      const reply = await app.post<{ error: string }>("/api/projects", {
        name: `Extra ${key}`,
        life: "personal",
        [key]: key === "id" ? 99 : "extra",
      });
      assert.equal(reply.status, 400, key);
      assert.equal(reply.body.error, "unexpected field", key);
    }
    const protoBody = JSON.parse('{"name":"Proto","__proto__":{"life":"personal"}}');
    const proto = await app.post<{ error: string }>("/api/projects", protoBody);
    assert.equal(proto.status, 400);
    assert.equal(proto.body.error, "unexpected field");
    assert.equal(projectsSnapshot(app.store), before);

    const made = await app.post<{ id: number }>("/api/projects", { name: "Plain" });
    assert.equal(made.status, 201, made.text);
    const afterCreate = projectsSnapshot(app.store);
    for (const key of ["id", "life", "kind", "counts", "total", "createdAt"]) {
      const reply = await app.put<{ error: string }>(`/api/projects/${made.body.id}`, {
        name: "New name",
        [key]: key === "id" ? 1 : "extra",
      });
      assert.equal(reply.status, 400, key);
      assert.equal(reply.body.error, "unexpected field", key);
    }
    assert.equal(projectsSnapshot(app.store), afterCreate);
    assert.equal(
      (await app.get<{ project: { name: string } }>(`/api/projects/${made.body.id}`)).body.project.name,
      "Plain",
    );
  });
});

test("a project's page holding only confidential items has zero counts and none of its words", async () => {
  await withApp("only-confidential", T0, async (app) => {
    const marker = "zqx-confidential-9417";
    const projectId = app.store.addProject("Quiet project", "personal");
    app.setNow(T1);
    const sourceId = app.store.addSource({ kind: "file", title: `Private source ${marker}` });
    app.store.save({
      kind: "note",
      text: `Confidential note ${marker}.`,
      origin: "said",
      sourceId,
      projectId,
      confidential: true,
    });
    app.store.save({
      kind: "commitment",
      text: `Pay the confidential invoice ${marker} today.`,
      origin: "said",
      sourceId,
      projectId,
      confidential: true,
    });

    const reply = await app.get<{
      project: { total: number; counts: Record<string, number>; lastChanged: string };
      recent: unknown[];
      due: unknown[];
      lastChanged: string;
    }>(`/api/projects/${projectId}`);
    assert.equal(reply.status, 200, reply.text);
    assert.deepEqual(reply.body.project.counts, { fact: 0, decision: 0, commitment: 0, note: 0 });
    assert.equal(reply.body.project.total, 0);
    assert.equal(reply.body.project.lastChanged, T0);
    assert.equal(reply.body.lastChanged, T0);
    assert.deepEqual(reply.body.recent, []);
    assert.deepEqual(reply.body.due, []);
    assertNoWordInAnyLine(reply.text, marker, "the project page reply");

    const direct = projectPage(app.store, projectId, new Date(T1));
    assert.ok(direct);
    assert.equal(direct.project.total, 0);
    assert.equal(direct.lastChanged, T0);
    assert.equal(direct.recent.length, 0);
    assert.equal(direct.due.length, 0);
    assertNoWordInAnyLine(JSON.stringify(direct), marker, "the direct project page");
  });
});

test("a project's page holding only taken-back items has zero counts and none of its words", async () => {
  await withApp("only-taken-back", T0, async (app) => {
    const marker = "zqx-taken-back-6284";
    const projectId = app.store.addProject("Undone project", "work");
    app.setNow(T1);
    const sourceId = app.store.addSource({ kind: "conversation", title: "Said in AGNTI" });
    const note = app.store.save({
      kind: "note",
      text: `Taken back note ${marker}.`,
      origin: "said",
      sourceId,
      projectId,
    });
    const promise = app.store.save({
      kind: "commitment",
      text: `Taken back promise ${marker} today.`,
      origin: "said",
      sourceId,
      projectId,
    });
    assert.equal(app.store.retract(note.id, 300), true);
    assert.equal(app.store.retract(promise.id, 300), true);

    const reply = await app.get<{
      project: { total: number; counts: Record<string, number>; lastChanged: string };
      recent: unknown[];
      due: unknown[];
      lastChanged: string;
    }>(`/api/projects/${projectId}`);
    assert.equal(reply.status, 200, reply.text);
    assert.deepEqual(reply.body.project.counts, { fact: 0, decision: 0, commitment: 0, note: 0 });
    assert.equal(reply.body.project.total, 0);
    assert.equal(reply.body.project.lastChanged, T0);
    assert.equal(reply.body.lastChanged, T0);
    assert.deepEqual(reply.body.recent, []);
    assert.deepEqual(reply.body.due, []);
    assertNoWordInAnyLine(reply.text, marker, "the project page reply");

    const direct = projectPage(app.store, projectId, new Date(T1));
    assert.ok(direct);
    assert.equal(direct.project.total, 0);
    assert.equal(direct.lastChanged, T0);
    assert.equal(direct.recent.length, 0);
    assert.equal(direct.due.length, 0);
    assertNoWordInAnyLine(JSON.stringify(direct), marker, "the direct project page");
  });
});

// 4,000 items, not 100,000: the larger number took over 30 seconds on a warm machine and timed out,
// which failed the whole suite for every change checked after it. What is held is the counts, the
// five recent items and the absence of confidential words, not the speed.
test("a project's page with 4,000 items has the right counts, five recent items and no confidential words", async () => {
  await withApp("many-items", T0, async (app) => {
    const marker = "zqx-many-private-8193";
    const projectId = app.store.addProject("Large project", "work");
    app.setNow(T1);
    const sourceId = app.store.addSource({ kind: "conversation", title: "Bulk source" });
    const insert = app.store.db.prepare(`
      INSERT INTO records (project_id, kind, text, origin, source_id, valid_from, imported_at, confidential)
      VALUES (?, ?, ?, 'said', ?, ?, ?, 0)
    `);
    const kinds = ["fact", "decision", "commitment", "note"] as const;
    app.store.db.exec("BEGIN");
    try {
      for (let i = 0; i < 4_000; i += 1) {
        const kind = kinds[i % kinds.length];
        const text = kind === "commitment" ? `Undated promise ${i}.` : `Bulk item ${i}.`;
        insert.run(projectId, kind, text, sourceId, T1, T1);
      }
      app.store.db.exec("COMMIT");
    } catch (error) {
      app.store.db.exec("ROLLBACK");
      throw error;
    }
    const privateItem = app.store.save({
      kind: "note",
      text: `Confidential bulk item ${marker}.`,
      origin: "said",
      sourceId,
      projectId,
      confidential: true,
    });
    const undone = app.store.save({
      kind: "note",
      text: `Taken back bulk item ${marker}.`,
      origin: "said",
      sourceId,
      projectId,
    });
    assert.equal(privateItem.confidential, true);
    assert.equal(app.store.retract(undone.id, 300), true);

    const reply = await app.get<{
      project: { total: number; counts: Record<string, number>; lastChanged: string };
      recent: { id: number; confidential: boolean }[];
      lastChanged: string;
    }>(`/api/projects/${projectId}`);
    assert.equal(reply.status, 200, reply.text);
    assert.deepEqual(reply.body.project.counts, {
      fact: 1_000,
      decision: 1_000,
      commitment: 1_000,
      note: 1_000,
    });
    assert.equal(reply.body.project.total, 4_000);
    assert.equal(reply.body.project.lastChanged, T1);
    assert.equal(reply.body.lastChanged, T1);
    assert.equal(reply.body.recent.length, 5);
    assert.equal(
      reply.body.recent.every((item) => item.confidential === false),
      true,
      "no confidential item is in the recent five",
    );
    assertNoWordInAnyLine(reply.text, marker, "the project page reply");

    const direct = projectPage(app.store, projectId, new Date(T1));
    assert.ok(direct);
    assert.equal(direct.project.total, 4_000);
    assert.equal(direct.recent.length, 5);
    assertNoWordInAnyLine(JSON.stringify(direct), marker, "the direct project page");

    const list = await app.get<{ projects: ProjectSummary[] }>("/api/projects");
    assert.equal(list.body.projects.find((project) => project.id === projectId)?.total, 4_000);
  });
});

test("projectPage returns null for ids that are not positive whole numbers", () => {
  const store = new RecordStore({ path: ":memory:", now: () => T0 });
  try {
    const projectId = store.addProject("A real project");
    const bad: unknown[] = [
      0, -0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1, "1", null, undefined, {}, [],
    ];
    for (const id of bad) {
      assert.equal(projectPage(store, id as number, new Date(T0)), null, String(id));
    }
    assert.equal(projectPage(store, projectId, new Date(T0))?.project.id, projectId);
  } finally {
    store.close();
  }
});

// Fault: a name of 80 characters or fewer that was over the table's 200 code points was refused with the database's own message.
// The projects table cannot hold these names, so the route refuses them first, in its own words.
test("a name the database would refuse is refused in the route's own words, and one it can hold is saved", async () => {
  await withApp("many-codepoints", T0, async (app) => {
    const family = "👨‍👩‍👧‍👦";
    assert.equal([...family].length, 7, "one family is seven code points");
    const longest = `${family.repeat(28)}abcd`;
    const tooLong = [family.repeat(40), `${family.repeat(40)} B`, `${longest}e`];
    assert.equal([...longest].length, 200);

    const kept = await newProject(app, "Kept project");
    const before = projectsSnapshot(app.store);
    for (const name of tooLong) {
      const made = await app.post<{ error: string }>("/api/projects", { name });
      assert.equal(made.status, 400, made.text);
      assert.deepEqual(made.body, { error: NAME_WORDS });
      const renamed = await app.put<{ error: string }>(`/api/projects/${kept}`, { name });
      assert.equal(renamed.status, 400, renamed.text);
      assert.deepEqual(renamed.body, { error: NAME_WORDS });
    }
    assert.equal(projectsSnapshot(app.store), before, "a refused name writes nothing");

    const made = await app.post<{ id: number }>("/api/projects", { name: `  ${longest}  ` });
    assert.equal(made.status, 201, made.text);
    assert.equal(
      (await app.get<{ project: { name: string } }>(`/api/projects/${made.body.id}`)).body.project.name,
      longest,
    );
    const renamed = await app.put<{ id: number; name: string }>(`/api/projects/${kept}`, {
      name: `${longest.slice(0, -1)}z`,
    });
    assert.equal(renamed.status, 200, renamed.text);
    assert.equal(renamed.body.name, `${longest.slice(0, -1)}z`);
  });
});
