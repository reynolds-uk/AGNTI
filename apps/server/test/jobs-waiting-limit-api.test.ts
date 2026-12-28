// T75-05: the 21st waiting job is refused in plain words over the server's own route.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { MAX_WAITING } from "../src/jobs/start.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const REASON = "20 jobs are already waiting. Let some finish or stop them first.";

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-waiting-api-${label}-`));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

function job(n: number) {
  return { title: `Research suppliers ${n}`, lane: "research", ask: "Find three suppliers for the packaging.", budgetPence: 0 };
}

async function start(url: string, cookie: string, n: number): Promise<Response> {
  return fetch(`${url}/api/jobs`, { method: "POST", headers: { ...H, Cookie: cookie }, body: JSON.stringify(job(n)) });
}

async function count(url: string, cookie: string, filter: string): Promise<number> {
  const r = await fetch(`${url}/api/jobs?filter=${filter}`, { headers: { ...H, Cookie: cookie } });
  assert.equal(r.status, 200);
  return ((await r.json()) as { jobs: unknown[] }).jobs.length;
}

test("the 21st waiting job is refused with 400 and the reason, and nothing is saved", async () => {
  const dir = tmp("refused");
  const s = await startServer({ dataDir: dir.data, port: 0 });
  try {
    const cookie = await signIn(s.url, dir.data);
    assert.equal(MAX_WAITING, 20);
    for (let i = 1; i <= MAX_WAITING; i += 1) {
      const r = await start(s.url, cookie, i);
      assert.equal(r.status, 201, `job ${i} starts`);
    }
    assert.equal(await count(s.url, cookie, "running"), 20);

    const refused = await start(s.url, cookie, 21);
    assert.equal(refused.status, 400);
    assert.deepEqual(await refused.json(), { error: REASON });
    assert.equal(await count(s.url, cookie, "running"), 20);
    assert.equal(await count(s.url, cookie, "needs-you"), 0);
    assert.equal(await count(s.url, cookie, "finished"), 0);
  } finally {
    await s.close();
    dir.done();
  }
});

test("once one of the twenty is stopped, the next job starts", async () => {
  const dir = tmp("room-again");
  const s = await startServer({ dataDir: dir.data, port: 0 });
  try {
    const cookie = await signIn(s.url, dir.data);
    let firstId = "";
    for (let i = 1; i <= MAX_WAITING; i += 1) {
      const r = await start(s.url, cookie, i);
      assert.equal(r.status, 201);
      if (i === 1) firstId = ((await r.json()) as { job: { id: string } }).job.id;
    }
    assert.equal((await start(s.url, cookie, 21)).status, 400);

    const stopped = await fetch(`${s.url}/api/jobs/${encodeURIComponent(firstId)}/stop`, {
      method: "POST", headers: { ...H, Cookie: cookie },
    });
    assert.ok(stopped.status === 200 || stopped.status === 202, `stop answered ${stopped.status}`);

    const next = await start(s.url, cookie, 22);
    assert.equal(next.status, 201);
  } finally {
    await s.close();
    dir.done();
  }
});

test("a job that is not well formed is still refused by its own check, with its own words", async () => {
  const dir = tmp("bad-input");
  const s = await startServer({ dataDir: dir.data, port: 0 });
  try {
    const cookie = await signIn(s.url, dir.data);
    const r = await fetch(`${s.url}/api/jobs`, {
      method: "POST", headers: { ...H, Cookie: cookie }, body: JSON.stringify({ title: "", lane: "research", ask: "x", budgetPence: 0 }),
    });
    assert.equal(r.status, 400);
    const body = (await r.json()) as { error: string };
    assert.notEqual(body.error, REASON);
    assert.notEqual(body.error, "something went wrong");
  } finally {
    await s.close();
    dir.done();
  }
});
