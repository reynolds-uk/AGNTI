// T87-09: a second reader on promise actions: repeats, refusals, clocks, long words
// and confidentiality. Every test sets its own clock and temporary folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Item, RecordStore } from "../src/index.ts";

// The days and hours below are those of London, wherever this runs.
process.env.TZ = "Europe/London";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-promise-second-${label}-`));
  return { root, data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const codeIn = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: codeIn(data) }),
  });
  assert.equal(response.status, 200);
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  await response.text();
  return cookie;
}

type Today = {
  commitments: { id: number; text: string; due: string | null }[];
};

async function call<T>(
  url: string,
  path: string,
  cookie: string,
  method = "GET",
  body?: unknown,
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${url}${path}`, {
    method,
    headers: body === undefined ? { cookie } : { ...H, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: (text === "" ? null : JSON.parse(text)) as T };
}

type App = {
  server: Awaited<ReturnType<typeof startServer>>;
  setNow: (iso: string) => void;
  get: <T>(path: string) => Promise<{ status: number; body: T }>;
  post: <T>(path: string, body: unknown) => Promise<{ status: number; body: T }>;
};

async function withApp(label: string, startNow: string, run: (app: App) => Promise<void>): Promise<void> {
  const t = tmp(label);
  let now = startNow;
  const server = await startServer({ dataDir: t.data, port: 0, now: () => now });
  try {
    const cookie = await signIn(server.url, t.data);
    await run({
      server,
      setNow: (iso: string) => { now = iso; },
      get: <T>(path: string) => call<T>(server.url, path, cookie),
      post: <T>(path: string, body: unknown) => call<T>(server.url, path, cookie, "POST", body),
    });
  } finally {
    await server.close();
    t.done();
  }
}

async function saveRecord(
  app: App,
  kind: "commitment" | "note" | "fact" | "decision",
  text: string,
  extra: Record<string, unknown> = {},
): Promise<Item> {
  const reply = await app.post<{ item: Item }>("/api/records", { kind, text, ...extra });
  assert.equal(reply.status, 201);
  return reply.body.item;
}

function countTable(store: RecordStore, table: "records" | "sources"): number {
  return Number((store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);
}

function countSources(store: RecordStore, locator: string): number {
  return Number(
    (store.db.prepare("SELECT COUNT(*) AS n FROM sources WHERE locator = ?").get(locator) as { n: number }).n,
  );
}

function countPromiseSources(store: RecordStore): number {
  return Number(
    (store.db.prepare("SELECT COUNT(*) AS n FROM sources WHERE locator LIKE 'promise:%'").get() as { n: number }).n,
  );
}

test("marking a promise done twice keeps one done fact and the promise's own words", async () => {
  await withApp("done-twice", "2026-12-25T09:00:00.000Z", async (app) => {
    const promise = await saveRecord(app, "commitment", "Send the signed quote to the mill.");
    const first = await app.post<{ item: Item }>(`/api/records/${promise.id}/done`, {});
    assert.equal(first.status, 201);
    assert.equal(first.body.item.kind, "fact");

    app.setNow("2026-12-25T09:01:00.000Z");
    const second = await app.post<{ error: string }>(`/api/records/${promise.id}/done`, {});
    assert.equal(second.status, 409);
    assert.equal(second.body.error, "this promise is already done");
    assert.equal(countSources(app.server.store, `promise:${promise.id}:done`), 1);

    const kept = await app.get<{ item: Item }>(`/api/records/${promise.id}`);
    assert.equal(kept.status, 200);
    assert.equal(kept.body.item.kind, "commitment");
    assert.equal(kept.body.item.text, "Send the signed quote to the mill.");
    assert.equal(kept.body.item.retractedAt, null);
    assert.equal(kept.body.item.supersededBy, null);
    const today = await app.get<Today>("/api/today");
    assert.equal(today.body.commitments.some((entry) => entry.id === promise.id), false);
  });
});

test("undoing a done fact twice keeps the first mark and puts the promise back once", async () => {
  await withApp("undo-twice", "2026-12-25T09:00:00.000Z", async (app) => {
    const promise = await saveRecord(app, "commitment", "Ring the surveyor before lunch.");
    const done = await app.post<{ item: Item }>(`/api/records/${promise.id}/done`, {});
    assert.equal(done.status, 201);

    const first = await app.post<{ undone: boolean }>(`/api/records/${done.body.item.id}/undo`, {});
    assert.equal(first.status, 200);
    assert.deepEqual(first.body, { undone: true });
    const marked = await app.get<{ item: Item }>(`/api/records/${done.body.item.id}`);
    assert.ok(marked.body.item.retractedAt);
    const recordsAfterFirst = countTable(app.server.store, "records");
    const sourcesAfterFirst = countTable(app.server.store, "sources");

    app.setNow("2026-12-25T09:10:00.000Z");
    const second = await app.post<{ undone: boolean }>(`/api/records/${done.body.item.id}/undo`, {});
    assert.equal(second.status, 200);
    assert.deepEqual(second.body, { undone: true });
    const after = await app.get<{ item: Item }>(`/api/records/${done.body.item.id}`);
    assert.equal(after.body.item.retractedAt, marked.body.item.retractedAt);
    assert.equal(countTable(app.server.store, "records"), recordsAfterFirst);
    assert.equal(countTable(app.server.store, "sources"), sourcesAfterFirst);

    const today = await app.get<Today>("/api/today");
    const entries = today.body.commitments.filter((entry) => entry.id === promise.id);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].text, "Ring the surveyor before lunch.");
  });
});

