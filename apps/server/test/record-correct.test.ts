// T71-02: correcting an item. The old item is kept; the new one takes its place.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import {
  CORRECT_KIND_WORDS,
  CORRECT_NO_RECORD,
  CORRECT_NO_UNDO,
  CORRECT_PROMISE,
  CORRECT_REPLACED,
  CORRECT_SOURCE_TITLE,
  CORRECT_TAKEN_BACK,
  CORRECT_UNCHANGED,
  correctItem,
  replacesAnother,
} from "../src/record/correct-item.ts";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NOW = "2026-12-27T01:00:00.000Z";

function open(now: () => string = () => NOW): RecordStore {
  return new RecordStore({ path: ":memory:", now });
}

type T = { after: (fn: () => void | Promise<void>) => void };

async function start(t: T, undoSeconds?: number) {
  const root = mkdtempSync(join(tmpdir(), "agnti-record-correct-"));
  const data = join(root, "data");
  const server = await startServer({ dataDir: data, port: 0, ...(undoSeconds === undefined ? {} : { undoSeconds }) });
  t.after(async () => { await server.close(); rmSync(root, { recursive: true, force: true }); });
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${server.url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(response.status, 200);
  await response.text();
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  return { url: server.url, cookie, store: server.store };
}

async function call(url: string, method: string, path: string, cookie: string | null, body?: unknown) {
  const headers: Record<string, string> = { ...H };
  if (cookie !== null) headers.cookie = cookie;
  const response = await fetch(`${url}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: response.status, body: parsed, text };
}

test("a corrected item takes the old one's place, and the old one is kept", () => {
  const store = open();
  const project = store.addProject("Garden room", "personal");
  const source = store.addSource({ kind: "conversation", title: "Chat", locator: "thread/1" });
  const old = store.save({ kind: "fact", text: "The joiner comes on Tuesday.", origin: "said", sourceId: source, projectId: project, eventDate: "2026-12-20" });

  const result = correctItem(store, old.id, "The joiner comes on Thursday.", undefined);
  assert.equal(result.status, 201);
  if (result.status !== 201) return;
  const item = result.body.item;
  assert.equal(result.body.replaced, old.id);
  assert.notEqual(item.id, old.id);
  assert.equal(item.text, "The joiner comes on Thursday.");
  assert.equal(item.kind, "fact");
  assert.equal(item.origin, "said");
  assert.equal(item.projectId, project);
  assert.equal(item.eventDate, "2026-12-20");
  assert.equal(item.supersededBy, null);
  assert.equal(item.source.title, CORRECT_SOURCE_TITLE);
  assert.equal(item.source.locator, `record:${old.id}:corrected`);

  const kept = store.get(old.id);
  assert.ok(kept);
  assert.equal(kept?.text, "The joiner comes on Tuesday.");
  assert.equal(kept?.supersededBy, item.id);
  assert.equal(kept?.validUntil, item.validFrom);
  assert.deepEqual(store.history(item.id).map((x) => x.id), [old.id, item.id]);
  assert.equal(replacesAnother(store, item.id), true);
  assert.equal(replacesAnother(store, old.id), false);

  // Search finds the corrected words and no longer the old ones.
  assert.deepEqual(store.search("Thursday").map((hit) => hit.item.id), [item.id]);
  assert.deepEqual(store.search("Tuesday").map((hit) => hit.item.id), []);
});

test("a confidential item stays confidential when it is corrected", () => {
  const store = open();
  const source = store.addSource({ kind: "conversation", title: "Chat", locator: "thread/2" });
  const secret = store.save({ kind: "note", text: "The alarm code is on the blue card.", origin: "said", sourceId: source, confidential: true });
  const result = correctItem(store, secret.id, "The alarm code is on the green card.", "fact");
  assert.equal(result.status, 201);
  if (result.status !== 201) return;
  assert.equal(result.body.item.confidential, true);
  assert.equal(result.body.item.kind, "fact");
  // It is still left out of an ordinary search, as the old one was.
  assert.deepEqual(store.search("green card").map((hit) => hit.item.id), []);
  assert.deepEqual(store.search("green card", { includeConfidential: true }).map((hit) => hit.item.id), [result.body.item.id]);

  const open1 = store.save({ kind: "note", text: "The shed key is under the pot.", origin: "said", sourceId: source });
  const result2 = correctItem(store, open1.id, "The shed key is in the drawer.", undefined);
  assert.equal(result2.status === 201 && result2.body.item.confidential, false);
});

test("the kind may change between fact, decision and note, and never to or from a promise", () => {
  const store = open();
  const source = store.addSource({ kind: "conversation", title: "Chat", locator: "thread/3" });
  const note = store.save({ kind: "note", text: "We might use oak.", origin: "said", sourceId: source });
  const decided = correctItem(store, note.id, "We will use oak.", "decision");
  assert.equal(decided.status === 201 && decided.body.item.kind, "decision");

  const fact = store.save({ kind: "fact", text: "The floor is 12 square metres.", origin: "said", sourceId: source });
  assert.deepEqual(correctItem(store, fact.id, "Lay the floor by Friday.", "commitment"), { status: 400, body: { error: CORRECT_KIND_WORDS } });
  assert.deepEqual(correctItem(store, fact.id, "x", "task" as never), { status: 400, body: { error: CORRECT_KIND_WORDS } });
  assert.equal(store.get(fact.id)?.supersededBy, null);

  const promise = store.save({ kind: "commitment", text: "Send the plan by Friday.", origin: "said", sourceId: source });
  for (const kind of [undefined, "fact", "commitment"] as const) {
    assert.deepEqual(correctItem(store, promise.id, "Send the plan by Monday.", kind), { status: 400, body: { error: CORRECT_PROMISE } });
  }
  assert.equal(store.get(promise.id)?.supersededBy, null);
  assert.deepEqual(store.history(promise.id).map((x) => x.id), [promise.id]);
});

test("an item that is missing, replaced, taken back or unchanged is not corrected", () => {
  const store = open();
  const source = store.addSource({ kind: "conversation", title: "Chat", locator: "thread/4" });
  for (const id of [0, -1, 1.5, 999, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.deepEqual(correctItem(store, id, "words", undefined), { status: 404, body: { error: CORRECT_NO_RECORD } }, String(id));
  }
  const first = store.save({ kind: "fact", text: "The gate is green.", origin: "said", sourceId: source });
  assert.deepEqual(correctItem(store, first.id, "The gate is green.", undefined), { status: 409, body: { error: CORRECT_UNCHANGED } });
  assert.deepEqual(correctItem(store, first.id, "The gate is green.", "fact"), { status: 409, body: { error: CORRECT_UNCHANGED } });
  const second = correctItem(store, first.id, "The gate is blue.", undefined);
  assert.equal(second.status, 201);
  assert.deepEqual(correctItem(store, first.id, "The gate is red.", undefined), { status: 409, body: { error: CORRECT_REPLACED } });
  // The newest one can be corrected again; the chain grows by one each time.
  const third = second.status === 201 ? correctItem(store, second.body.item.id, "The gate is red.", undefined) : second;
  assert.equal(third.status, 201);
  if (third.status === 201) assert.equal(store.history(first.id).length, 3);

  const gone = store.save({ kind: "note", text: "Ignore this.", origin: "said", sourceId: source });
  assert.equal(store.retract(gone.id, 60), true);
  assert.deepEqual(correctItem(store, gone.id, "Ignore that.", undefined), { status: 409, body: { error: CORRECT_TAKEN_BACK } });
});

test("the route corrects an item for a signed-in person only, with the same limits as a new item", async (t) => {
  const { url, cookie } = await start(t);
  const made = await call(url, "POST", "/api/records", cookie, { kind: "fact", text: "The boiler was serviced in May." });
  assert.equal(made.status, 201, made.text);
  const id = made.body.item.id as number;

  assert.equal((await call(url, "POST", `/api/records/${id}/replace`, null, { text: "x" })).status, 401);
  for (const [body, words] of [
    [{ text: "The boiler was serviced in June.", extra: 1 }, null],
    [{ text: "" }, "Text must be 1 to 20,000 characters"],
    [{ text: "   " }, "Text must be 1 to 20,000 characters"],
    [{ text: "a".repeat(20001) }, "Text must be 1 to 20,000 characters"],
    [{ text: 7 }, "Text must be 1 to 20,000 characters"],
    [{}, "Text must be 1 to 20,000 characters"],
    [{ text: "The boiler was serviced in June.", kind: "task" }, CORRECT_KIND_WORDS],
    [{ text: "The boiler was serviced in June.", kind: 3 }, CORRECT_KIND_WORDS],
    [{ text: "The boiler was serviced in June.", kind: "commitment" }, CORRECT_KIND_WORDS],
  ] as const) {
    const reply = await call(url, "POST", `/api/records/${id}/replace`, cookie, body);
    assert.equal(reply.status, 400, JSON.stringify(body).slice(0, 60));
    if (words !== null) assert.equal(reply.body.error, words);
  }
  assert.equal((await call(url, "POST", "/api/records/999999/replace", cookie, { text: "x" })).status, 404);
  assert.equal((await call(url, "GET", `/api/records/${id}/replace`, cookie)).status, 404);
  assert.equal((await call(url, "GET", `/api/records/${id}`, cookie)).body.item.supersededBy, null);

  const done = await call(url, "POST", `/api/records/${id}/replace`, cookie, { text: "  The boiler was serviced in June.  " });
  assert.equal(done.status, 201, done.text);
  assert.equal(done.body.replaced, id);
  assert.equal(done.body.item.text, "The boiler was serviced in June.");
  assert.equal(done.body.item.kind, "fact");
  const newId = done.body.item.id as number;

  assert.equal((await call(url, "GET", `/api/records/${id}`, cookie)).body.item.supersededBy, newId);
  const history = await call(url, "GET", `/api/records/${newId}/history`, cookie);
  assert.deepEqual(history.body.history.map((x: any) => x.id), [id, newId]);
  const again = await call(url, "POST", `/api/records/${id}/replace`, cookie, { text: "The boiler was serviced in July." });
  assert.equal(again.status, 409);
  assert.equal(again.body.error, CORRECT_REPLACED);
});

test("a correction is not taken back with Undo, and an ordinary new item still is", async (t) => {
  const { url, cookie } = await start(t, 600);
  const made = await call(url, "POST", "/api/records", cookie, { kind: "note", text: "The paint is called Slate." });
  const id = made.body.item.id as number;
  const fixed = await call(url, "POST", `/api/records/${id}/replace`, cookie, { text: "The paint is called Pebble." });
  assert.equal(fixed.status, 201, fixed.text);
  const newId = fixed.body.item.id as number;
  assert.equal("undoUntil" in fixed.body, false);

  const undo = await call(url, "POST", `/api/records/${newId}/undo`, cookie, {});
  assert.equal(undo.status, 409);
  assert.deepEqual(undo.body, { undone: false, error: CORRECT_NO_UNDO });
  // Both are as they were: the old one replaced, the new one current.
  assert.equal((await call(url, "GET", `/api/records/${newId}`, cookie)).body.item.retractedAt, null);
  assert.equal((await call(url, "GET", `/api/records/${id}`, cookie)).body.item.supersededBy, newId);

  const plain = await call(url, "POST", "/api/records", cookie, { kind: "note", text: "Take this one back." });
  const undone = await call(url, "POST", `/api/records/${plain.body.item.id}/undo`, cookie, {});
  assert.equal(undone.status, 200);
  assert.deepEqual(undone.body, { undone: true });
});

test("a promise is refused by the route and left exactly as it was", async (t) => {
  const { url, cookie } = await start(t);
  const made = await call(url, "POST", "/api/records", cookie, { kind: "commitment", text: "Ring the surveyor by Friday." });
  const id = made.body.item.id as number;
  const reply = await call(url, "POST", `/api/records/${id}/replace`, cookie, { text: "Ring the surveyor by Monday." });
  assert.equal(reply.status, 400);
  assert.equal(reply.body.error, CORRECT_PROMISE);
  const history = await call(url, "GET", `/api/records/${id}/history`, cookie);
  assert.deepEqual(history.body.history.map((x: any) => x.id), [id]);
});

// One character to read, two to keep.
const ACCENT = "e\u0301";

test("words that are short to read and too long to keep are refused in plain words, and leave nothing behind", async (t) => {
  const { url, cookie, store } = await start(t);
  const long = ACCENT.repeat(10_001);
  const made = await call(url, "POST", "/api/records", cookie, { kind: "note", text: "Call the joiner." });
  const sources = () => Number((store.db.prepare("SELECT COUNT(*) AS n FROM sources").get() as { n: number }).n);
  const before = sources();
  for (const path of ["/api/records", `/api/records/${made.body.item.id}/replace`]) {
    const r = await call(url, "POST", path, cookie, { text: long });
    assert.deepEqual([r.status, r.body.error], [400, "Text must be 1 to 20,000 characters. Some, such as emoji, count as several."], path);
  }
  assert.equal(sources(), before);
  assert.equal((await call(url, "POST", "/api/records", cookie, { text: ACCENT.repeat(10_000) })).status, 201);
});

test("a correction that cannot be written says so, not that the item was replaced, and leaves no source behind", () => {
  const store = open();
  const source = store.addSource({ kind: "conversation", title: "Chat" });
  const old = store.save({ kind: "note", text: "One.", origin: "said", sourceId: source });
  store.db.exec("CREATE TRIGGER no_room BEFORE INSERT ON records BEGIN SELECT RAISE(ABORT, 'no room'); END");
  const sources = () => Number((store.db.prepare("SELECT COUNT(*) AS n FROM sources").get() as { n: number }).n);
  const before = sources();
  assert.throws(() => correctItem(store, old.id, "Two.", undefined), /no room/);
  assert.equal(sources(), before);
  assert.equal(store.get(old.id)!.supersededBy, null);
  store.close();
});

test("Undo on a note that was corrected since takes back the note as it is now", async (t) => {
  const { url, cookie } = await start(t);
  const first = (await call(url, "POST", "/api/records", cookie, { text: "The quince tree goes by the wall." })).body.item.id as number;
  const second = (await call(url, "POST", `/api/records/${first}/replace`, cookie, { text: "The quince tree goes by the gate." })).body.item.id as number;
  const third = (await call(url, "POST", `/api/records/${second}/replace`, cookie, { text: "The quince tree goes by the pond." })).body.item.id as number;
  const undo = await call(url, "POST", `/api/records/${first}/undo`, cookie, {});
  assert.deepEqual([undo.status, undo.body], [200, { undone: true }]);
  assert.deepEqual((await call(url, "GET", "/api/search?q=quince", cookie)).body.hits, []);
  for (const id of [first, second, third]) assert.notEqual((await call(url, "GET", `/api/records/${id}`, cookie)).body.item.retractedAt, null);
  assert.equal((await call(url, "POST", `/api/records/${first}/undo`, cookie, {})).status, 200, "pressed twice");
});

test("Undo that comes too late takes back neither the note nor its correction", () => {
  let at = Date.parse(NOW);
  const store = open(() => new Date(at).toISOString());
  const source = store.addSource({ kind: "conversation", title: "Chat" });
  const old = store.save({ kind: "note", text: "One.", origin: "said", sourceId: source });
  at += 299_000;
  const fixed = correctItem(store, old.id, "Two.", undefined);
  assert.equal(fixed.status, 201);
  at += 2_000;
  assert.equal(store.retract(old.id, 300), false);
  assert.deepEqual(store.history(old.id).map((i) => i.retractedAt), [null, null]);
  store.close();
});
