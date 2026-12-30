import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-jobs-stop-api-"));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

function valid(budgetPence = 0) {
  return {
    title: "Research suppliers",
    lane: "research",
    ask: "Find three suppliers for the packaging.",
    budgetPence,
  };
}

type Started = {
  job: { id: string; status: string };
  approvalId: string | null;
};

test("stopping a job needs a signed-in owner and the app header", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    assert.equal((await fetch(`${s.url}/api/jobs/job-1/stop`, { method: "POST", headers: H })).status, 401);

    const cookie = await signIn(s.url, t.data);
    const started = await fetch(`${s.url}/api/jobs`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify(valid()),
    });
    assert.equal(started.status, 201);
    const { job } = (await started.json()) as Started;

    const noHeader = await fetch(`${s.url}/api/jobs/${job.id}/stop`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
    });
    assert.equal(noHeader.status, 403, "a stop without the app's header is refused");
  } finally {
    await s.close();
    t.done();
  }
});

test("stopping a queued job moves it to stopping and answers 202", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const cookie = await signIn(s.url, t.data);
    const started = await fetch(`${s.url}/api/jobs`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify(valid()),
    });
    assert.equal(started.status, 201);
    const { job } = (await started.json()) as Started;
    assert.equal(job.status, "queued");

    const stopped = await fetch(`${s.url}/api/jobs/${job.id}/stop`, { method: "POST", headers: { ...H, cookie } });
    assert.equal(stopped.status, 202);
    const body = (await stopped.json()) as { job: { status: string } };
    assert.equal(body.job.status, "stopping");

    const one = await fetch(`${s.url}/api/jobs/${job.id}`, { headers: { cookie } });
    assert.equal(((await one.json()) as { job: { status: string } }).job.status, "stopping");
  } finally {
    await s.close();
    t.done();
  }
});

test("stopping a waiting job moves it to stopping, and its approval is not asked for any more", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const cookie = await signIn(s.url, t.data);
    const started = await fetch(`${s.url}/api/jobs`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify(valid(150)),
    });
    assert.equal(started.status, 201);
    const { job, approvalId } = (await started.json()) as Started;
    assert.equal(job.status, "needs-you");
    assert.ok(approvalId);

    const stopped = await fetch(`${s.url}/api/jobs/${job.id}/stop`, { method: "POST", headers: { ...H, cookie } });
    assert.equal(stopped.status, 202);
    assert.equal(((await stopped.json()) as { job: { status: string } }).job.status, "stopping");

    const listed = await fetch(`${s.url}/api/approvals`, { headers: { cookie } });
    assert.deepEqual(await listed.json(), { approvals: [] });
    const today = await fetch(`${s.url}/api/today`, { headers: { cookie } });
    assert.deepEqual(((await today.json()) as { approvals: unknown[] }).approvals, []);
    for (const answer of ["approve", "decline"]) {
      const late = await fetch(`${s.url}/api/approvals/${approvalId}`, { method: "POST", headers: { ...H, cookie }, body: JSON.stringify({ answer }) });
      assert.deepEqual([late.status, await late.json()], [409, { error: "This job was stopped, so there is nothing left to answer." }]);
    }
  } finally {
    await s.close();
    t.done();
  }
});

test("stopping a finished job answers 409 and an unknown job answers 404", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const cookie = await signIn(s.url, t.data);
    const started = await fetch(`${s.url}/api/jobs`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify(valid(150)),
    });
    const { job, approvalId } = (await started.json()) as Started;
    assert.ok(approvalId);

    const declined = await fetch(`${s.url}/api/approvals/${approvalId}`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ answer: "decline" }),
    });
    assert.equal(declined.status, 200);

    const stopped = await fetch(`${s.url}/api/jobs/${job.id}/stop`, { method: "POST", headers: { ...H, cookie } });
    assert.equal(stopped.status, 409);
    assert.equal(((await stopped.json()) as { error: string }).error, "already finished");

    const missing = await fetch(`${s.url}/api/jobs/no-such-job/stop`, { method: "POST", headers: { ...H, cookie } });
    assert.equal(missing.status, 404);
  } finally {
    await s.close();
    t.done();
  }
});