test("undoing a done fact leaves an earlier moved due day in force, and undoing that restores the words' day", async () => {
  await withApp("undo-layers", "2026-12-25T09:00:00.000Z", async (app) => {
    const promise = await saveRecord(app, "commitment", "Send the invoice today.");
    const move = await app.post<{ item: Item; due: string }>(
      `/api/records/${promise.id}/due`,
      { due: "2027-02-03" },
    );
    assert.equal(move.status, 201);
    assert.equal(move.body.due, "2027-02-03");

    const done = await app.post<{ item: Item }>(`/api/records/${promise.id}/done`, {});
    assert.equal(done.status, 201);
    const undoDone = await app.post<{ undone: boolean }>(`/api/records/${done.body.item.id}/undo`, {});
    assert.equal(undoDone.status, 200);

    const middle = await app.get<Today>("/api/today");
    const moved = middle.body.commitments.find((entry) => entry.id === promise.id);
    assert.equal(moved?.text, "Send the invoice today.");
    assert.equal(moved?.due, "2027-02-03");

    const undoMove = await app.post<{ undone: boolean }>(`/api/records/${move.body.item.id}/undo`, {});
    assert.equal(undoMove.status, 200);
    const final = await app.get<Today>("/api/today");
    const fromWords = final.body.commitments.find((entry) => entry.id === promise.id);
    assert.equal(fromWords?.text, "Send the invoice today.");
    assert.equal(fromWords?.due, "2026-12-25");

    const kept = await app.get<{ item: Item }>(`/api/records/${promise.id}`);
    assert.equal(kept.body.item.text, "Send the invoice today.");
  });
});

test("a due day of today is accepted while the UK day, not UTC, decides what is past", async () => {
  await withApp("due-today", "2026-06-25T22:30:00.000Z", async (app) => {
    const promise = await saveRecord(app, "commitment", "Send the summer schedule.");
    const today = await app.post<{ item: Item; due: string }>(
      `/api/records/${promise.id}/due`,
      { due: "2026-06-25" },
    );
    assert.equal(today.status, 201);
    assert.equal(today.body.due, "2026-06-25");

    app.setNow("2026-06-25T23:30:00.000Z");
    const recordsBefore = countTable(app.server.store, "records");
    const sourcesBefore = countTable(app.server.store, "sources");
    const past = await app.post<{ error: string }>(
      `/api/records/${promise.id}/due`,
      { due: "2026-06-25" },
    );
    assert.equal(past.status, 400);
    assert.equal(past.body.error, "due must be today or later");
    assert.equal(countTable(app.server.store, "records"), recordsBefore);
    assert.equal(countTable(app.server.store, "sources"), sourcesBefore);

    const next = await app.post<{ item: Item; due: string }>(
      `/api/records/${promise.id}/due`,
      { due: "2026-06-26" },
    );
    assert.equal(next.status, 201);
    assert.equal(next.body.due, "2026-06-26");

    const kept = await app.get<{ item: Item }>(`/api/records/${promise.id}`);
    assert.equal(kept.body.item.text, "Send the summer schedule.");
  });
});

