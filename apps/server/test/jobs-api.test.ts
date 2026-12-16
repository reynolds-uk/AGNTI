import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-jobs-api-"));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

function clock() {
  let t = Date.parse("2026-12-16T09:00:00Z");
  return () => new Date((t += 60_000)).toISOString();
}

test("jobs routes need a signed-in owner", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    assert.equal((await fetch(`${s.url}/api/jobs?filter=running`)).status, 401);
    assert.equal((await fetch(`${s.url}/api/jobs/j1`)).status, 401);
  } finally {
    await s.close();
    t.done();
  }
});

test("the three job filters return the matching jobs, and one job is found by id", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  const tick = clock();
  const jobs = new JobStore(s.store.db, tick);
  try {
    jobs.create({ id: "q", title: "Queued", lane: "build", budgetPence: 100 });
    jobs.create({ id: "r", title: "Running", lane: "build", budgetPence: 100 });
    jobs.start("r");
    jobs.create({ id: "n", title: "Needs you", lane: "research", budgetPence: 100 });
    s.store.db.prepare("UPDATE jobs SET status = 'needs-you' WHERE id = 'n'").run();
    jobs.create({ id: "p", title: "Passed", lane: "research", budgetPence: 100 });
    jobs.finish("p", "passed", "ok");
    jobs.create({ id: "f", title: "Failed", lane: "research", budgetPence: 100 });
    jobs.finish("f", "failed", "no");

    const cookie = await signIn(s.url, t.data);
    const list = async (filter: string) =>
      (await (await fetch(`${s.url}/api/jobs?filter=${filter}`, { headers: { cookie } })).json()) as { jobs: { id: string }[] };

    assert.deepEqual((await list("running")).jobs.map((j) => j.id), ["r", "q"]);
    assert.deepEqual((await list("needs-you")).jobs.map((j) => j.id), ["n"]);
    assert.deepEqual((await list("finished")).jobs.map((j) => j.id), ["f", "p"]);

    const one = await fetch(`${s.url}/api/jobs/r`, { headers: { cookie } });
    assert.equal(one.status, 200);
    const body = (await one.json()) as { job: { id: string } };
    assert.equal(body.job.id, "r");

    const missing = await fetch(`${s.url}/api/jobs/no-such-job`, { headers: { cookie } });
    assert.equal(missing.status, 404);
  } finally {
    await s.close();
    t.done();
  }
});
