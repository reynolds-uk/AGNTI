import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-jobs-start-api-"));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

function valid() {
  return {
    title: "Research suppliers",
    lane: "research",
    ask: "Find three suppliers for the packaging.",
    budgetPence: 150,
  };
}

type Started = {
  job: { id: string; title: string; status: string; budgetPence: number; verdict: string | null };
  approvalId: string | null;
};

test("jobs and approvals routes need a signed-in owner", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    assert.equal((await fetch(`${s.url}/api/jobs`, { method: "POST", headers: H, body: JSON.stringify(valid()) })).status, 401);
    assert.equal((await fetch(`${s.url}/api/approvals`)).status, 401);
    assert.equal(
      (await fetch(`${s.url}/api/approvals/appr-1`, { method: "POST", headers: H, body: JSON.stringify({ answer: "approve" }) })).status,
      401,
    );
  } finally {
    await s.close();
    t.done();
  }
});

test("starting checks the body, queues a job with no budget and holds one with a budget", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const cookie = await signIn(s.url, t.data);
    const start = (body: unknown, headers: Record<string, string> = { ...H, cookie }) =>
      fetch(`${s.url}/api/jobs`, { method: "POST", headers, body: JSON.stringify(body) });

    const bad = await start({ ...valid(), lane: "other" });
    assert.equal(bad.status, 400);
    assert.equal(((await bad.json()) as { error: string }).error, "lane must be research or build");

    const free = await start({ ...valid(), budgetPence: 0 });
    assert.equal(free.status, 201);
    const freeBody = (await free.json()) as Started;
    assert.equal(freeBody.approvalId, null);
    assert.equal(freeBody.job.status, "queued");
    assert.equal(freeBody.job.budgetPence, 0);

    const paid = await start(valid());
    assert.equal(paid.status, 201);
    const paidBody = (await paid.json()) as Started;
    assert.equal(paidBody.job.status, "needs-you");
    assert.equal(paidBody.job.budgetPence, 150);
    assert.ok(paidBody.approvalId);
    assert.equal(paidBody.approvalId, `${paidBody.job.id}-spend`);

    const listed = await fetch(`${s.url}/api/approvals`, { headers: { cookie } });
    assert.equal(listed.status, 200);
    const { approvals } = (await listed.json()) as {
      approvals: { id: string; jobId: string; jobTitle: string; amountPence: number; state: string }[];
    };
    assert.equal(approvals.length, 1);
    assert.equal(approvals[0].id, paidBody.approvalId);
    assert.equal(approvals[0].jobId, paidBody.job.id);
    assert.equal(approvals[0].jobTitle, "Research suppliers");
    assert.equal(approvals[0].amountPence, 150);
    assert.equal(approvals[0].state, "waiting");

    const noHeader = await start(valid(), { "Content-Type": "application/json", cookie });
    assert.equal(noHeader.status, 403, "a change without the app's header is refused");
    const answerNoHeader = await fetch(`${s.url}/api/approvals/${paidBody.approvalId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body: JSON.stringify({ answer: "approve" }),
    });
    assert.equal(answerNoHeader.status, 403, "an approval answer without the app's header is refused");
  } finally {
    await s.close();
    t.done();
  }
});

test("approving releases the job to the queue and a second answer is refused", async () => {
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
    const { job, approvalId } = (await started.json()) as Started;
    assert.ok(approvalId);

    const answered = await fetch(`${s.url}/api/approvals/${approvalId}`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ answer: "approve" }),
    });
    assert.equal(answered.status, 200);
    const body = (await answered.json()) as {
      approval: { state: string; answeredHow: string };
      job: { status: string };
    };
    assert.equal(body.approval.state, "approved");
    assert.equal(body.approval.answeredHow, "session");
    assert.equal(body.job.status, "queued");

    const one = await fetch(`${s.url}/api/jobs/${job.id}`, { headers: { cookie } });
    assert.equal(one.status, 200);
    assert.equal(((await one.json()) as { job: { status: string } }).job.status, "queued");

    const again = await fetch(`${s.url}/api/approvals/${approvalId}`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ answer: "decline" }),
    });
    assert.equal(again.status, 409);
    assert.equal(((await again.json()) as { error: string }).error, "this was already answered");

    const missing = await fetch(`${s.url}/api/approvals/no-such-approval`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ answer: "approve" }),
    });
    assert.equal(missing.status, 404);
  } finally {
    await s.close();
    t.done();
  }
});

test("declining stops the job with Not approved", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const cookie = await signIn(s.url, t.data);
    const started = await fetch(`${s.url}/api/jobs`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify(valid()),
    });
    const { job, approvalId } = (await started.json()) as Started;
    assert.ok(approvalId);

    const answered = await fetch(`${s.url}/api/approvals/${approvalId}`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ answer: "decline" }),
    });
    assert.equal(answered.status, 200);
    const body = (await answered.json()) as {
      approval: { state: string };
      job: { status: string; verdict: string | null };
    };
    assert.equal(body.approval.state, "declined");
    assert.equal(body.job.status, "stopped");
    assert.equal(body.job.verdict, "Not approved");

    const one = await fetch(`${s.url}/api/jobs/${job.id}`, { headers: { cookie } });
    const stored = (await one.json()) as { job: { status: string; verdict: string | null } };
    assert.equal(stored.job.status, "stopped");
    assert.equal(stored.job.verdict, "Not approved");
  } finally {
    await s.close();
    t.done();
  }
});

test("an expired approval stops the job with Not approved", async () => {
  const t = tmp();
  let nowIso = "2026-12-16T09:00:00.000Z";
  const s = await startServer({ dataDir: t.data, port: 0, now: () => nowIso });
  try {
    const cookie = await signIn(s.url, t.data);
    const started = await fetch(`${s.url}/api/jobs`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify(valid()),
    });
    const { job, approvalId } = (await started.json()) as Started;
    assert.ok(approvalId);

    nowIso = "2026-12-17T09:00:01.000Z";
    const answered = await fetch(`${s.url}/api/approvals/${approvalId}`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ answer: "approve" }),
    });
    assert.equal(answered.status, 200);
    const body = (await answered.json()) as {
      approval: { state: string };
      job: { status: string; verdict: string | null };
    };
    assert.equal(body.approval.state, "expired");
    assert.equal(body.job.status, "stopped");
    assert.equal(body.job.verdict, "Not approved");

    const one = await fetch(`${s.url}/api/jobs/${job.id}`, { headers: { cookie } });
    const stored = (await one.json()) as { job: { status: string; verdict: string | null } };
    assert.equal(stored.job.status, "stopped");
    assert.equal(stored.job.verdict, "Not approved");
  } finally {
    await s.close();
    t.done();
  }
});