test("a due day fifty years on and near the end of the calendar are accepted and sorted", async () => {
  await withApp("due-far", "2026-12-25T09:00:00.000Z", async (app) => {
    const first = await saveRecord(app, "commitment", "Pay the deposit by the 20th.");
    const second = await saveRecord(app, "commitment", "Ring the surveyor.");
    const far = await app.post<{ item: Item; due: string }>(
      `/api/records/${first.id}/due`,
      { due: "2076-12-25" },
    );
    assert.equal(far.status, 201);
    assert.equal(far.body.due, "2076-12-25");
    const last = await app.post<{ item: Item; due: string }>(
      `/api/records/${second.id}/due`,
      { due: "9999-12-31" },
    );
    assert.equal(last.status, 201);
    assert.equal(last.body.due, "9999-12-31");

    const today = await app.get<Today>("/api/today");
    assert.deepEqual(
      today.body.commitments.map((entry) => ({ id: entry.id, text: entry.text, due: entry.due })),
      [
        { id: first.id, text: "Pay the deposit by the 20th.", due: "2076-12-25" },
        { id: second.id, text: "Ring the surveyor.", due: "9999-12-31" },
      ],
    );
    const kept = await app.get<{ item: Item }>(`/api/records/${first.id}`);
    assert.equal(kept.body.item.text, "Pay the deposit by the 20th.");
  });
});

test("a due day or when value that is not a real day is refused and adds nothing", async () => {
  await withApp("due-bad", "2026-12-25T09:00:00.000Z", async (app) => {
    const promise = await saveRecord(app, "commitment", "Book the annual service.");
    const recordsBefore = countTable(app.server.store, "records");
    const sourcesBefore = countTable(app.server.store, "sources");
    const badDays: unknown[] = [
      null,
      20261226,
      true,
      {},
      [],
      "",
      " ",
      "2026-12-26T00:00:00Z",
      "26-12-2026",
      "2026-13-01",
      "2026-00-10",
      "2026-01-32",
      "2026-02-29",
      "2025-02-29",
      "2026-04-31",
      "0999-12-31",
      " 2026-12-26",
      "2026-12-26 ",
    ];
    for (const due of badDays) {
      const reply = await app.post<{ error: string }>(`/api/records/${promise.id}/due`, { due });
      assert.equal(reply.status, 400, `due: ${JSON.stringify(due)}`);
      assert.equal(reply.body.error, "due must be a real day, like 2026-12-26");
    }
    const badWhens: unknown[] = [null, "today", "yesterday", "fortnight", 7, true, {}];
    for (const when of badWhens) {
      const reply = await app.post<{ error: string }>(`/api/records/${promise.id}/due`, { when });
      assert.equal(reply.status, 400, `when: ${JSON.stringify(when)}`);
      assert.equal(reply.body.error, "when must be tomorrow or next-week");
    }
    const missing = await app.post<{ error: string }>(`/api/records/${promise.id}/due`, {});
    assert.equal(missing.status, 400);
    assert.equal(missing.body.error, "send a due day");
    const both = await app.post<{ error: string }>(
      `/api/records/${promise.id}/due`,
      { due: "2026-12-26", when: "tomorrow" },
    );
    assert.equal(both.status, 400);
    assert.equal(both.body.error, "send either due or when");

    assert.equal(countTable(app.server.store, "records"), recordsBefore);
    assert.equal(countTable(app.server.store, "sources"), sourcesBefore);
    const kept = await app.get<{ item: Item }>(`/api/records/${promise.id}`);
    assert.equal(kept.body.item.text, "Book the annual service.");
  });
});

