// T94-02: a second reader on search through GET /api/search and the record store.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore, startServer } from "../src/index.ts";
import type { Hit, Item, Running, SaveInput } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-28T09:00:00.000Z";
const DB_ERROR = /SQLITE|LIKE or GLOB|syntax error|no such column|constraint failed|database is locked/i;

type Call = <T>(path: string, init?: RequestInit) => Promise<{ status: number; body: T; text: string }>;

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  await response.text();
  return cookie;
}

async function withServer(
  label: string,
  run: (ctx: { server: Running; call: Call; data: string }) => Promise<void>,
  now: () => string = () => NOW,
): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), `agnti-search-reader-${label}-`));
  const data = join(root, "data");
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: data, port: 0, now });
    const cookie = await signIn(server.url, data);
    const call = async <T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T; text: string }> => {
      const response = await fetch(`${server!.url}${path}`, {
        ...init,
        headers: {
          ...H,
          Origin: server!.url,
          cookie,
          ...((init.headers as Record<string, string> | undefined) ?? {}),
        },
        signal: init.signal ?? AbortSignal.timeout(10_000),
      });
      const text = await response.text();
      return {
        status: response.status,
        body: (text === "" ? null : JSON.parse(text)) as T,
        text,
      };
    };
    await run({ server, call, data });
  } finally {
    if (server) await server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

async function save(
  call: Call,
  text: string,
  extra: Record<string, unknown> = {},
): Promise<Item> {
  const response = await call<{ item: Item; undoUntil: string }>("/api/records", {
    method: "POST",
    body: JSON.stringify({ kind: "note", text, ...extra }),
  });
  assert.equal(response.status, 201, text);
  return response.body.item;
}

function openStore(t: TestContext, now: () => string = () => NOW): RecordStore {
  const root = mkdtempSync(join(tmpdir(), "agnti-search-reader-store-"));
  const record = new RecordStore({ path: join(root, "record.sqlite"), now });
  t.after(() => {
    try {
      record.close();
    } catch {
      // The test may already have closed the store.
    }
    rmSync(root, { recursive: true, force: true });
  });
  return record;
}

function seedStore(record: RecordStore, text = "The roof cedar bench is ready.") {
  const project = record.addProject("Garden", "personal");
  const other = record.addProject("Kitchen", "work");
  const source = record.addSource({
    kind: "conversation",
    title: "Said in AGNTI",
    locator: "app",
  });
  const item = record.save({
    kind: "note",
    text,
    origin: "said",
    sourceId: source,
    projectId: project,
  });
  return { project, other, source, item };
}

function note(
  record: RecordStore,
  source: number,
  text: string,
  extra: Partial<SaveInput> = {},
): Item {
  return record.save({ kind: "note", text, origin: "said", sourceId: source, ...extra });
}

test("search treats engine words, punctuation, marks, brackets and colons as plain words", async (t) => {
  await withServer("plain-words", async ({ call }) => {
    const item = await save(call, "The roof plan is ready for the garden bench.");
    const queries = [
      "!!!", "...", "???", "OR", "NOT", "NEAR", "NEAR(roof garden)",
      "*", "^", '"', '"roof', 'garden"', "roof:garden", "text:roof",
      "records_fts:text", "(", ")", "[", "]", "{", "}", "roof OR garden",
      "NOT roof", "roof AND plan", "\\", "%", "_", "100%", "a-b", "+roof",
      "\u0000",
    ];
    for (const q of queries) {
      const response = await call<{ hits?: unknown[]; error?: string }>(
        `/api/search?q=${encodeURIComponent(q)}`,
      );
      assert.equal(response.status, 200, JSON.stringify(q));
      assert.deepEqual(Object.keys(response.body), ["hits"], JSON.stringify(q));
      assert.equal(Array.isArray(response.body.hits), true, JSON.stringify(q));
      assert.equal(response.body.error, undefined, JSON.stringify(q));
      assert.doesNotMatch(response.text, DB_ERROR, JSON.stringify(q));
    }

    const and = await call<{ hits: Hit[] }>(`/api/search?q=${encodeURIComponent("AND")}`);
    assert.equal(and.status, 200);
    assert.deepEqual(and.body.hits, []);
    const colon = await call<{ hits: Hit[] }>(`/api/search?q=${encodeURIComponent("text:roof")}`);
    assert.ok(colon.body.hits.some((hit) => hit.item.id === item.id));

    const record = openStore(t);
    const { source } = seedStore(record, "The roof plan is ready for the garden bench.");
    for (const q of queries) {
      const hits = record.search(q);
      assert.equal(Array.isArray(hits), true, JSON.stringify(q));
      assert.ok(hits.length <= 20, JSON.stringify(q));
    }
    assert.ok(record.search("text:roof").some((hit) => hit.item.source.id === source));
  });
});

test("right-to-left marks and emoji search as plain text without crashing", async (t) => {
  await withServer("marks-emoji", async ({ call }) => {
    const emojiItem = await save(call, "The shed plan is ready 🍂");
    const roofItem = await save(call, "The roof uses cedar boards.");

    const rtl = await call<{ hits: Hit[] }>(
      `/api/search?q=${encodeURIComponent("\u200froof")}`,
    );
    assert.equal(rtl.status, 200);
    assert.ok(rtl.body.hits.some((hit) => hit.item.id === roofItem.id));

    const marksOnly = await call<{ hits: unknown[] }>(
      `/api/search?q=${encodeURIComponent("\u200e\u200f\u202e")}`,
    );
    assert.equal(marksOnly.status, 200);
    assert.deepEqual(Object.keys(marksOnly.body), ["hits"]);

    const emoji = await call<{ hits: Hit[] }>(`/api/search?q=${encodeURIComponent("🍂")}`);
    assert.equal(emoji.status, 200);
    assert.ok(emoji.body.hits.some((hit) => hit.item.id === emojiItem.id));

    const twoEmoji = await call<{ hits: unknown[] }>(
      `/api/search?q=${encodeURIComponent("🍂🍂")}`,
    );
    assert.equal(twoEmoji.status, 200);
    assert.equal(Array.isArray(twoEmoji.body.hits), true);
    assert.doesNotMatch(twoEmoji.text, DB_ERROR);
  });

  const record = openStore(t);
  const { source } = seedStore(record, "The shed plan is ready 🍂 and the roof cedar.");
  assert.ok(record.search("\u200froof").some((hit) => hit.item.source.id === source));
  assert.ok(record.search("🍂").some((hit) => hit.item.source.id === source));
  assert.doesNotThrow(() => record.search("\u200e\u200f\u202e"));
  assert.equal(Array.isArray(record.search("🍂🍂")), true);
});

test("a search query of 100,000 characters is refused and the server stays up", async () => {
  await withServer("huge-route", async ({ call, server }) => {
    const response = await call<{ error?: unknown; hits?: unknown }>(
      `/api/search?q=${"a".repeat(100_000)}`,
    );
    assert.ok(response.status === 400 || response.status === 431, `status ${response.status}`);
    assert.equal(typeof response.body.error, "string");
    assert.equal(Array.isArray(response.body.hits), false);
    assert.doesNotMatch(response.text, DB_ERROR);

    const health = await fetch(`${server.url}/api/health`);
    assert.equal(health.status, 200);
    await health.text();
  });
});

test("the record store handles a query of 100,000 characters without throwing a database error", (t) => {
  const record = openStore(t);
  const { source } = seedStore(record);
  note(record, source, "The roof plan is ready.");
  assert.deepEqual(record.search("a".repeat(100_000)), []);
});

test("a query with null characters never matches every item as exact", async (t) => {
  const record = openStore(t);
  const { source } = seedStore(record);
  note(record, source, "The roof plan is ready.");
  assert.deepEqual(record.search("\u0000\u0000"), []);
  assert.deepEqual(record.search("\u0000\u0000not-a-word"), []);

  await withServer("null-query", async ({ call }) => {
    const response = await call<{ hits: unknown[] }>(
      `/api/search?q=${encodeURIComponent("\u0000\u0000not-a-word")}`,
    );
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { hits: [] });
  });
});

