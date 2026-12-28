import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-factory-"));
  return { root, data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

function goodStatus() {
  return {
    updatedAt: "2026-12-18T19:30:00Z",
    loop: "running",
    today: { passed: 12, failed: 3 },
    tasks: [
      { id: "T22-01", title: "Chat keeps its conversation", state: "waiting" },
      { id: "T22-07", title: "Reads a factory file", state: "running" },
    ],
  };
}

async function readFactory(url: string, data: string): Promise<{ status: number; text: string; body: Record<string, unknown> }> {
  const cookie = await signIn(url, data);
  const r = await fetch(`${url}/api/factory`, { headers: { ...H, cookie } });
  const text = await r.text();
  return { status: r.status, text, body: JSON.parse(text) as Record<string, unknown> };
}

test("with no factory file set, the route reports off", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const r = await readFactory(s.url, t.data);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { on: false });
  } finally {
    await s.close();
    t.done();
  }
});

test("the factory route needs a signed-in owner", async () => {
  const t = tmp();
  const file = join(t.root, "factory.json");
  writeFileSync(file, JSON.stringify(goodStatus()));
  const s = await startServer({ dataDir: t.data, port: 0, factoryFile: file });
  try {
    const r = await fetch(`${s.url}/api/factory`, { headers: H });
    assert.equal(r.status, 401);
  } finally {
    await s.close();
    t.done();
  }
});

test("a good file is read on each request and needless fields are dropped", async () => {
  const t = tmp();
  const file = join(t.root, "factory.json");
  const raw = {
    ...goodStatus(),
    extra: "drop me",
    today: { passed: 12, failed: 3, skipped: 1 },
    tasks: goodStatus().tasks.map((task) => ({ ...task, note: "drop me" })),
  };
  writeFileSync(file, JSON.stringify(raw));
  const s = await startServer({ dataDir: t.data, port: 0, factoryFile: file });
  try {
    const first = await readFactory(s.url, t.data);
    assert.equal(first.status, 200);
    assert.deepEqual(first.body, { on: true, status: goodStatus() });
    assert.equal(first.text.includes(file), false);
    assert.equal(first.text.includes(t.root), false);

    const next = { ...goodStatus(), loop: "paused" };
    writeFileSync(file, JSON.stringify(next));
    const second = await readFactory(s.url, t.data);
    assert.equal(second.status, 200);
    assert.deepEqual(second.body, { on: true, status: next });
  } finally {
    await s.close();
    t.done();
  }
});

test("a missing file answers with a problem and never the path", async () => {
  const t = tmp();
  const file = join(t.root, "missing-factory.json");
  const s = await startServer({ dataDir: t.data, port: 0, factoryFile: file });
  try {
    const r = await readFactory(s.url, t.data);
    assert.equal(r.status, 200);
    assert.equal(r.body.on, true);
    assert.equal(typeof r.body.problem, "string");
    assert.equal(r.text.includes(file), false);
    assert.equal(r.text.includes(t.root), false);
  } finally {
    await s.close();
    t.done();
  }
});

test("a file over 256 KB answers with a problem and never its content or path", async () => {
  const t = tmp();
  const file = join(t.root, "large-factory.json");
  const marker = "factory-content-marker";
  writeFileSync(file, marker + "x".repeat(256 * 1024));
  const s = await startServer({ dataDir: t.data, port: 0, factoryFile: file });
  try {
    const r = await readFactory(s.url, t.data);
    assert.equal(r.status, 200);
    assert.equal(r.body.on, true);
    assert.equal(typeof r.body.problem, "string");
    assert.equal(r.text.includes(marker), false);
    assert.equal(r.text.includes(file), false);
  } finally {
    await s.close();
    t.done();
  }
});

test("bad JSON answers with a problem and never its content or path", async () => {
  const t = tmp();
  const file = join(t.root, "bad-factory.json");
  const marker = "not-json-factory-marker";
  writeFileSync(file, `{"broken": ${marker}`);
  const s = await startServer({ dataDir: t.data, port: 0, factoryFile: file });
  try {
    const r = await readFactory(s.url, t.data);
    assert.equal(r.status, 200);
    assert.equal(r.body.on, true);
    assert.equal(typeof r.body.problem, "string");
    assert.equal(r.text.includes(marker), false);
    assert.equal(r.text.includes(file), false);
  } finally {
    await s.close();
    t.done();
  }
});

test("a wrong shape, too many tasks or a long title answers with a problem", async () => {
  const t = tmp();
  const file = join(t.root, "wrong-factory.json");
  const cases: unknown[] = [
    { ...goodStatus(), loop: "mystery" },
    { ...goodStatus(), today: { passed: "12", failed: 3 } },
    { ...goodStatus(), tasks: [{ id: "T22-01", title: "x", state: "asleep" }] },
    { ...goodStatus(), tasks: Array.from({ length: 201 }, (_, i) => ({ id: `T${i}`, title: "Task", state: "waiting" })) },
    { ...goodStatus(), tasks: [{ id: "T22-01", title: "x".repeat(121), state: "waiting" }] },
  ];
  const s = await startServer({ dataDir: t.data, port: 0, factoryFile: file });
  try {
    const cookie = await signIn(s.url, t.data);
    for (const value of cases) {
      writeFileSync(file, JSON.stringify(value));
      const r = await fetch(`${s.url}/api/factory`, { headers: { ...H, cookie } });
      const text = await r.text();
      const body = JSON.parse(text) as { on?: boolean; problem?: unknown };
      assert.equal(r.status, 200);
      assert.equal(body.on, true);
      assert.equal(typeof body.problem, "string");
      assert.equal(text.includes(file), false);
      assert.equal(text.includes(t.root), false);
    }
  } finally {
    await s.close();
    t.done();
  }
});
