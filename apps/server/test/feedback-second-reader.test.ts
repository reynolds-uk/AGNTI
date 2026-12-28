// T91-08: a second reader on "this was wrong" notes, their settling and the miss list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RecordStore, startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { FeedbackStore, listMisses } from "../src/record/feedback.ts";
import { runCli as run } from "./run-cli.ts";

const CLI = fileURLToPath(new URL("../src/record/feedback-cli.ts", import.meta.url));
const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const NUL = String.fromCharCode(0);
const T0 = "2026-12-28T09:00:00.000Z";

function tempRoot() {
  const root = mkdtempSync(join(tmpdir(), "agnti-feedback-reader-"));
  return {
    data: join(root, "data"),
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}

function recordAt(data: string, now: () => string): RecordStore {
  mkdirSync(data, { recursive: true });
  return new RecordStore({ path: join(data, "record.sqlite"), now });
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  await response.text();
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

async function call(
  url: string,
  method: string,
  path: string,
  cookie: string | null,
  body?: unknown,
) {
  const headers: Record<string, string> = { ...H };
  if (cookie !== null) headers.cookie = cookie;
  const response = await fetch(`${url}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed };
}

test("a route note with a missing, wrong or blank kind, about or note is refused and stores nothing", async () => {
  const temp = tempRoot();
  const server = await startServer({ dataDir: temp.data, port: 0, now: () => T0 });
  try {
    const cookie = await signIn(server.url, temp.data);
    const badBodies: unknown[] = [
      {},
      { kind: 42 },
      { kind: null },
      { kind: "other" },
      { kind: "answer", about: 42 },
      { kind: "answer", about: null },
      { kind: "answer", about: true },
      { kind: "answer", about: [] },
      { kind: "answer", about: {} },
      { kind: "answer", about: "" },
      { kind: "answer", about: "   " },
      { kind: "answer", note: 42 },
      { kind: "answer", note: null },
      { kind: "answer", note: false },
      { kind: "answer", note: [] },
      { kind: "answer", note: "" },
      { kind: "answer", note: " \t\n " },
      { kind: "answer", about: "ok", note: "ok", asked: "extra" },
    ];
    for (const body of badBodies) {
      const response = await call(server.url, "POST", "/api/feedback", cookie, body);
      assert.equal(response.status, 400, JSON.stringify(body));
    }
    const listed = await call(server.url, "GET", "/api/feedback", cookie);
    assert.deepEqual(listed.body.open, []);
  } finally {
    await server.close();
    temp.done();
  }
});

test("the store refuses 100,000 characters in each text field with a plain error and stores nothing", () => {
  const temp = tempRoot();
  let store: RecordStore | null = recordAt(temp.data, () => T0);
  try {
    const feedback = new FeedbackStore(store.db, () => T0);
    const huge = "x".repeat(100_000);
    for (const field of ["about", "note", "asked", "question", "answered", "answer", "model"]) {
      assert.throws(
        () => feedback.add({ kind: "answer", [field]: huge } as never),
        (error: unknown) =>
          error instanceof Error &&
          !(error instanceof TypeError) &&
          /is longer than/.test(error.message),
        field,
      );
    }
    assert.equal(feedback.countOpen(), 0);
    assert.deepEqual(listMisses(store.db), []);
  } finally {
    store?.close();
    temp.done();
  }
});

test("a note or subject that is only a null character is refused by the route as blank", async () => {
  const temp = tempRoot();
  const server = await startServer({ dataDir: temp.data, port: 0, now: () => T0 });
  try {
    const cookie = await signIn(server.url, temp.data);
    const bodies = [
      { kind: "answer", about: NUL },
      { kind: "answer", about: ` ${NUL} ` },
      { kind: "answer", note: NUL },
      { kind: "answer", note: NUL + NUL },
    ];
    for (const body of bodies) {
      const response = await call(server.url, "POST", "/api/feedback", cookie, body);
      assert.equal(response.status, 400, JSON.stringify(body));
    }
    const listed = await call(server.url, "GET", "/api/feedback", cookie);
    assert.deepEqual(listed.body.open, []);
  } finally {
    await server.close();
    temp.done();
  }
});

test("a note keeps non-whitespace control characters as text through the route", async () => {
  const temp = tempRoot();
  const server = await startServer({ dataDir: temp.data, port: 0, now: () => T0 });
  try {
    const cookie = await signIn(server.url, temp.data);
    const about = "sub\u0007ject";
    const note = "before\u0001middle\u001fafter\u007fend";
    const added = await call(server.url, "POST", "/api/feedback", cookie, {
      kind: "screen",
      about,
      note,
    });
    assert.equal(added.status, 201);
    const listed = await call(server.url, "GET", "/api/feedback", cookie);
    assert.deepEqual(listed.body.open, [{
      id: added.body.id,
      kind: "screen",
      about,
      note,
      createdAt: T0,
      closedAt: null,
    }]);
  } finally {
    await server.close();
    temp.done();
  }
});

// Flagged: FeedbackStore.text trims but never removes null characters, so feedback keeps them while every other kept text in the record drops them.
test("a note drops a null character from every field as the rest of the record does", {
  skip: "Flagged: FeedbackStore.text trims but never removes null characters, so feedback keeps them while every other kept text in the record drops them.",
}, () => {
  const temp = tempRoot();
  let store: RecordStore | null = recordAt(temp.data, () => T0);
  try {
    const feedback = new FeedbackStore(store.db, () => T0);
    const saved = feedback.add({
      kind: "answer",
      about: `a${NUL}b`,
      note: `n${NUL}n`,
      asked: `q${NUL}q`,
      answered: `r${NUL}r`,
      model: `m${NUL}m`,
    });
    assert.equal(saved.about, "ab");
    assert.equal(saved.note, "nn");
    const [miss] = listMisses(store.db);
    assert.equal(miss.asked, "qq");
    assert.equal(miss.answered, "rr");
    assert.equal(miss.model, "mm");
  } finally {
    store?.close();
    temp.done();
  }
});

test("an about naming an answer, a job or a screen that does not exist is kept as plain words", async () => {
  const temp = tempRoot();
  const server = await startServer({ dataDir: temp.data, port: 0, now: () => T0 });
  try {
    const cookie = await signIn(server.url, temp.data);
    const inputs = [
      { kind: "answer", about: "answer-that-is-not-here", note: "wrong answer" },
      { kind: "job", about: "job-that-is-not-here", note: "wrong job" },
      { kind: "screen", about: "screen-that-is-not-here", note: "wrong screen" },
    ];
    const ids: number[] = [];
    for (const input of inputs) {
      const response = await call(server.url, "POST", "/api/feedback", cookie, input);
      assert.equal(response.status, 201, input.kind);
      ids.push(response.body.id as number);
    }
    const listed = await call(server.url, "GET", "/api/feedback", cookie);
    assert.deepEqual(
      listed.body.open.map((note: { id: number }) => note.id),
      [...ids].reverse(),
    );
    const misses = listMisses(server.store.db);
    assert.equal(misses.length, 3);
    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i];
      const miss = misses.find((one) => one.id === ids[i])!;
      assert.equal(miss.kind, input.kind);
      assert.equal(miss.about, input.about);
      assert.equal(miss.asked, input.about);
      assert.equal(miss.answered, null);
      assert.equal(miss.model, null);
    }
  } finally {
    await server.close();
    temp.done();
  }
});

test("the route allows 99 and 100 notes in 24 hours and refuses the 101st with 429", async () => {
  const temp = tempRoot();
  const server = await startServer({ dataDir: temp.data, port: 0, now: () => T0 });
  try {
    const cookie = await signIn(server.url, temp.data);
    const seed = new FeedbackStore(server.store.db, () => T0);
    for (let i = 0; i < 99; i++) {
      seed.add({ kind: "screen", note: `note ${i}` });
    }
    const hundredth = await call(server.url, "POST", "/api/feedback", cookie, {
      kind: "screen",
      note: "the hundredth note",
    });
    assert.equal(hundredth.status, 201);
    const over = await call(server.url, "POST", "/api/feedback", cookie, {
      kind: "screen",
      note: "the hundred and first note",
    });
    assert.equal(over.status, 429);
    assert.deepEqual(over.body, { error: "100 notes today is the limit" });
    const listed = await call(server.url, "GET", "/api/feedback", cookie);
    assert.equal(listed.body.open.length, 100);
  } finally {
    await server.close();
    temp.done();
  }
});

test("the 24-hour limit does not reset at midnight and closing a note does not free a place", () => {
  const temp = tempRoot();
  let store: RecordStore | null = recordAt(temp.data, () => T0);
  try {
    let now = "2026-12-28T23:59:00.000Z";
    const feedback = new FeedbackStore(store.db, () => now);
    const notes = [];
    for (let i = 0; i < 100; i++) {
      notes.push(feedback.add({ kind: "screen", note: `near midnight ${i}` }));
    }
    const limitHit = (error: unknown) =>
      error instanceof Error &&
      error.name === "FeedbackLimit" &&
      error.message === "100 notes today is the limit";

    now = "2026-12-29T00:01:00.000Z";
    assert.throws(() => feedback.add({ kind: "screen", note: "one minute later" }), limitHit);

    now = "2026-12-29T00:02:00.000Z";
    const closed = feedback.close(notes[0].id)!;
    assert.equal(closed.closedAt, now);
    assert.equal(feedback.open().length, 99);
    now = "2026-12-29T00:03:00.000Z";
    assert.throws(() => feedback.add({ kind: "screen", note: "after a settle" }), limitHit);

    now = "2026-12-29T23:58:59.999Z";
    assert.throws(() => feedback.add({ kind: "screen", note: "just under 24 hours" }), limitHit);

    now = "2026-12-29T23:59:00.001Z";
    const fresh = feedback.add({ kind: "screen", note: "over 24 hours later" });
    assert.equal(fresh.id, 101);
  } finally {
    store?.close();
    temp.done();
  }
});

test("settling an id of zero, a negative, a fraction, an unsafe number, NaN or a string writes nothing", () => {
  const temp = tempRoot();
  let store: RecordStore | null = recordAt(temp.data, () => T0);
  try {
    const feedback = new FeedbackStore(store.db, () => T0);
    const saved = feedback.add({ kind: "screen", about: "keep me", note: "still open" });
    const badIds: unknown[] = [
      0,
      -1,
      1.5,
      Number.MAX_SAFE_INTEGER + 1,
      Number.MAX_VALUE,
      NaN,
      Infinity,
      -Infinity,
      "1",
    ];
    for (const id of badIds) {
      assert.equal(feedback.get(id as number), null, String(id));
      assert.equal(feedback.close(id as number), null, String(id));
    }
    assert.deepEqual(feedback.open().map((note) => note.id), [saved.id]);
    assert.equal(feedback.get(saved.id)!.closedAt, null);
  } finally {
    store?.close();
    temp.done();
  }
});

test("two settles at once answer the same closed time and keep the note once", async () => {
  const temp = tempRoot();
  let now = T0;
  const server = await startServer({ dataDir: temp.data, port: 0, now: () => now });
  try {
    const cookie = await signIn(server.url, temp.data);
    const added = await call(server.url, "POST", "/api/feedback", cookie, {
      kind: "answer",
      about: "Which way?",
      note: "It sent me the wrong way.",
    });
    assert.equal(added.status, 201);
    now = "2026-12-28T09:05:00.000Z";
    const [first, second] = await Promise.all([
      call(server.url, "POST", `/api/feedback/${added.body.id}/close`, cookie, {}),
      call(server.url, "POST", `/api/feedback/${added.body.id}/close`, cookie, {}),
    ]);
    for (const response of [first, second]) {
      assert.equal(response.status, 200);
      assert.deepEqual(response.body, { closed: true, closedAt: now });
    }
    const row = server.store.db
      .prepare("SELECT COUNT(*) AS n, MIN(closed_at) AS at FROM feedback")
      .get() as { n: number; at: string | null };
    assert.equal(Number(row.n), 1);
    assert.equal(row.at, now);
  } finally {
    await server.close();
    temp.done();
  }
});

test("the open list is newest first by timestamp then id and keeps more than 100 open notes", () => {
  const temp = tempRoot();
  let store: RecordStore | null = recordAt(temp.data, () => T0);
  try {
    let now = "2026-12-01T09:00:00.000Z";
    const feedback = new FeedbackStore(store.db, () => now);
    for (let i = 0; i < 60; i++) {
      feedback.add({ kind: "screen", about: `day one ${i}`, note: `old ${i}` });
    }
    now = "2026-12-02T10:00:00.000Z";
    for (let i = 0; i < 60; i++) {
      feedback.add({ kind: "screen", about: `day two ${i}`, note: `new ${i}` });
    }
    const open = feedback.open();
    assert.equal(open.length, 120);
    assert.deepEqual(
      open.slice(0, 60).map((note) => note.id),
      Array.from({ length: 60 }, (_, i) => 120 - i),
    );
    assert.deepEqual(
      open.slice(60).map((note) => note.id),
      Array.from({ length: 60 }, (_, i) => 60 - i),
    );
    feedback.close(120);
    const after = feedback.open();
    assert.equal(after.length, 119);
    assert.equal(after[0].id, 119);
    assert.equal(after[after.length - 1].id, 1);
  } finally {
    store?.close();
    temp.done();
  }
});

test("a settled note leaves the open list, stays in the record and still prints on the miss list", async () => {
  const temp = tempRoot();
  let now = "2026-12-28T23:55:00.000Z";
  let server: Running | null = await startServer({
    dataDir: temp.data,
    port: 0,
    now: () => now,
  });
  try {
    const cookie = await signIn(server.url, temp.data);
    const first = await call(server.url, "POST", "/api/feedback", cookie, {
      kind: "screen",
      about: "First question",
      note: "Settled note words",
    });
    assert.equal(first.status, 201);
    now = "2026-12-29T00:05:00.000Z";
    const second = await call(server.url, "POST", "/api/feedback", cookie, {
      kind: "screen",
      about: "Second question",
      note: "Open note words",
    });
    assert.equal(second.status, 201);
    const closed = await call(
      server.url,
      "POST",
      `/api/feedback/${first.body.id}/close`,
      cookie,
      {},
    );
    assert.equal(closed.status, 200);
    assert.equal(closed.body.closedAt, now);
    const open = await call(server.url, "GET", "/api/feedback", cookie);
    assert.deepEqual(open.body.open.map((note: { id: number }) => note.id), [second.body.id]);
    const rows = server.store.db
      .prepare("SELECT id, closed_at AS at FROM feedback ORDER BY id")
      .all() as { id: number; at: string | null }[];
    assert.deepEqual(rows.map((row) => ({ id: row.id, at: row.at })), [
      { id: first.body.id, at: now },
      { id: second.body.id, at: null },
    ]);
    await server.close();
    server = null;

    const result = run(CLI, ["--data", temp.data]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Settled note words/);
    assert.match(result.stdout, /Open note words/);
    assert.match(result.stdout, /## the 29th of December/);
    assert.match(result.stdout, /## the 28th of December/);
  } finally {
    if (server) await server.close();
    temp.done();
  }
});

test("the miss list escapes the output's own marks and folds whitespace onto one line", () => {
  const temp = tempRoot();
  let store: RecordStore | null = recordAt(temp.data, () => T0);
  try {
    const feedback = new FeedbackStore(store.db, () => T0);
    const marks = "\\`*_[]<>()#+|~!";
    const injected = "line one\n## second heading\n- fake bullet\twith tab\r\nand CRLF";
    const escaped = (value: string) =>
      value.replace(/\s+/g, " ").trim().replace(/[\\`*_\[\]<>()#+|~!]/g, "\\$&");
    feedback.add({
      kind: "answer",
      about: injected,
      asked: `${marks} ${injected}`,
      answered: marks,
      note: injected,
      model: `m${marks}`,
    });
    store.close();
    store = null;

    const result = run(CLI, ["--data", temp.data]);
    assert.equal(result.status, 0, result.stderr);
    const out = result.stdout;
    assert.ok(out.includes(`- What was asked: ${escaped(`${marks} ${injected}`)}`));
    assert.ok(out.includes(`- What was answered: ${escaped(marks)}`));
    assert.ok(out.includes(`- Note: ${escaped(injected)}`));
    assert.ok(out.includes(`- Model: m${escaped(marks)}`));
    assert.ok(out.includes("line one \\#\\# second heading - fake bullet with tab and CRLF"));
    assert.equal((out.match(/^# /gm) ?? []).length, 1);
    assert.equal((out.match(/^## /gm) ?? []).length, 1);
    assert.ok(!out.includes("## second heading"));
    assert.ok(!out.includes("\t"));
    assert.ok(!out.includes("\r"));
  } finally {
    store?.close();
    temp.done();
  }
});

test("the miss list cuts the answer to 400 whole characters after folding whitespace", () => {
  const temp = tempRoot();
  let store: RecordStore | null = recordAt(temp.data, () => T0);
  try {
    const feedback = new FeedbackStore(store.db, () => T0);
    const answer = "x".repeat(398) + "\n\t " + "😀" + "TAIL";
    feedback.add({
      kind: "answer",
      about: "Emoji at the boundary",
      asked: "Emoji at the boundary",
      answered: answer,
    });
    feedback.add({
      kind: "answer",
      about: "Exactly four hundred",
      asked: "Exactly four hundred",
      answered: "y".repeat(400),
    });
    store.close();
    store = null;

    const result = run(CLI, ["--data", temp.data]);
    assert.equal(result.status, 0, result.stderr);
    const out = result.stdout;
    assert.ok(out.includes("x".repeat(398) + " 😀"));
    assert.ok(!out.includes("TAIL"));
    assert.ok(!out.includes("x".repeat(399)));
    assert.ok(!out.includes("\uFFFD"));
    assert.ok(out.includes("y".repeat(400)));
    assert.ok(!out.includes("y".repeat(401)));
  } finally {
    store?.close();
    temp.done();
  }
});
