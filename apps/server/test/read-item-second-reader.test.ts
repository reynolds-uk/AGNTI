// T94-04: a second reader on reading one item whole and marking it checked.
// Every test sets its own clock, temporary folder and data and removes what it makes.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore, startServer } from "../src/index.ts";
import type { Item, Running } from "../src/index.ts";
import { readItem } from "../src/record/read-item.ts";
import type { ReadItem } from "../src/record/read-item.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const T0 = "2026-12-28T09:00:00.000Z";
const T1 = "2026-12-28T10:00:00.000Z";
const T2 = "2026-12-28T11:00:00.000Z";

type Reply<T> = { status: number; body: T; text: string };
type Call = <T>(method: string, path: string, body?: unknown) => Promise<Reply<T>>;

function openStore(t: TestContext, now: () => string = () => T0): RecordStore {
  const root = mkdtempSync(join(tmpdir(), "agnti-read-item-reader-"));
  const store = new RecordStore({ path: join(root, "record.sqlite"), now });
  t.after(() => {
    try {
      store.close();
    } catch {
      // The store may already be closed.
    }
    rmSync(root, { recursive: true, force: true });
  });
  return store;
}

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
  startNow: string,
  run: (ctx: {
    server: Running;
    call: Call;
    setNow: (iso: string) => void;
  }) => Promise<void>,
): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), `agnti-read-item-reader-${label}-`));
  const data = join(root, "data");
  let now = startNow;
  const server = await startServer({ dataDir: data, port: 0, now: () => now });
  try {
    const cookie = await signIn(server.url, data);
    const call = async <T>(method: string, path: string, body?: unknown): Promise<Reply<T>> => {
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
    await run({ server, call, setNow: (iso) => { now = iso; } });
  } finally {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

async function saveItem(call: Call, body: Record<string, unknown>): Promise<Item> {
  const reply = await call<{ item: Item }>("POST", "/api/records", { kind: "note", ...body });
  assert.equal(reply.status, 201, reply.text);
  return reply.body.item;
}

function count(store: RecordStore, table: "records" | "sources" | "projects"): number {
  return Number((store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
}

function snapshot(store: RecordStore): string {
  const changes = Number((store.db.prepare("SELECT total_changes() AS n").get() as { n: number }).n);
  const records = store.db.prepare("SELECT * FROM records ORDER BY id").all();
  const sources = store.db.prepare("SELECT * FROM sources ORDER BY id").all();
  const projects = store.db.prepare("SELECT * FROM projects ORDER BY id").all();
  return JSON.stringify({ changes, records, sources, projects });
}

test("readItem returns null for every id that is not a safe positive whole number", (t) => {
  const store = openStore(t);
  const source = store.addSource({ kind: "conversation", title: "Chat", locator: "thread/1" });
  const item = store.save({ kind: "note", text: "A plain note.", origin: "said", sourceId: source });
  const bad: unknown[] = [
    0, -0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY,
    Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1, 2 ** 63,
    Number("1e3"), "1", "..", "", null, undefined, {}, [],
  ];
  for (const id of bad) {
    assert.equal(readItem(store, id as number), null, String(id));
    assert.equal(readItem(store.db, id as number), null, String(id));
  }
  assert.equal(readItem(store, item.id)?.item.id, item.id);
  assert.equal(readItem(store.db, item.id)?.item.id, item.id);
});

test("GET /api/records and its neighbours answer malformed and out-of-range ids with a plain 404 and write nothing", async () => {
  await withServer("bad-ids", T0, async ({ server, call }) => {
    const saved = await saveItem(call, { text: "The tiles are cream." });
    const before = snapshot(server.store);
    const segments = [
      "0", "-1", "1.5", "1e3", "0x1", String(Number.MAX_SAFE_INTEGER + 1),
      "%201", "1%20", "%2B1", "+1", "9".repeat(40), "%2e%2e", "..",
    ];
    for (const segment of segments) {
      const read = await call<{ error: string }>("GET", `/api/records/${segment}`);
      assert.equal(read.status, 404, segment);
      assert.equal(typeof read.body.error, "string", segment);
      assert.doesNotMatch(read.text, /SQLITE|constraint failed/i, segment);
    }
    for (const segment of ["0", "-1", "1.5", "9".repeat(40), ".."]) {
      const history = await call<{ error: string }>("GET", `/api/records/${segment}/history`);
      assert.equal(history.status, 404, `history ${segment}`);
      const checked = await call<{ error: string }>("POST", `/api/records/${segment}/checked`, {});
      assert.equal(checked.status, 404, `checked ${segment}`);
    }
    const ok = await call<ReadItem>("GET", `/api/records/${saved.id}`);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.item.id, saved.id);
    assert.equal(snapshot(server.store), before);
  });
});

test("readItem gives the same whole item from the store and from the raw database", (t) => {
  const store = openStore(t);
  const project = store.addProject("Loft", "personal");
  const source = store.addSource({
    kind: "file",
    title: "Roof notes",
    locator: "page 4",
    content: "The roof is slate.",
    sourceDate: "2026-12-20",
  });
  const item = store.save({
    kind: "fact",
    text: "  \n\tThe roof is slate.\nSecond line.",
    origin: "checked",
    sourceId: source,
    passage: "The roof is slate.",
    projectId: project,
    eventDate: "2026-12-19",
    confidential: true,
  });
  const fromStore = readItem(store, item.id);
  const fromDb = readItem(store.db, item.id);
  assert.ok(fromStore);
  assert.ok(fromDb);
  assert.deepEqual(fromDb, fromStore);
  assert.equal(fromStore.title, "The roof is slate.");
  assert.equal(fromStore.item.title, "The roof is slate.");
  assert.deepEqual(fromStore.project, { id: project, name: "Loft", life: "personal" });
  assert.equal(fromStore.source.locator, "page 4");
  assert.equal(fromStore.source.contentHash?.length, 64);
  assert.equal(fromStore.item.confidential, true);
});

test("an item replaced twice names each neighbour once and its history is the bounded chain", async () => {
  await withServer("twice", T0, async ({ server, call, setNow }) => {
    const source = server.store.addSource({ kind: "conversation", title: "Chat", locator: "thread/1" });
    const first = server.store.save({
      kind: "decision", text: "Use cedar cladding.", origin: "said", sourceId: source,
    });
    setNow(T1);
    const second = server.store.supersede(first.id, {
      kind: "decision", text: "Use birch cladding.", origin: "said", sourceId: source,
    });
    setNow(T2);
    const third = server.store.supersede(second.id, {
      kind: "decision", text: "Use larch cladding.", origin: "said", sourceId: source,
    });
    const ref = (item: Item) => ({
      id: item.id, kind: item.kind, text: item.text, importedAt: item.importedAt,
    });

    const firstRead = await call<ReadItem>("GET", `/api/records/${first.id}`);
    const secondRead = await call<ReadItem>("GET", `/api/records/${second.id}`);
    const thirdRead = await call<ReadItem>("GET", `/api/records/${third.id}`);
    for (const reply of [firstRead, secondRead, thirdRead]) assert.equal(reply.status, 200);

    assert.equal(firstRead.body.supersedes, null);
    assert.deepEqual(firstRead.body.supersededBy, ref(second));
    assert.deepEqual(firstRead.body.item.replacedBy, ref(second));
    assert.equal(firstRead.body.item.supersededBy, second.id);

    assert.deepEqual(secondRead.body.supersedes, ref(first));
    assert.deepEqual(secondRead.body.supersededBy, ref(third));
    assert.deepEqual(secondRead.body.item.supersedes, ref(first));
    assert.deepEqual(secondRead.body.item.replacedBy, ref(third));

    assert.deepEqual(thirdRead.body.supersedes, ref(second));
    assert.equal(thirdRead.body.supersededBy, null);
    assert.equal(thirdRead.body.item.replacedBy, null);
    assert.equal(thirdRead.body.item.supersededBy, null);

    for (const id of [first.id, second.id, third.id]) {
      const history = await call<{ history: Item[] }>("GET", `/api/records/${id}/history`);
      assert.equal(history.status, 200);
      assert.deepEqual(history.body.history.map((item) => item.id), [first.id, second.id, third.id]);
      assert.equal(history.body.history[0].supersededBy, second.id);
      assert.equal(history.body.history[1].supersededBy, third.id);
      assert.equal(history.body.history[2].supersededBy, null);
      assert.equal(history.body.history[0].validUntil, history.body.history[1].validFrom);
      assert.equal(history.body.history[1].validUntil, history.body.history[2].validFrom);
    }
  });
});

test("an item moved between projects keeps its earlier version in the history with its old project", async () => {
  await withServer("moved", T0, async ({ server, call, setNow }) => {
    const kitchen = server.store.addProject("Kitchen", "personal");
    const garden = server.store.addProject("Garden", "personal");
    const source = server.store.addSource({ kind: "conversation", title: "Chat", locator: "thread/1" });
    const old = server.store.save({
      kind: "fact", text: "The shed needs a new roof.", origin: "said", sourceId: source, projectId: kitchen,
    });
    setNow(T1);
    const moved = await call<{ item: Item; replaced: number }>("POST", `/api/records/${old.id}/replace`, {
      text: "The shed needs a green roof.", projectId: garden,
    });
    assert.equal(moved.status, 201, moved.text);
    const next = moved.body.item;
    assert.equal(next.projectId, garden);

    for (const id of [old.id, next.id]) {
      const history = await call<{ history: Item[] }>("GET", `/api/records/${id}/history`);
      assert.equal(history.status, 200);
      assert.deepEqual(history.body.history.map((item) => item.id), [old.id, next.id]);
      assert.equal(history.body.history[0].projectId, kitchen);
      assert.equal(history.body.history[1].projectId, garden);
      assert.equal(history.body.history[0].validUntil, history.body.history[1].validFrom);
    }

    const oldRead = await call<ReadItem>("GET", `/api/records/${old.id}`);
    const newRead = await call<ReadItem>("GET", `/api/records/${next.id}`);
    assert.equal(oldRead.status, 200);
    assert.equal(newRead.status, 200);
    assert.equal(oldRead.body.project?.id, kitchen);
    assert.equal(oldRead.body.supersededBy?.id, next.id);
    assert.equal(newRead.body.project?.id, garden);
    assert.equal(newRead.body.supersedes?.id, old.id);
  });
});

test("a source with control characters reads whole, while a 100,000-character title is refused and a 100,000-character locator is kept", async () => {
  await withServer("source-text", T0, async ({ server, call }) => {
    const title = "Notes\u0007\tfor\u001bthe loft";
    const locator = "folder\u0001/page\u007f.md";
    const source = server.store.addSource({ kind: "file", title, locator, content: "x" });
    const item = server.store.save({
      kind: "note", text: "Source with control characters.", origin: "said", sourceId: source,
    });
    const read = await call<ReadItem>("GET", `/api/records/${item.id}`);
    assert.equal(read.status, 200);
    assert.equal(read.body.source.title, title);
    assert.equal(read.body.source.locator, locator);
    assert.equal(read.body.item.source.title, title);
    assert.equal(read.body.item.source.locator, locator);
    assert.equal(read.text.includes(String.fromCharCode(7)), false);
    assert.equal(read.text.includes(String.fromCharCode(27)), false);
    assert.equal(readItem(server.store, item.id)?.source.locator, locator);
    assert.equal(readItem(server.store.db, item.id)?.source.title, title);

    const before = snapshot(server.store);
    const hugeTitle = "t".repeat(100_000);
    assert.throws(
      () => server.store.addSource({ kind: "file", title: hugeTitle }),
      (error: unknown) =>
        error instanceof Error && !(error instanceof TypeError) && /CHECK|constraint/i.test(error.message),
    );
    assert.equal(snapshot(server.store), before);

    const hugeLocator = "loc/".repeat(25_000);
    assert.equal(hugeLocator.length, 100_000);
    const locatorSource = server.store.addSource({ kind: "file", title: "Huge locator", locator: hugeLocator });
    const locatorItem = server.store.save({
      kind: "note", text: "A very long locator.", origin: "said", sourceId: locatorSource,
    });
    const big = await call<ReadItem>("GET", `/api/records/${locatorItem.id}`);
    assert.equal(big.status, 200);
    assert.equal(big.body.source.locator, hugeLocator);
    assert.equal(big.body.item.source.locator?.length, 100_000);
  });
});

test("marking a promise as checked writes only its checked time and keeps it a promise", async () => {
  await withServer("promise-check", T0, async ({ server, call, setNow }) => {
    const saved = await saveItem(call, { kind: "commitment", text: "Send the signed quote to the mill." });
    assert.equal(saved.kind, "commitment");
    setNow(T1);
    const marked = await call<{ item: Item }>("POST", `/api/records/${saved.id}/checked`, {});
    assert.equal(marked.status, 200, marked.text);
    assert.equal(marked.body.item.kind, "commitment");
    assert.equal(marked.body.item.text, saved.text);
    assert.equal(marked.body.item.lastChecked, T1);
    assert.equal(marked.body.item.supersededBy, null);
    assert.equal(marked.body.item.retractedAt, null);
    assert.equal(count(server.store, "records"), 1);
    assert.equal(count(server.store, "sources"), 1);

    const history = await call<{ history: Item[] }>("GET", `/api/records/${saved.id}/history`);
    assert.equal(history.status, 200);
    assert.equal(history.body.history.length, 1);
    assert.equal(history.body.history[0].lastChecked, T1);
    const read = await call<ReadItem>("GET", `/api/records/${saved.id}`);
    assert.equal(read.status, 200);
    assert.equal(read.body.item.lastChecked, T1);
    assert.equal(read.body.item.kind, "commitment");
  });
});

test("marking a taken-back item or an older version as checked is refused and writes nothing", async () => {
  await withServer("refuse-check", T0, async ({ server, call, setNow }) => {
    const old = await saveItem(call, { text: "The joiner comes on Tuesday." });
    const replaced = await call<{ item: Item; replaced: number }>(
      "POST", `/api/records/${old.id}/replace`, { text: "The joiner comes on Thursday." },
    );
    assert.equal(replaced.status, 201, replaced.text);
    const gone = await saveItem(call, { text: "A slip of the thumb." });
    const undone = await call<{ undone: boolean }>("POST", `/api/records/${gone.id}/undo`, {});
    assert.equal(undone.status, 200);

    setNow(T1);
    const before = snapshot(server.store);
    const onOld = await call<{ error: string }>("POST", `/api/records/${old.id}/checked`, {});
    assert.equal(onOld.status, 409);
    assert.equal(onOld.body.error, "this item has already been replaced");
    const onGone = await call<{ error: string }>("POST", `/api/records/${gone.id}/checked`, {});
    assert.equal(onGone.status, 409);
    assert.equal(onGone.body.error, "this item was taken back");
    assert.equal(snapshot(server.store), before);

    const onNew = await call<{ item: Item }>("POST", `/api/records/${replaced.body.item.id}/checked`, {});
    assert.equal(onNew.status, 200);
    assert.equal(onNew.body.item.lastChecked, T1);
    const oldRead = await call<ReadItem>("GET", `/api/records/${old.id}`);
    assert.equal(oldRead.body.item.lastChecked, null);
    const goneRead = await call<ReadItem>("GET", `/api/records/${gone.id}`);
    assert.equal(goneRead.body.item.lastChecked, null);
    assert.ok(goneRead.body.item.retractedAt);
  });
});

test("two checked requests at once both succeed and write one checked time, not a new version", async () => {
  await withServer("check-twice", T0, async ({ server, call, setNow }) => {
    const saved = await saveItem(call, { text: "The tiles are cream.", confidential: true });
    setNow(T1);
    const [first, second] = await Promise.all([
      call<{ item: Item }>("POST", `/api/records/${saved.id}/checked`, {}),
      call<{ item: Item }>("POST", `/api/records/${saved.id}/checked`, {}),
    ]);
    assert.equal(first.status, 200, first.text);
    assert.equal(second.status, 200, second.text);
    assert.equal(first.body.item.lastChecked, T1);
    assert.equal(second.body.item.lastChecked, T1);
    assert.equal(first.body.item.confidential, true);
    assert.equal(second.body.item.confidential, true);
    assert.equal(count(server.store, "records"), 1);
    assert.equal(count(server.store, "sources"), 1);

    const history = await call<{ history: Item[] }>("GET", `/api/records/${saved.id}/history`);
    assert.equal(history.status, 200);
    assert.equal(history.body.history.length, 1);
    assert.equal(history.body.history[0].lastChecked, T1);
    const read = await call<ReadItem>("GET", `/api/records/${saved.id}`);
    assert.equal(read.status, 200);
    assert.equal(read.body.item.lastChecked, T1);
    assert.equal(read.body.item.text, saved.text);
  });
});

test("marking as checked refuses null, arrays and any extra key, writing nothing", async () => {
  await withServer("check-body", T0, async ({ server, call, setNow }) => {
    const saved = await saveItem(call, { text: "The boiler was serviced." });
    setNow(T1);
    const before = snapshot(server.store);
    const badBodies: unknown[] = [
      null, [], "checked", 7, true,
      { lastChecked: T2 }, { checked: true }, { text: "changed" }, { kind: "fact" },
      { projectId: 1 }, { anything: null }, JSON.parse('{"__proto__":{"checked":true}}'),
    ];
    for (const body of badBodies) {
      const reply = await call<{ error: string }>("POST", `/api/records/${saved.id}/checked`, body);
      assert.equal(reply.status, 400, JSON.stringify(body));
      assert.equal(typeof reply.body.error, "string", JSON.stringify(body));
    }
    assert.equal(snapshot(server.store), before);

    const ok = await call<{ item: Item }>("POST", `/api/records/${saved.id}/checked`, {});
    assert.equal(ok.status, 200, ok.text);
    assert.equal(ok.body.item.lastChecked, T1);
    assert.equal(ok.body.item.text, saved.text);
  });
});

test("reading an item, its history and missing ids writes nothing to the record", async () => {
  await withServer("read-only", T0, async ({ server, call, setNow }) => {
    const project = server.store.addProject("Loft", "personal");
    const source = server.store.addSource({
      kind: "file", title: "Roof notes", locator: "page 4", content: "The roof is slate.",
    });
    const first = server.store.save({
      kind: "fact", text: "The roof is slate.", origin: "said", sourceId: source,
      projectId: project, confidential: true,
    });
    setNow(T1);
    const second = server.store.supersede(first.id, {
      kind: "note", text: "The roof is still slate.", origin: "said", sourceId: source,
    });
    const gone = server.store.save({
      kind: "note", text: "A slip of the thumb.", origin: "said", sourceId: source,
    });
    assert.equal(server.store.retract(gone.id, 600), true);
    const before = snapshot(server.store);

    for (const id of [first.id, second.id, gone.id]) {
      assert.equal((await call("GET", `/api/records/${id}`)).status, 200);
      assert.equal((await call("GET", `/api/records/${id}/history`)).status, 200);
    }
    for (const id of ["0", "999999", "9".repeat(40), "abc"]) {
      assert.equal((await call("GET", `/api/records/${id}`)).status, 404);
      assert.equal((await call("GET", `/api/records/${id}/history`)).status, 404);
    }
    assert.equal(readItem(server.store, second.id)?.item.id, second.id);
    assert.equal(readItem(server.store.db, first.id)?.item.id, first.id);
    assert.equal(snapshot(server.store), before);
  });
});

test("a confidential item and a taken-back item read whole with their flags and words intact", async () => {
  await withServer("flags", T0, async ({ server, call }) => {
    const source = server.store.addSource({ kind: "conversation", title: "Said in AGNTI", locator: "app" });
    const secret = server.store.save({
      kind: "note", text: "The alarm word is on the fuse box.", origin: "said", sourceId: source,
      confidential: true,
    });
    const gone = server.store.save({
      kind: "note", text: "A slip of the thumb.", origin: "said", sourceId: source,
    });
    assert.equal(server.store.retract(gone.id, 600), true);

    const secretRead = await call<ReadItem>("GET", `/api/records/${secret.id}`);
    assert.equal(secretRead.status, 200);
    assert.equal(secretRead.body.item.confidential, true);
    assert.equal(secretRead.body.item.retractedAt, null);
    assert.equal(secretRead.body.item.text, secret.text);
    assert.deepEqual(readItem(server.store, secret.id)?.item.confidential, true);

    const goneRead = await call<ReadItem>("GET", `/api/records/${gone.id}`);
    assert.equal(goneRead.status, 200);
    assert.equal(goneRead.body.item.confidential, false);
    assert.ok(goneRead.body.item.retractedAt);
    assert.equal(goneRead.body.item.text, gone.text);
    assert.equal(goneRead.body.supersededBy, null);
    assert.deepEqual(readItem(server.store.db, gone.id)?.item.retractedAt, goneRead.body.item.retractedAt);
  });
});