test("search project filters refuse wrong values, twice, empty and out-of-range numbers plainly", async (t) => {
  await withServer("filters", async ({ call }) => {
    const project = await call<{ id: number }>("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name: "Garden", life: "personal" }),
    });
    const other = await call<{ id: number }>("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name: "Kitchen", life: "work" }),
    });
    assert.equal(project.status, 201);
    assert.equal(other.status, 201);
    const first = await save(call, "Roof note in the garden.", { projectId: project.body.id });
    const second = await save(call, "Roof note in the kitchen.", { projectId: other.body.id });

    const badValues = [
      "abc", "1.5", "0", "-1", "1e2", "+1", " 1", "NaN", "Infinity",
      "true", "null", "{}", "%00", String(Number.MAX_SAFE_INTEGER + 1),
      "999999999999999999999", "01abc",
    ];
    for (const value of badValues) {
      const response = await call<{ error: string }>(
        `/api/search?q=roof&project=${encodeURIComponent(value)}`,
      );
      assert.equal(response.status, 400, JSON.stringify(value));
      assert.deepEqual(response.body, { error: "project must be a project number" }, JSON.stringify(value));
      assert.doesNotMatch(response.text, DB_ERROR);
    }

    const empty = await call<{ hits: Hit[] }>("/api/search?q=roof&project=");
    assert.equal(empty.status, 200);
    assert.deepEqual(new Set(empty.body.hits.map((hit) => hit.item.id)), new Set([first.id, second.id]));

    const unknown = await call<{ error: string }>(
      `/api/search?q=roof&project=${Number.MAX_SAFE_INTEGER}`,
    );
    assert.equal(unknown.status, 404);
    assert.deepEqual(unknown.body, { error: "no such project" });

    const twice = await call<{ hits: Hit[] }>(
      `/api/search?q=roof&project=${project.body.id}&project=${other.body.id}`,
    );
    assert.equal(twice.status, 200);
    assert.deepEqual(twice.body.hits.map((hit) => hit.item.id), [first.id]);

    const badFirst = await call<{ error: string }>(
      `/api/search?q=roof&project=abc&project=${project.body.id}`,
    );
    assert.equal(badFirst.status, 400);
    assert.deepEqual(badFirst.body, { error: "project must be a project number" });

    const emptyTwice = await call<{ hits: Hit[] }>("/api/search?q=roof&project=&project=");
    assert.equal(emptyTwice.status, 200);
    assert.deepEqual(
      new Set(emptyTwice.body.hits.map((hit) => hit.item.id)),
      new Set([first.id, second.id]),
    );

    const qTwice = await call<{ hits: Hit[] }>("/api/search?q=roof&q=other");
    const qOnce = await call<{ hits: Hit[] }>("/api/search?q=roof");
    assert.equal(qTwice.status, 200);
    assert.deepEqual(qTwice.body, qOnce.body);

    const qEmptyTwice = await call<{ hits: unknown[] }>("/api/search?q=&q=roof");
    assert.equal(qEmptyTwice.status, 200);
    assert.deepEqual(qEmptyTwice.body, { hits: [] });
  });

  const record = openStore(t);
  const { project, other, source } = seedStore(record, "Roof note in the garden.");
  note(record, source, "Roof note in the kitchen.", { projectId: other });
  const wrongProjects: unknown[] = [
    0, -1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1,
    "1", true, {}, [], 1n,
  ];
  for (const projectId of wrongProjects) {
    assert.deepEqual(record.search("roof", { projectId: projectId as number }), [], String(projectId));
  }
  assert.equal(record.search("roof", { projectId: project }).length, 1);
  assert.deepEqual(record.search("roof", { projectId: 999999 }), []);
});