test("a promise and its moved due day behave across the spring clock change", async () => {
  await withApp("spring-clocks", "2026-03-28T23:30:00.000Z", async (app) => {
    const byWords = await saveRecord(app, "commitment", "Check the roof by Friday.");
    const tomorrow = await saveRecord(app, "commitment", "Send the keys tomorrow.");
    const moved = await app.post<{ item: Item; due: string }>(
      `/api/records/${tomorrow.id}/due`,
      { when: "tomorrow" },
    );
    assert.equal(moved.status, 201);
    assert.equal(moved.body.due, "2026-03-29");

    const beforeJump = await saveRecord(app, "commitment", "Call the plumber.");
    app.setNow("2026-03-29T00:30:00.000Z");
    const earlyPast = await app.post<{ error: string }>(
      `/api/records/${beforeJump.id}/due`,
      { due: "2026-03-28" },
    );
    assert.equal(earlyPast.status, 400);
    assert.equal(earlyPast.body.error, "due must be today or later");
    const earlyToday = await app.post<{ item: Item; due: string }>(
      `/api/records/${beforeJump.id}/due`,
      { due: "2026-03-29" },
    );
    assert.equal(earlyToday.status, 201);
    assert.equal(earlyToday.body.due, "2026-03-29");

    const afterJump = await saveRecord(app, "commitment", "Book the van.");
    app.setNow("2026-03-29T01:30:00.000Z");
    const latePast = await app.post<{ error: string }>(
      `/api/records/${afterJump.id}/due`,
      { due: "2026-03-28" },
    );
    assert.equal(latePast.status, 400);
    assert.equal(latePast.body.error, "due must be today or later");
    const lateToday = await app.post<{ item: Item; due: string }>(
      `/api/records/${afterJump.id}/due`,
      { due: "2026-03-29" },
    );
    assert.equal(lateToday.status, 201);
    assert.equal(lateToday.body.due, "2026-03-29");

    const today = await app.get<Today>("/api/today");
    const dueOf = (id: number) => today.body.commitments.find((entry) => entry.id === id)?.due;
    assert.equal(dueOf(byWords.id), "2026-04-03");
    assert.equal(dueOf(tomorrow.id), "2026-03-29");
    assert.equal(dueOf(beforeJump.id), "2026-03-29");
    assert.equal(dueOf(afterJump.id), "2026-03-29");
    const kept = await app.get<{ item: Item }>(`/api/records/${byWords.id}`);
    assert.equal(kept.body.item.text, "Check the roof by Friday.");
  });
});

test("a promise and its moved due day behave across the autumn clock change", async () => {
  await withApp("autumn-clocks", "2026-10-24T22:30:00.000Z", async (app) => {
    const byWords = await saveRecord(app, "commitment", "Pay the deposit by Friday.");
    const tomorrow = await saveRecord(app, "commitment", "Send the report tomorrow.");
    const moved = await app.post<{ item: Item; due: string }>(
      `/api/records/${tomorrow.id}/due`,
      { when: "tomorrow" },
    );
    assert.equal(moved.status, 201);
    assert.equal(moved.body.due, "2026-10-25");

    const beforeFallBack = await saveRecord(app, "commitment", "Wash the van.");
    app.setNow("2026-10-25T00:30:00.000Z");
    const earlyPast = await app.post<{ error: string }>(
      `/api/records/${beforeFallBack.id}/due`,
      { due: "2026-10-24" },
    );
    assert.equal(earlyPast.status, 400);
    assert.equal(earlyPast.body.error, "due must be today or later");
    const earlyToday = await app.post<{ item: Item; due: string }>(
      `/api/records/${beforeFallBack.id}/due`,
      { due: "2026-10-25" },
    );
    assert.equal(earlyToday.status, 201);
    assert.equal(earlyToday.body.due, "2026-10-25");

    const afterFallBack = await saveRecord(app, "commitment", "Return the ladder.");
    app.setNow("2026-10-25T01:30:00.000Z");
    const latePast = await app.post<{ error: string }>(
      `/api/records/${afterFallBack.id}/due`,
      { due: "2026-10-24" },
    );
    assert.equal(latePast.status, 400);
    assert.equal(latePast.body.error, "due must be today or later");
    const lateToday = await app.post<{ item: Item; due: string }>(
      `/api/records/${afterFallBack.id}/due`,
      { due: "2026-10-25" },
    );
    assert.equal(lateToday.status, 201);
    assert.equal(lateToday.body.due, "2026-10-25");

    const today = await app.get<Today>("/api/today");
    const dueOf = (id: number) => today.body.commitments.find((entry) => entry.id === id)?.due;
    assert.equal(dueOf(byWords.id), "2026-10-30");
    assert.equal(dueOf(tomorrow.id), "2026-10-25");
    assert.equal(dueOf(beforeFallBack.id), "2026-10-25");
    assert.equal(dueOf(afterFallBack.id), "2026-10-25");
    const kept = await app.get<{ item: Item }>(`/api/records/${tomorrow.id}`);
    assert.equal(kept.body.item.text, "Send the report tomorrow.");
  });
});

