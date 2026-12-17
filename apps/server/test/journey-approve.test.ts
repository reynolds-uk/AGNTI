import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-journey-approve-"));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

function request(title: string) {
  return {
    title,
    lane: "research",
    ask: "Find three suppliers for the packaging.",
    budgetPence: 120,
  };
}

type Job = { id: string; title: string; status: string; verdict: string | null };
type Started = { job: Job; approvalId: string | null };
type Approval = { id: string; jobId: string; jobTitle: string; amountPence: number; reason: string; state: string };

test("a job started from the phone waits for a yes, then runs; a declined job stops; both survive a restart", async () => {
  const t = tmp();
  const first = await startServer({ dataDir: t.data, port: 0 });
  let firstOpen = true;
  let second: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    const cookie = await signIn(first.url, t.data);
    const start = (title: string) =>
      fetch(`${first.url}/api/jobs`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify(request(title)),
      });
    const list = async (url: string, filter: string): Promise<Job[]> => {
      const r = await fetch(`${url}/api/jobs?filter=${filter}`, { headers: { cookie } });
      assert.equal(r.status, 200);
      return ((await r.json()) as { jobs: Job[] }).jobs;
    };
    const answer = async (url: string, approvalId: string, decision: "approve" | "decline") => {
      const r = await fetch(`${url}/api/approvals/${approvalId}`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify({ answer: decision }),
      });
      assert.equal(r.status, 200);
      return (await r.json()) as { approval: { state: string }; job: Job };
    };

    const started = await start("Research suppliers");
    assert.equal(started.status, 201);
    const approvedJob = (await started.json()) as Started;
    assert.equal(approvedJob.job.budgetPence, 120);
    assert.equal(approvedJob.job.status, "needs-you");
    assert.ok(approvedJob.approvalId);

    assert.deepEqual((await list(first.url, "needs-you")).map((j) => j.id), [approvedJob.job.id]);

    const approvalsRes = await fetch(`${first.url}/api/approvals`, { headers: { cookie } });
    assert.equal(approvalsRes.status, 200);
    const { approvals } = (await approvalsRes.json()) as { approvals: Approval[] };
    assert.equal(approvals.length, 1);
    assert.equal(approvals[0].id, approvedJob.approvalId);
    assert.equal(approvals[0].jobId, approvedJob.job.id);
    assert.equal(approvals[0].jobTitle, "Research suppliers");
    assert.equal(approvals[0].amountPence, 120);
    assert.equal(approvals[0].state, "waiting");
    assert.ok(approvals[0].reason.includes("Spend up to £1.20"));

    const approved = await answer(first.url, approvedJob.approvalId, "approve");
    assert.equal(approved.approval.state, "approved");
    assert.equal(approved.job.status, "queued");
    assert.deepEqual(await list(first.url, "needs-you"), []);
    const running = await list(first.url, "running");
    assert.deepEqual(running.map((j) => j.id), [approvedJob.job.id]);
    assert.equal(running[0].status, "queued");

    const secondStart = await start("Check delivery dates");
    assert.equal(secondStart.status, 201);
    const declinedJob = (await secondStart.json()) as Started;
    assert.ok(declinedJob.approvalId);

    const declined = await answer(first.url, declinedJob.approvalId, "decline");
    assert.equal(declined.approval.state, "declined");
    assert.equal(declined.job.status, "stopped");
    assert.equal(declined.job.verdict, "Not approved");
    const finished = await list(first.url, "finished");
    assert.deepEqual(finished.map((j) => j.id), [declinedJob.job.id]);
    assert.equal(finished[0].status, "stopped");
    assert.equal(finished[0].verdict, "Not approved");

    await first.close();
    firstOpen = false;
    second = await startServer({ dataDir: t.data, port: 0 });

    assert.deepEqual(await list(second.url, "needs-you"), []);
    const runningAfter = await list(second.url, "running");
    assert.deepEqual(runningAfter.map((j) => j.id), [approvedJob.job.id]);
    assert.equal(runningAfter[0].status, "queued");
    const finishedAfter = await list(second.url, "finished");
    assert.deepEqual(finishedAfter.map((j) => j.id), [declinedJob.job.id]);
    assert.equal(finishedAfter[0].status, "stopped");
    assert.equal(finishedAfter[0].verdict, "Not approved");

    const approvalsAfter = await fetch(`${second.url}/api/approvals`, { headers: { cookie } });
    assert.equal(approvalsAfter.status, 200);
    assert.deepEqual(((await approvalsAfter.json()) as { approvals: Approval[] }).approvals, []);

    const each = await fetch(`${second.url}/api/jobs/${declinedJob.job.id}`, { headers: { cookie } });
    assert.equal(each.status, 200);
    const stored = ((await each.json()) as { job: Job }).job;
    assert.equal(stored.status, "stopped");
    assert.equal(stored.verdict, "Not approved");
  } finally {
    if (firstOpen) await first.close();
    if (second) await second.close();
    t.done();
  }
});