test("store search clamps wrong and extreme limit values and never returns more than 200", (t) => {
  const record = openStore(t);
  const { source } = seedStore(record, "unrelated baseline");
  const ids: number[] = [];
  for (let i = 0; i < 205; i++) {
    ids.push(note(record, source, `limit marker item ${i}`).id);
  }
  const newest = [...ids].reverse();
  const search = (limit?: unknown) =>
    record.search("limit marker", limit === undefined ? {} : { limit: limit as number });

  assert.deepEqual(search().map((hit) => hit.item.id), newest.slice(0, 20));
  assert.deepEqual(search(0).map((hit) => hit.item.id), newest.slice(0, 1));
  assert.deepEqual(search(-5).map((hit) => hit.item.id), newest.slice(0, 1));
  assert.deepEqual(search(0.5).map((hit) => hit.item.id), newest.slice(0, 1));
  assert.deepEqual(search(1.9).map((hit) => hit.item.id), newest.slice(0, 1));
  assert.deepEqual(search(2.9).map((hit) => hit.item.id), newest.slice(0, 2));
  assert.deepEqual(search(200).map((hit) => hit.item.id), newest.slice(0, 200));
  assert.deepEqual(search(201).map((hit) => hit.item.id), newest.slice(0, 200));
  assert.deepEqual(search(Number.MAX_SAFE_INTEGER).map((hit) => hit.item.id), newest.slice(0, 200));
  assert.deepEqual(search(Number.MAX_SAFE_INTEGER + 1).map((hit) => hit.item.id), newest.slice(0, 200));
  assert.deepEqual(search(Infinity).map((hit) => hit.item.id), newest.slice(0, 20));
  assert.deepEqual(search(-Infinity).map((hit) => hit.item.id), newest.slice(0, 20));
  assert.deepEqual(search(NaN).map((hit) => hit.item.id), newest.slice(0, 20));
  assert.deepEqual(search("5").map((hit) => hit.item.id), newest.slice(0, 20));
  assert.deepEqual(search({}).map((hit) => hit.item.id), newest.slice(0, 20));
  assert.deepEqual(search(null).map((hit) => hit.item.id), newest.slice(0, 20));

  const all = search(200);
  assert.equal(new Set(all.map((hit) => hit.item.id)).size, 200);
});

