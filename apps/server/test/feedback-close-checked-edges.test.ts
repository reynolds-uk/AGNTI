// T83-05: edges of settling a feedback note and marking an item as checked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const T0 = "2026-03-15T09:00:00.000Z";
const T1 = "2026-03-15T10:00:00.000Z";
const T2 = "2026-03-15T11:00:00.000Z";

type T = { after: (fn: () => void | Promise<void>) => void };
type Started = Awaited<ReturnType<typeof startServer>>;

type SavedItem = {
  id: number;
  kind: string;
  text: string;
  projectId: number | null;
  lastChecked: string | null;
  confidential: boolean;
  supersededBy: number | null;
  retractedAt: string | null;
};

async function start(t: T, initial = T0, extra: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), "agnti-feedback-checked-edges-"));
  const data = join(root, "data");
  let now = initial;
  const server = await startServer({ dataDir: data, port: 0, now: () => now, ...extra });
  t.after(async () => { await server.close(); rmSync(root, { recursive: true, force: true }); });
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${server.url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  await response.text();
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  return {
    server,
    url: server.url,
    cookie,
    setClock: (value: string) => { now = value; },
  };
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
  return { status: response.status, body: parsed };
}

async function mark(url: string, cookie: string, note: string, about = "What colour are the tiles?"): Promise<number> {
  const r = await call(url, "POST", "/api/feedback", cookie, { kind: "answer", about, note });
  assert.equal(r.status, 201);
  return r.body.id as number;
}

async function save(url: string, cookie: string, text: string, extra: Record<string, unknown> = {}): Promise<SavedItem> {
  const r = await call(url, "POST", "/api/records", cookie, { kind: "fact", text, ...extra });
  assert.equal(r.status, 201);
  return r.body.item as SavedItem;
}

function feedbackRows(server: Started): number {
  return Number((server.store.db.prepare("SELECT COUNT(*) AS n FROM feedback").get() as { n: number }).n);
}

function feedbackClosedAt(server: Started, id: number): string | null {
  const row = server.store.db.prepare("SELECT closed_at AS at FROM feedback WHERE id = ?").get(id) as { at: string | null } | undefined;
  return row?.at ?? null;
}

function recordRows(server: Started): number {
  return Number((server.store.db.prepare("SELECT COUNT(*) AS n FROM records").get() as { n: number }).n);
}

function recordLastChecked(server: Started, id: number): string | null {
  const row = server.store.db.prepare("SELECT last_checked AS at FROM records WHERE id = ?").get(id) as { at: string | null } | undefined;
  return row?.at ?? null;
}

test("feedback close refuses ids that are not a note and writes nothing", async (t) => {
  const { server, url, cookie } = await start(t);
  const id = await mark(url, cookie, "Wrong supplier.");
  const rows = feedbackRows(server);

  for (const wrong of ["0", "-1", "1.5", "abc", String(id + 50)]) {
    const r = await call(url, "POST", `/api/feedback/${wrong}/close`, cookie, {});
    assert.equal(r.status, 404, wrong);
    assert.equal(feedbackClosedAt(server, id), null, `${wrong} settled the note`);
  }
  assert.equal(feedbackRows(server), rows);
  const open = await call(url, "GET", "/api/feedback", cookie);
  assert.deepEqual(open.body.open.map((note: { id: number }) => note.id), [id]);
});

test("closing a feedback note twice keeps the first time even after the clock moves", async (t) => {
  const { server, url, cookie, setClock } = await start(t);
  const id = await mark(url, cookie, "Wrong total.");
  setClock(T1);
  const once = await call(url, "POST", `/api/feedback/${id}/close`, cookie, {});
  assert.equal(once.status, 200);
  assert.equal(once.body.closed, true);
  assert.equal(once.body.closedAt, T1);

  setClock(T2);
  const twice = await call(url, "POST", `/api/feedback/${id}/close`, cookie, {});
  assert.equal(twice.status, 200);
  assert.equal(twice.body.closed, true);
  assert.equal(twice.body.closedAt, T1);
  assert.equal(feedbackClosedAt(server, id), T1);
  assert.equal(feedbackRows(server), 1);
  const open = await call(url, "GET", "/api/feedback", cookie);
  assert.equal(open.body.open.length, 0);
});