test("an action on a note, a fact or a decision is refused in plain words and changes nothing", async () => {
  await withApp("not-promises", "2026-12-25T09:00:00.000Z", async (app) => {
    const record = [
      await saveRecord(app, "note", "Remember the tape measure."),
      await saveRecord(app, "fact", "The wall is brick."),
      await saveRecord(app, "decision", "Use a quartz worktop."),
    ];
    for (const item of record) {
      const done = await app.post<{ error: string }>(`/api/records/${item.id}/done`, {});
      assert.equal(done.status, 400, `done on ${item.kind}`);
      assert.equal(done.body.error, "only a promise can be marked done");
      const due = await app.post<{ error: string }>(
        `/api/records/${item.id}/due`,
        { when: "tomorrow" },
      );
      assert.equal(due.status, 400, `due on ${item.kind}`);
      assert.equal(due.body.error, "only a promise can have its due day moved");
      const kept = await app.get<{ item: Item }>(`/api/records/${item.id}`);
      assert.equal(kept.body.item.kind, item.kind);
      assert.equal(kept.body.item.text, item.text);
      assert.equal(kept.body.item.retractedAt, null);
      assert.equal(kept.body.item.supersededBy, null);
    }
    assert.equal(countPromiseSources(app.server.store), 0);
  });
});

test("an action on the id of nothing is refused with 404 and writes nothing", async () => {
  await withApp("no-record", "2026-12-25T09:00:00.000Z", async (app) => {
    const recordsBefore = countTable(app.server.store, "records");
    const sourcesBefore = countTable(app.server.store, "sources");

    for (const id of ["0", "999999", "9007199254740993"]) {
      const done = await app.post<{ error: string }>(`/api/records/${id}/done`, {});
      assert.equal(done.status, 404, `done on ${id}`);
      assert.equal(done.body.error, "no such record");
      const due = await app.post<{ error: string }>(`/api/records/${id}/due`, { when: "tomorrow" });
      assert.equal(due.status, 404, `due on ${id}`);
      assert.equal(due.body.error, "no such record");
      const undo = await app.post<{ error: string }>(`/api/records/${id}/undo`, {});
      assert.equal(undo.status, 404, `undo on ${id}`);
      assert.equal(undo.body.error, "no such record");
    }
    for (const path of ["/api/records/abc/done", "/api/records/-1/due"]) {
      const reply = await app.post<{ error: string }>(path, {});
      assert.equal(reply.status, 404, path);
      assert.equal(reply.body.error, "no such address");
    }

    assert.equal(countTable(app.server.store, "records"), recordsBefore);
    assert.equal(countTable(app.server.store, "sources"), sourcesBefore);
  });
});

