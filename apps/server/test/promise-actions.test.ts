import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-promise-actions-${label}-`));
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
  approvals: unknown[];
  needsYou: unknown[];
  failed: unknown[];
  running: unknown[];
  stuck: unknown[];
  commitments: { id: number; text: string; due: string | null }[];
};

type Brief = {
  headline: string;
  sections: { title: string; lines: string[] }[];
  madeAt: string;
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

test("marking a promise done adds a fact, drops it from Today and the brief, shows it since last looked, and Undo restores it", async () => {
  const t = tmp("done");
  let now = "2026-12-25T09:00:00.000Z";
  const server = await startServer({ dataDir: t.data, port: 0, now: () => now });
  try {
    const cookie = await signIn(server.url, t.data);
    const get = <T>(path: string) => call<T>(server.url, path, cookie);
    const post = <T>(path: string, body: unknown) => call<T>(server.url, path, cookie, "POST", body);

    const saved = await post<{ item: { id: number } }>("/api/records", {
      kind: "commitment",
      text: "Send the quote today",
    });
    assert.equal(saved.status, 201);
    const promiseId = saved.body.item.id;

    const beforeToday = await get<Today>("/api/today");
    assert.equal(beforeToday.body.commitments.some((entry) => entry.id === promiseId), true);
    const beforeBrief = await get<Brief>("/api/brief");
    assert.equal(beforeBrief.body.sections.some((section) =>
      section.lines.some((line) => line.includes("Send the quote today"))), true);

    const done = await post<{
      item: { id: number; kind: string; supersededBy: number | null; retractedAt: string | null };
      undoUntil: string;
    }>(`/api/records/${promiseId}/done`, {});
    assert.equal(done.status, 201);
    assert.equal(done.body.item.kind, "fact");
    assert.equal(done.body.item.supersededBy, null);
    assert.equal(done.body.item.retractedAt, null);
    assert.equal(Date.parse(done.body.undoUntil), Date.parse(now) + 300_000);

    const kept = await get<{ item: { kind: string; supersededBy: number | null; retractedAt: string | null } }>(
      `/api/records/${promiseId}`,
    );
    assert.equal(kept.status, 200);
    assert.equal(kept.body.item.kind, "commitment");
    assert.equal(kept.body.item.supersededBy, null);
    assert.equal(kept.body.item.retractedAt, null);

    const afterToday = await get<Today>("/api/today");
    assert.equal(afterToday.body.commitments.some((entry) => entry.id === promiseId), false);
    const afterBrief = await get<Brief>("/api/brief");
    assert.equal(afterBrief.body.headline, "Nothing needs you this morning.");
    assert.deepEqual(afterBrief.body.sections, []);

    const activity = await get<{ events: { kind: string; title: string }[] }>(
      `/api/activity?since=${encodeURIComponent("2026-12-25T08:00:00.000Z")}`,
    );
    assert.equal(activity.body.events.some((event) =>
      event.kind === "added" && event.title.includes("Marked done: Send the quote today")), true);

    const undone = await post<{ undone: boolean }>(`/api/records/${done.body.item.id}/undo`, {});
    assert.equal(undone.status, 200);
    assert.deepEqual(undone.body, { undone: true });
    const backToday = await get<Today>("/api/today");
    assert.equal(backToday.body.commitments.some((entry) => entry.id === promiseId), true);
    const backBrief = await get<Brief>("/api/brief");
    assert.equal(backBrief.body.headline, "1 thing needs you this morning.");
    assert.equal(backBrief.body.sections.find((section) => section.title === "Due today")?.lines[0], "Send the quote today");
  } finally {
    await server.close();
    t.done();
  }
});

test("moving a due day to tomorrow, next week or a chosen day adds facts, reorders by the new day, and Undo steps back", async () => {
  const t = tmp("due");
  let now = "2026-12-25T09:00:00.000Z";
  const server = await startServer({ dataDir: t.data, port: 0, now: () => now });
  try {
    const cookie = await signIn(server.url, t.data);
    const get = <T>(path: string) => call<T>(server.url, path, cookie);
    const post = <T>(path: string, body: unknown) => call<T>(server.url, path, cookie, "POST", body);

    const save = async (text: string): Promise<number> => {
      const reply = await post<{ item: { id: number } }>("/api/records", { kind: "commitment", text });
      assert.equal(reply.status, 201);
      return reply.body.item.id;
    };
    const first = await save("Send the invoice today");
    const second = await save("Book the MOT");
    const third = await save("Pay the deposit by the 20th");

    const tomorrow = await post<{
      item: { id: number; kind: string };
      undoUntil: string;
      due: string;
    }>(`/api/records/${first}/due`, { when: "tomorrow" });
    assert.equal(tomorrow.status, 201);
    assert.equal(tomorrow.body.item.kind, "fact");
    assert.equal(tomorrow.body.due, "2026-12-26");

    const nextWeek = await post<{ due: string }>(`/api/records/${second}/due`, { when: "next-week" });
    assert.equal(nextWeek.status, 201);
    assert.equal(nextWeek.body.due, "2027-01-01");

    const chosen = await post<{ due: string }>(`/api/records/${third}/due`, { due: "2027-02-03" });
    assert.equal(chosen.status, 201);
    assert.equal(chosen.body.due, "2027-02-03");

    const today = await get<Today>("/api/today");
    assert.deepEqual(
      today.body.commitments.map((entry) => ({ id: entry.id, text: entry.text, due: entry.due })),
      [
        { id: first, text: "Send the invoice today", due: "2026-12-26" },
        { id: second, text: "Book the MOT", due: "2027-01-01" },
        { id: third, text: "Pay the deposit by the 20th", due: "2027-02-03" },
      ],
    );
    for (const id of [first, second, third]) {
      const original = await get<{ item: { supersededBy: number | null; retractedAt: string | null } }>(`/api/records/${id}`);
      assert.equal(original.body.item.supersededBy, null);
      assert.equal(original.body.item.retractedAt, null);
    }

    now = "2026-12-26T09:00:00.000Z";
    const movedBrief = await get<Brief>("/api/brief");
    assert.equal(movedBrief.body.sections.find((section) => section.title === "Due today")?.lines[0], "Send the invoice today");

    now = "2026-12-25T09:00:00.000Z";
    const again = await post<{ item: { id: number }; due: string }>(
      `/api/records/${first}/due`,
      { when: "next-week" },
    );
    assert.equal(again.status, 201);
    assert.equal(again.body.due, "2027-01-01");
    const afterAgain = await get<Today>("/api/today");
    assert.equal(afterAgain.body.commitments.find((entry) => entry.id === first)?.due, "2027-01-01");

    const undo = await post<{ undone: boolean }>(`/api/records/${again.body.item.id}/undo`, {});
    assert.equal(undo.status, 200);
    const steppedBack = await get<Today>("/api/today");
    assert.equal(steppedBack.body.commitments.find((entry) => entry.id === first)?.due, "2026-12-26");
  } finally {
    await server.close();
    t.done();
  }
});

test("promise actions refuse plainly when the item is not a promise, is already done, or the due day is wrong", async () => {
  const t = tmp("refused");
  let now = "2026-12-25T09:00:00.000Z";
  const server = await startServer({ dataDir: t.data, port: 0, now: () => now });
  try {
    const cookie = await signIn(server.url, t.data);
    const post = <T>(path: string, body: unknown) => call<T>(server.url, path, cookie, "POST", body);
    const errorOf = async (path: string, body: unknown, status: number, message: string) => {
      const reply = await post<{ error: string }>(path, body);
      assert.equal(reply.status, status, `${path}: ${JSON.stringify(body)}`);
      assert.equal(reply.body.error, message);
    };

    const note = await post<{ item: { id: number } }>("/api/records", { kind: "note", text: "Remember the tape measure" });
    const noteId = note.body.item.id;
    await errorOf(`/api/records/${noteId}/done`, {}, 400, "only a promise can be marked done");
    await errorOf(`/api/records/${noteId}/due`, { when: "tomorrow" }, 400, "only a promise can have its due day moved");
    await errorOf("/api/records/999999/done", {}, 404, "no such record");
    await errorOf("/api/records/999999/due", { when: "tomorrow" }, 404, "no such record");

    const promise = await post<{ item: { id: number } }>("/api/records", {
      kind: "commitment",
      text: "Ring the surveyor today",
    });
    const promiseId = promise.body.item.id;
    await errorOf(`/api/records/${promiseId}/done`, { extra: true }, 400, "unexpected field");
    await errorOf(`/api/records/${promiseId}/due`, { extra: true }, 400, "unexpected field");
    await errorOf(`/api/records/${promiseId}/due`, {}, 400, "send a due day");
    await errorOf(`/api/records/${promiseId}/due`, { when: "tomorrow", due: "2026-12-26" }, 400, "send either due or when");
    await errorOf(`/api/records/${promiseId}/due`, { when: "soon" }, 400, "when must be tomorrow or next-week");
    await errorOf(`/api/records/${promiseId}/due`, { due: "2026-02-30" }, 400, "due must be a real day, like 2026-12-26");
    await errorOf(`/api/records/${promiseId}/due`, { due: "2026-12-24" }, 400, "due must be today or later");

    const done = await post<{ item: { id: number } }>(`/api/records/${promiseId}/done`, {});
    assert.equal(done.status, 201);
    await errorOf(`/api/records/${promiseId}/done`, {}, 409, "this promise is already done");
    await errorOf(`/api/records/${promiseId}/due`, { when: "tomorrow" }, 409, "this promise is already done");

    now = "2026-12-25T09:10:00.000Z";
    await errorOf(`/api/records/${done.body.item.id}/undo`, {}, 409, "too late to undo; supersede it instead");

    const takenBack = await post<{ item: { id: number } }>("/api/records", {
      kind: "commitment",
      text: "Taken back promise",
    });
    const undo = await post<{ undone: boolean }>(`/api/records/${takenBack.body.item.id}/undo`, {});
    assert.equal(undo.status, 200);
    await errorOf(`/api/records/${takenBack.body.item.id}/done`, {}, 409, "this promise is no longer current");
  } finally {
    await server.close();
    t.done();
  }
});

test("a done fact for a confidential promise stays confidential and out of search and activity words", async () => {
  const t = tmp("confidential");
  const now = "2026-12-25T09:00:00.000Z";
  const server = await startServer({ dataDir: t.data, port: 0, now: () => now });
  try {
    const cookie = await signIn(server.url, t.data);
    const get = <T>(path: string) => call<T>(server.url, path, cookie);
    const post = <T>(path: string, body: unknown) => call<T>(server.url, path, cookie, "POST", body);

    const sourceId = server.store.addSource({ kind: "conversation", title: "Said in AGNTI" });
    const privatePromise = server.store.save({
      kind: "commitment",
      text: "Pay the private settlement today",
      origin: "said",
      sourceId,
      confidential: true,
    });
    const done = await post<{ item: { id: number; confidential: boolean } }>(`/api/records/${privatePromise.id}/done`, {});
    assert.equal(done.status, 201);
    assert.equal(done.body.item.confidential, true);

    const found = await get<{ hits: unknown[] }>("/api/search?q=private");
    assert.deepEqual(found.body.hits, []);
    const activity = await get<{ events: { title: string }[] }>(
      `/api/activity?since=${encodeURIComponent("2026-12-25T08:00:00.000Z")}`,
    );
    assert.equal(activity.body.events.some((event) => event.title.includes("private")), false);
    assert.equal(activity.body.events.some((event) => event.title === "A confidential item"), true);
  } finally {
    await server.close();
    t.done();
  }
});