test("a feedback close body with any key is refused and changes nothing", async (t) => {
  const { server, url, cookie, setClock } = await start(t);
  const id = await mark(url, cookie, "Wrong name.");
  setClock(T1);
  for (const body of [
    { note: "changed" },
    { closed: true },
    { closedAt: T2 },
    { id: 99 },
    { anything: null },
  ]) {
    const r = await call(url, "POST", `/api/feedback/${id}/close`, cookie, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(feedbackClosedAt(server, id), null, JSON.stringify(body));
  }
  assert.equal(feedbackRows(server), 1);
  const open = await call(url, "GET", "/api/feedback", cookie);
  assert.deepEqual(open.body.open.map((note: { id: number }) => note.id), [id]);
});

test("settling one feedback note leaves the open list holding the others", async (t) => {
  const { server, url, cookie, setClock } = await start(t);
  const first = await mark(url, cookie, "The first answer was wrong.");
  const second = await mark(url, cookie, "The second answer was wrong.");
  const third = await mark(url, cookie, "The third answer was wrong.");

  setClock(T1);
  const closed = await call(url, "POST", `/api/feedback/${second}/close`, cookie, {});
  assert.equal(closed.status, 200);
  assert.equal(feedbackClosedAt(server, second), T1);
  assert.equal(feedbackRows(server), 3);

  const listed = await call(url, "GET", "/api/feedback", cookie);
  assert.equal(listed.status, 200);
  const open = listed.body.open as { id: number; closedAt: string | null }[];
  assert.deepEqual(
    open.map((note) => note.id).sort((a, b) => a - b),
    [first, third].sort((a, b) => a - b),
  );
  assert.equal(open.every((note) => note.closedAt === null), true);
});

test("settling a feedback note changes nothing about the item it was about", async (t) => {
  const { server, url, cookie, setClock } = await start(t);
  const item = await save(url, cookie, "The boiler was serviced in March.");
  const before = await call(url, "GET", `/api/records/${item.id}`, cookie);
  assert.equal(before.status, 200);
  const historyBefore = await call(url, "GET", `/api/records/${item.id}/history`, cookie);
  assert.equal(historyBefore.status, 200);

  const id = await mark(url, cookie, "That date was wrong.", String(item.id));
  setClock(T1);
  const closed = await call(url, "POST", `/api/feedback/${id}/close`, cookie, {});
  assert.equal(closed.status, 200);

  const after = await call(url, "GET", `/api/records/${item.id}`, cookie);
  assert.equal(after.status, 200);
  assert.deepEqual(after.body, before.body);
  const historyAfter = await call(url, "GET", `/api/records/${item.id}/history`, cookie);
  assert.deepEqual(historyAfter.body, historyBefore.body);
  assert.equal(recordRows(server), 1);
  assert.equal(recordLastChecked(server, item.id), null);
});

test("signed out, feedback close answers 401 and settles nothing", async (t) => {
  const { server, url, cookie, setClock } = await start(t);
  const id = await mark(url, cookie, "Wrong day.");
  setClock(T1);
  const r = await call(url, "POST", `/api/feedback/${id}/close`, null, {});
  assert.equal(r.status, 401);
  assert.equal(feedbackClosedAt(server, id), null);
  const open = await call(url, "GET", "/api/feedback", cookie);
  assert.deepEqual(open.body.open.map((note: { id: number }) => note.id), [id]);
});

test("checked refuses ids that are not a record and writes nothing", async (t) => {
  const { server, url, cookie, setClock } = await start(t);
  const item = await save(url, cookie, "The tiles are cream.");
  setClock(T1);
  const rows = recordRows(server);

  for (const wrong of ["0", "-1", "1.5", "abc", String(item.id + 50)]) {
    const r = await call(url, "POST", `/api/records/${wrong}/checked`, cookie, {});
    assert.equal(r.status, 404, wrong);
    assert.equal(recordLastChecked(server, item.id), null, `${wrong} marked the item`);
  }
  assert.equal(recordRows(server), rows);
  const read = await call(url, "GET", `/api/records/${item.id}`, cookie);
  assert.equal(read.body.item.lastChecked, null);
});

test("a checked body with any key is refused and changes nothing", async (t) => {
  const { server, url, cookie, setClock } = await start(t);
  const item = await save(url, cookie, "The tiles are cream.");
  setClock(T1);
  for (const body of [
    { lastChecked: T2 },
    { checked: true },
    { text: "changed" },
    { anything: null },
  ]) {
    const r = await call(url, "POST", `/api/records/${item.id}/checked`, cookie, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(recordLastChecked(server, item.id), null, JSON.stringify(body));
  }
  assert.equal(recordRows(server), 1);
  const history = await call(url, "GET", `/api/records/${item.id}/history`, cookie);
  assert.equal(history.body.history.length, 1);
});

test("a taken-back item and an already replaced item are refused with their own words", async (t) => {
  const { server, url, cookie, setClock } = await start(t, T0, { undoSeconds: 600 });
  const replacedOld = await save(url, cookie, "The joiner comes on Tuesday.");
  const replacement = await call(url, "POST", `/api/records/${replacedOld.id}/replace`, cookie, {
    text: "The joiner comes on Thursday.",
  });
  assert.equal(replacement.status, 201);
  const gone = await save(url, cookie, "A slip of the thumb.");
  const undone = await call(url, "POST", `/api/records/${gone.id}/undo`, cookie, {});
  assert.equal(undone.status, 200);
  setClock(T1);

  const onReplaced = await call(url, "POST", `/api/records/${replacedOld.id}/checked`, cookie, {});
  assert.equal(onReplaced.status, 409);
  assert.equal(onReplaced.body.error, "this item has already been replaced");
  const onGone = await call(url, "POST", `/api/records/${gone.id}/checked`, cookie, {});
  assert.equal(onGone.status, 409);
  assert.equal(onGone.body.error, "this item was taken back");

  assert.equal(recordLastChecked(server, replacedOld.id), null);
  assert.equal(recordLastChecked(server, gone.id), null);
  assert.equal(recordLastChecked(server, replacement.body.item.id), null);
  assert.equal(recordRows(server), 3);
});

test("marking an item checked twice moves the checked time forward and writes no new version", async (t) => {
  const { server, url, cookie, setClock } = await start(t);
  const item = await save(url, cookie, "The alarm word is on the fuse box.");

  setClock(T1);
  const once = await call(url, "POST", `/api/records/${item.id}/checked`, cookie, {});
  assert.equal(once.status, 200);
  assert.equal(once.body.item.lastChecked, T1);

  setClock(T2);
  const twice = await call(url, "POST", `/api/records/${item.id}/checked`, cookie, {});
  assert.equal(twice.status, 200);
  assert.equal(twice.body.item.lastChecked, T2);
  assert.equal(Date.parse(twice.body.item.lastChecked) > Date.parse(once.body.item.lastChecked), true);

  assert.equal(recordRows(server), 1);
  assert.equal(recordLastChecked(server, item.id), T2);
  const history = await call(url, "GET", `/api/records/${item.id}/history`, cookie);
  assert.equal(history.status, 200);
  assert.equal(history.body.history.length, 1);
  assert.equal(history.body.history[0].id, item.id);
  assert.equal(history.body.history[0].lastChecked, T2);
});

test("a confidential item can be checked and stays confidential", async (t) => {
  const { url, cookie, setClock } = await start(t);
  const item = await save(url, cookie, "The spare key is with the neighbour.", { confidential: true });
  assert.equal(item.confidential, true);

  setClock(T1);
  const r = await call(url, "POST", `/api/records/${item.id}/checked`, cookie, {});
  assert.equal(r.status, 200);
  assert.equal(r.body.item.id, item.id);
  assert.equal(r.body.item.confidential, true);
  assert.equal(r.body.item.lastChecked, T1);

  const read = await call(url, "GET", `/api/records/${item.id}`, cookie);
  assert.equal(read.status, 200);
  assert.equal(read.body.item.confidential, true);
  assert.equal(read.body.item.lastChecked, T1);
});

test("the checked reply holds the new checked time and changes nothing else", async (t) => {
  const { url, cookie, setClock } = await start(t);
  const item = await save(url, cookie, "The tiles are cream.");
  setClock(T2);

  const r = await call(url, "POST", `/api/records/${item.id}/checked`, cookie, {});
  assert.equal(r.status, 200);
  assert.equal(r.body.item.id, item.id);
  assert.equal(r.body.item.lastChecked, T2);
  for (const key of ["text", "kind", "projectId", "confidential"] as const) {
    assert.deepEqual(r.body.item[key], item[key], key);
  }
  assert.equal(r.body.item.supersededBy, null);
  assert.equal(r.body.item.retractedAt, null);

  const read = await call(url, "GET", `/api/records/${item.id}`, cookie);
  assert.equal(read.status, 200);
  assert.equal(read.body.item.lastChecked, T2);
});

test("signed out, checked answers 401 and marks nothing", async (t) => {
  const { server, url, cookie, setClock } = await start(t);
  const item = await save(url, cookie, "The tiles are cream.");
  setClock(T1);
  const r = await call(url, "POST", `/api/records/${item.id}/checked`, null, {});
  assert.equal(r.status, 401);
  assert.equal(recordLastChecked(server, item.id), null);
  const read = await call(url, "GET", `/api/records/${item.id}`, cookie);
  assert.equal(read.body.item.lastChecked, null);
});