test("exact matches come newest first, then full-text matches best first, within the limit", async () => {
  let tick = Date.parse("2026-12-28T09:00:00.000Z");
  const clock = () => new Date((tick += 60_000)).toISOString();
  await withServer("order", async ({ call, server }) => {
    const older = await save(call, "The roof cedar plan is kept here.");
    const newer = await save(call, "The roof cedar bench is kept here.");
    const words = await save(call, "The roof is made from cedar boards.");

    const response = await call<{ hits: Hit[] }>(
      `/api/search?q=${encodeURIComponent("roof cedar")}`,
    );
    assert.equal(response.status, 200);
    assert.deepEqual(
      response.body.hits.map((hit) => [hit.item.id, hit.match]),
      [[newer.id, "exact"], [older.id, "exact"], [words.id, "words"]],
    );

    const limited = server.store.search("roof cedar", { limit: 2 });
    assert.deepEqual(
      limited.map((hit) => [hit.item.id, hit.match]),
      [[newer.id, "exact"], [older.id, "exact"]],
    );
    assert.deepEqual(
      server.store.search("roof cedar", { limit: 1 }).map((hit) => hit.item.id),
      [newer.id],
    );
  }, clock);
});

test("a project that does not exist matches nothing and never widens to other projects", async () => {
  await withServer("missing-project", async ({ call }) => {
    const project = await call<{ id: number }>("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name: "Garden", life: "personal" }),
    });
    assert.equal(project.status, 201);
    await save(call, "The roof plan is ready.", { projectId: project.body.id });

    const response = await call<{ error: string }>("/api/search?q=roof&project=999999");
    assert.equal(response.status, 404);
    assert.deepEqual(response.body, { error: "no such project" });
  });
});

test("confidential items stay out of ordinary search unless the store caller asks with a true flag", async (t) => {
  await withServer("confidential", async ({ call }) => {
    const project = await call<{ id: number }>("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name: "Garden", life: "personal" }),
    });
    assert.equal(project.status, 201);
    const ordinary = await save(call, "The garden gate needs oiling.", {
      projectId: project.body.id,
    });
    const privateItem = await save(call, "The coded garden gate number is under the mat.", {
      projectId: project.body.id,
      confidential: true,
    });

    const shared = await call<{ hits: Hit[] }>("/api/search?q=garden");
    assert.equal(shared.status, 200);
    assert.ok(shared.body.hits.some((hit) => hit.item.id === ordinary.id));
    assert.equal(shared.body.hits.some((hit) => hit.item.id === privateItem.id), false);
    assert.equal(shared.text.includes("under the mat"), false);

    const marker = await call<{ hits: unknown[] }>(
      `/api/search?q=${encodeURIComponent("coded")}`,
    );
    assert.equal(marker.status, 200);
    assert.deepEqual(marker.body, { hits: [] });

    const ownPage = await call<{ item: Item }>(`/api/records/${privateItem.id}`);
    assert.equal(ownPage.status, 200);
    assert.equal(ownPage.body.item.confidential, true);
    assert.equal(ownPage.body.item.text, privateItem.text);
  });

  const record = openStore(t);
  const { project, source } = seedStore(record, "The garden gate needs oiling.");
  const privateItem = note(record, source, "The coded garden gate number is under the mat.", {
    projectId: project,
    confidential: true,
  });
  assert.deepEqual(record.search("coded").map((hit) => hit.item.id), []);
  assert.deepEqual(
    record.search("coded", { includeConfidential: false }).map((hit) => hit.item.id),
    [],
  );
  assert.deepEqual(
    record.search("coded", { includeConfidential: true }).map((hit) => hit.item.id),
    [privateItem.id],
  );
});