test("marking done or moving the due day of a promise that was taken back is refused", async () => {
  await withApp("taken-back", "2026-12-25T09:00:00.000Z", async (app) => {
    const promise = await saveRecord(app, "commitment", "Order the garden room glazing.");
    const undone = await app.post<{ undone: boolean }>(`/api/records/${promise.id}/undo`, {});
    assert.equal(undone.status, 200);
    const before = await app.get<{ item: Item }>(`/api/records/${promise.id}`);
    assert.ok(before.body.item.retractedAt);

    const done = await app.post<{ error: string }>(`/api/records/${promise.id}/done`, {});
    assert.equal(done.status, 409);
    assert.equal(done.body.error, "this promise is no longer current");
    const due = await app.post<{ error: string }>(
      `/api/records/${promise.id}/due`,
      { when: "tomorrow" },
    );
    assert.equal(due.status, 409);
    assert.equal(due.body.error, "this promise is no longer current");

    const after = await app.get<{ item: Item }>(`/api/records/${promise.id}`);
    assert.equal(after.body.item.text, "Order the garden room glazing.");
    assert.equal(after.body.item.retractedAt, before.body.item.retractedAt);
    assert.equal(after.body.item.supersededBy, null);
    assert.equal(countPromiseSources(app.server.store), 0);
  });
});

test("a confidential promise stays confidential and its words appear in no reply that lists what was done", async () => {
  await withApp("confidential", "2026-12-25T09:00:00.000Z", async (app) => {
    const privateWords = "Settle the private harbour fence account today.";
    const promise = await saveRecord(app, "commitment", privateWords, { confidential: true });

    const moved = await app.post<{ item: Item; due: string }>(
      `/api/records/${promise.id}/due`,
      { due: "2026-12-26" },
    );
    assert.equal(moved.status, 201);
    assert.equal(moved.body.item.confidential, true);
    assert.equal(moved.body.due, "2026-12-26");
    const done = await app.post<{ item: Item }>(`/api/records/${promise.id}/done`, {});
    assert.equal(done.status, 201);
    assert.equal(done.body.item.confidential, true);

    const replies = [
      await app.get<unknown>("/api/today"),
      await app.get<unknown>("/api/brief"),
      await app.get<unknown>(`/api/activity?since=${encodeURIComponent("2026-12-25T08:00:00.000Z")}`),
      await app.get<unknown>("/api/search?q=harbour"),
      await app.get<unknown>("/api/search?q=private"),
      await app.get<unknown>("/api/search?q=Marked"),
    ];
    for (const reply of replies) {
      assert.equal(reply.status, 200);
      const text = JSON.stringify(reply.body);
      assert.equal(text.includes("harbour"), false);
      assert.equal(text.includes("fence"), false);
      assert.equal(text.includes("private"), false);
    }
    const today = replies[0].body as Today;
    assert.deepEqual(today.commitments, []);
    const activity = replies[2].body as { events: { title: string }[] };
    assert.equal(activity.events.some((event) => event.title === "A confidential item"), true);

    const kept = await app.get<{ item: Item }>(`/api/records/${promise.id}`);
    assert.equal(kept.body.item.text, privateWords);
    assert.equal(kept.body.item.confidential, true);
  });
});

test("two actions at the same moment leave one done fact and keep the later of two due moves", async () => {
  await withApp("same-moment", "2026-12-25T09:00:00.000Z", async (app) => {
    const first = await saveRecord(app, "commitment", "Send the draft.");
    const replies = await Promise.all([
      app.post<{ item?: Item; error?: string }>(`/api/records/${first.id}/done`, {}),
      app.post<{ item?: Item; error?: string }>(`/api/records/${first.id}/done`, {}),
    ]);
    assert.deepEqual(replies.map((reply) => reply.status).sort((a, b) => a - b), [201, 409]);
    const refused = replies.find((reply) => reply.status === 409);
    assert.equal(refused?.body.error, "this promise is already done");
    assert.equal(countSources(app.server.store, `promise:${first.id}:done`), 1);
    const kept = await app.get<{ item: Item }>(`/api/records/${first.id}`);
    assert.equal(kept.body.item.text, "Send the draft.");

    const second = await saveRecord(app, "commitment", "Book the van.");
    const one = await app.post<{ item: Item; due: string }>(
      `/api/records/${second.id}/due`,
      { due: "2027-01-01" },
    );
    const two = await app.post<{ item: Item; due: string }>(
      `/api/records/${second.id}/due`,
      { due: "2027-02-02" },
    );
    assert.equal(one.status, 201);
    assert.equal(two.status, 201);
    assert.equal(one.body.item.importedAt, two.body.item.importedAt);
    const today = await app.get<Today>("/api/today");
    const moved = today.body.commitments.find((entry) => entry.id === second.id);
    assert.equal(moved?.text, "Book the van.");
    assert.equal(moved?.due, "2027-02-02");
  });
});

