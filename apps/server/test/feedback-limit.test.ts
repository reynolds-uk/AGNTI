import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { RecordStore } from "../src/index.ts";
import { FeedbackStore } from "../src/record/feedback.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function clock() {
  let t = Date.parse("2026-12-15T09:00:00Z");
  return {
    now: () => new Date(t).toISOString(),
    advance: (ms: number) => { t += ms; },
  };
}

function tempRecord() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-feedback-limit-"));
  const c = clock();
  const store = new RecordStore({ path: join(dir, "record.sqlite"), now: c.now });
  return {
    store,
    clock: c,
    feedback: new FeedbackStore(store.db, c.now),
    done: () => {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

test("keeps 100 notes a day and refuses the 101st", () => {
  const t = tempRecord();
  try {
    for (let i = 0; i < 100; i++) {
      t.feedback.add({ kind: "answer", about: "chat-1", note: `note ${i}` });
    }
    assert.equal(t.feedback.open().length, 100);
    assert.throws(
      () => t.feedback.add({ kind: "answer", about: "chat-1", note: "one too many" }),
      (e: unknown) => e instanceof Error && e.name === "FeedbackLimit" && e.message === "100 notes today is the limit",
    );
    assert.equal(t.feedback.open().length, 100);
  } finally {
    t.done();
  }
});

test("notes older than 24 hours do not count toward the limit", () => {
  const t = tempRecord();
  try {
    for (let i = 0; i < 100; i++) {
      t.feedback.add({ kind: "screen", note: `old ${i}` });
    }
    t.clock.advance(24 * 3600_000 + 60_000);
    const fresh = t.feedback.add({ kind: "screen", note: "new" });
    assert.ok(fresh.id > 100);
    assert.equal(t.feedback.open().length, 101);
  } finally {
    t.done();
  }
});

test("health says the record is ok", async () => {
  const root = mkdtempSync(join(tmpdir(), "agnti-feedback-limit-api-"));
  const s = await startServer({ dataDir: join(root, "data"), port: 0 });
  try {
    const health = await fetch(`${s.url}/api/health`);
    assert.equal(health.status, 200);
    const body = (await health.json()) as { ok: boolean; schema: number; record: string };
    assert.equal(body.ok, true);
    assert.equal(typeof body.schema, "number");
    assert.equal(body.record, "ok");
  } finally {
    await s.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("the 101st note in a day gets 429", async () => {
  const root = mkdtempSync(join(tmpdir(), "agnti-feedback-limit-api-"));
  const data = join(root, "data");
  const s = await startServer({ dataDir: data, port: 0, now: () => "2026-12-15T09:00:00Z" });
  try {
    const cookie = await signIn(s.url, data);
    for (let i = 0; i < 100; i++) {
      const r = await fetch(`${s.url}/api/feedback`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify({ kind: "answer", about: "chat-1", note: `note ${i}` }),
      });
      assert.equal(r.status, 201);
    }
    const over = await fetch(`${s.url}/api/feedback`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ kind: "answer", about: "chat-1", note: "one too many" }),
    });
    assert.equal(over.status, 429);
    assert.deepEqual(await over.json(), { error: "100 notes today is the limit" });
  } finally {
    await s.close();
    rmSync(root, { recursive: true, force: true });
  }
});