test("wrong-type include flags do not reveal confidential or replaced items", (t) => {
  const record = openStore(t);
  const { source } = seedStore(record, "baseline roof note");
  note(record, source, "confidential roof code", { confidential: true });
  const old = note(record, source, "old roof plan");
  const current = record.supersede(old.id, {
    kind: "note",
    text: "new roof plan",
    origin: "said",
    sourceId: source,
  });

  // The baseline note also holds the word "roof", so the search may find it; what it must never
  // find is the confidential one.
  const found = record.search("confidential roof", { includeConfidential: "false" as never });
  assert.equal(found.some((hit) => hit.item.confidential), false);
  assert.equal(found.some((hit) => hit.item.text.includes("code")), false);
  assert.equal(record.search("confidential roof", { includeConfidential: true }).some((hit) => hit.item.confidential), true);
  assert.deepEqual(
    record.search("roof plan", { includeSuperseded: "false" as never }).map((hit) => hit.item.id),
    [current.id],
  );
});

test("taken-back items and replaced versions never appear in ordinary search", async (t) => {
  await withServer("hidden-items", async ({ call, server }) => {
    const project = await call<{ id: number }>("/api/projects", {
      method: "POST",
      body: JSON.stringify({ name: "Garden", life: "personal" }),
    });
    assert.equal(project.status, 201);
    const old = await save(call, "The old cedar shed plan.", { projectId: project.body.id });
    const replacement = server.store.supersede(old.id, {
      kind: "note",
      text: "The new cedar shed plan.",
      origin: "said",
      sourceId: old.source.id,
      projectId: project.body.id,
    });
    const retracted = await save(call, "The cedar shed plan was taken back.", {
      projectId: project.body.id,
    });
    const undo = await call<{ undone: boolean }>(`/api/records/${retracted.id}/undo`, {
      method: "POST",
      body: "{}",
    });
    assert.equal(undo.status, 200);
    assert.deepEqual(undo.body, { undone: true });

    const everywhere = await call<{ hits: Hit[] }>("/api/search?q=cedar");
    assert.equal(everywhere.status, 200);
    assert.deepEqual(everywhere.body.hits.map((hit) => hit.item.id), [replacement.id]);

    const inProject = await call<{ hits: Hit[] }>(
      `/api/search?q=cedar&project=${project.body.id}`,
    );
    assert.equal(inProject.status, 200);
    assert.deepEqual(inProject.body.hits.map((hit) => hit.item.id), [replacement.id]);
  });

  const record = openStore(t);
  const { project, source } = seedStore(record, "The old cedar shed plan.");
  const current = record.supersede(record.search("old cedar")[0].item.id, {
    kind: "note",
    text: "The new cedar shed plan.",
    origin: "said",
    sourceId: source,
    projectId: project,
  });
  const retracted = note(record, source, "The cedar shed plan was taken back.", { projectId: project });
  assert.equal(record.retract(retracted.id, 300), true);

  assert.deepEqual(record.search("cedar").map((hit) => hit.item.id), [current.id]);
  const withSuperseded = record.search("cedar", { includeSuperseded: true });
  assert.equal(withSuperseded.length, 2);
  assert.equal(withSuperseded.some((hit) => hit.item.id === retracted.id), false);
  const withConfidential = record.search("cedar", { includeConfidential: true });
  assert.equal(withConfidential.some((hit) => hit.item.id === retracted.id), false);
});