test("a promise whose words say by Friday keeps that day on a Friday at 23:59", async () => {
  await withApp("friday-late", "2026-12-25T23:59:00.000Z", async (app) => {
    const byFriday = await saveRecord(app, "commitment", "Send the roof quote by Friday.");
    const today = await saveRecord(app, "commitment", "Call the bank today.");
    const reply = await app.get<Today>("/api/today");
    const dueOf = (id: number) => reply.body.commitments.find((entry) => entry.id === id)?.due;
    assert.equal(dueOf(byFriday.id), "2027-01-01");
    assert.equal(dueOf(today.id), "2026-12-25");
    const kept = await app.get<{ item: Item }>(`/api/records/${byFriday.id}`);
    assert.equal(kept.body.item.text, "Send the roof quote by Friday.");
  });
});

test("moving a promise's due day overrides its words and undo restores the day from its words", async () => {
  await withApp("due-overrides-words", "2026-12-25T09:00:00.000Z", async (app) => {
    const promise = await saveRecord(app, "commitment", "Send the quote by Friday.");
    const before = await app.get<Today>("/api/today");
    assert.equal(before.body.commitments.find((entry) => entry.id === promise.id)?.due, "2027-01-01");

    const moved = await app.post<{ item: Item; due: string }>(
      `/api/records/${promise.id}/due`,
      { due: "2027-02-03" },
    );
    assert.equal(moved.status, 201);
    const afterMove = await app.get<Today>("/api/today");
    assert.equal(afterMove.body.commitments.find((entry) => entry.id === promise.id)?.due, "2027-02-03");

    const undone = await app.post<{ undone: boolean }>(`/api/records/${moved.body.item.id}/undo`, {});
    assert.equal(undone.status, 200);
    const afterUndo = await app.get<Today>("/api/today");
    assert.equal(afterUndo.body.commitments.find((entry) => entry.id === promise.id)?.due, "2027-01-01");
    const kept = await app.get<{ item: Item }>(`/api/records/${promise.id}`);
    assert.equal(kept.body.item.text, "Send the quote by Friday.");
  });
});

test("a promise of 20,000 characters keeps its own words while each action fact stays within the limit", async () => {
  await withApp("long-words", "2026-12-25T09:00:00.000Z", async (app) => {
    const longText = "a".repeat(20000);
    const promise = await saveRecord(app, "commitment", longText);
    assert.equal(promise.text.length, 20000);

    const moved = await app.post<{ item: Item; due: string }>(
      `/api/records/${promise.id}/due`,
      { due: "2027-01-01" },
    );
    assert.equal(moved.status, 201);
    assert.equal(moved.body.item.text.length, 20000);
    assert.equal(moved.body.item.text.startsWith("Moved the due day: "), true);
    assert.equal(moved.body.item.text.endsWith("…"), true);

    const done = await app.post<{ item: Item }>(`/api/records/${promise.id}/done`, {});
    assert.equal(done.status, 201);
    assert.equal(done.body.item.text.length, 20000);
    assert.equal(done.body.item.text.startsWith("Marked done: "), true);
    assert.equal(done.body.item.text.endsWith("…"), true);

    const kept = await app.get<{ item: Item }>(`/api/records/${promise.id}`);
    assert.equal(kept.body.item.text, longText);
    assert.equal(kept.body.item.text.length, 20000);
  });
});