test("no results and refused searches both answer plain JSON with fixed keys", async () => {
  await withServer("shape", async ({ call, server }) => {
    const none = await call<Record<string, unknown>>("/api/search?q=no-such-word-here");
    assert.equal(none.status, 200);
    assert.deepEqual(Object.keys(none.body), ["hits"]);
    assert.deepEqual(none.body, { hits: [] });

    const malformed = await call<Record<string, unknown>>(
      `/api/search?q=${encodeURIComponent('" OR [ NOT')}`,
    );
    assert.equal(malformed.status, 200);
    assert.deepEqual(Object.keys(malformed.body), ["hits"]);
    assert.deepEqual(malformed.body, { hits: [] });

    const long = await call<Record<string, unknown>>(`/api/search?q=${"a".repeat(201)}`);
    assert.equal(long.status, 400);
    assert.deepEqual(Object.keys(long.body), ["error"]);
    assert.deepEqual(long.body, { error: "Search must be 200 characters or fewer" });

    const badProject = await call<Record<string, unknown>>("/api/search?q=x&project=abc");
    assert.equal(badProject.status, 400);
    assert.deepEqual(Object.keys(badProject.body), ["error"]);
    assert.deepEqual(badProject.body, { error: "project must be a project number" });

    const unknownProject = await call<Record<string, unknown>>("/api/search?q=x&project=999999");
    assert.equal(unknownProject.status, 404);
    assert.deepEqual(Object.keys(unknownProject.body), ["error"]);
    assert.deepEqual(unknownProject.body, { error: "no such project" });

    const signedOut = await fetch(`${server.url}/api/search?q=x`);
    const signedOutText = await signedOut.text();
    assert.equal(signedOut.status, 401);
    assert.deepEqual(Object.keys(JSON.parse(signedOutText) as Record<string, unknown>), ["error"]);
  });
});

test("control characters, lone surrogates and a 200 character query never crash or echo database errors", async (t) => {
  await withServer("odd-chars", async ({ call }) => {
    await save(call, "The garden roof is copper and the path is stone.");
    const queries = [
      "\ufeff", "\u0007", "\n\t", "\u200b\u200b", "\u0301\u0301",
      "a".repeat(200), " ".repeat(200), "roof " + "a".repeat(195),
    ];
    for (const q of queries) {
      const response = await call<{ hits?: unknown[]; error?: string }>(
        `/api/search?q=${encodeURIComponent(q)}`,
      );
      assert.equal(response.status, 200, JSON.stringify(q));
      assert.deepEqual(Object.keys(response.body), ["hits"], JSON.stringify(q));
      assert.equal(Array.isArray(response.body.hits), true, JSON.stringify(q));
      assert.doesNotMatch(response.text, DB_ERROR, JSON.stringify(q));
    }

    const rawSurrogate = await call<{ hits: unknown[] }>("/api/search?q=%ED%A0%80");
    assert.equal(rawSurrogate.status, 200);
    assert.deepEqual(Object.keys(rawSurrogate.body), ["hits"]);
    assert.doesNotMatch(rawSurrogate.text, DB_ERROR);
  });

  const record = openStore(t);
  seedStore(record, "The garden roof is copper.");
  for (const q of ["\ud800", "\ud800\ud800", "\ufeff", "\u0007", "\u200b\u200b", "a".repeat(200)]) {
    assert.doesNotThrow(() => record.search(q), JSON.stringify(q));
    assert.equal(Array.isArray(record.search(q)), true, JSON.stringify(q));
  }
});

// Fault: a common word in a big record answered twenty notes without a word that there were more, and a kind could only be
// looked for among those twenty. Words in quotes put notes with the phrase no higher than the rest.
test("a search says when there are more, finds a kind in the whole record, and takes quoted words as they stand", async () => {
  await withServer("more", async ({ call }) => {
    const save = (kind: string, text: string) => call("/api/records", { method: "POST", body: JSON.stringify({ kind, text }) });
    await save("commitment", "Pay for the roof budget by Friday");
    for (let i = 0; i < 21; i++) await save("note", `The budget for the roof, page ${i}`);
    type Reply = { hits: Hit[]; more?: boolean; error?: string };
    const all = (await call<Reply>("/api/search?q=roof")).body;
    assert.equal(all.hits.length, 20);
    assert.equal(all.more, true);
    assert.ok(all.hits.every((hit) => hit.item.kind === "note"));
    const promises = (await call<Reply>("/api/search?q=roof&kinds=commitment")).body;
    assert.deepEqual(promises.hits.map((hit) => hit.item.text), ["Pay for the roof budget by Friday"]);
    assert.equal(promises.more, undefined);
    assert.equal((await call<Reply>("/api/search?q=roof&kinds=commitment,note")).body.more, true);
    assert.equal((await call<Reply>("/api/search?q=roof&kinds=fact,x")).status, 400);
    for (const q of ['"roof budget"', "“roof budget”"]) assert.equal((await call<Reply>(`/api/search?q=${encodeURIComponent(q)}`)).body.hits.length, 1, q);
    assert.equal((await call<Reply>(`/api/search?q=${encodeURIComponent('"budget roof"')}`)).body.hits.length, 20);
  });
});
