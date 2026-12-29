// T94-13: second reader on approvals and spending over HTTP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const START = "2026-12-16T09:00:00.000Z";

type Job = {
  id: string;
  title: string;
  status: string;
  verdict: string | null;
  budgetPence: number;
  spentPence: number;
  startedAt: string | null;
};

type Approval = {
  id: string;
  jobId: string;
  amountPence: number;
  reason: string;
  state: string;
  createdAt: string;
  expiresAt: string;
  answeredAt: string | null;
  answeredHow: string | null;
};

type Started = { job: Job; approvalId: string | null };

type Spend = {
  monthPence: number;
  jobs: number;
  from: string;
  top: { id: string; title: string; spentPence: number }[];
  ceilingPence: number;
};

type Clock = { now: () => string; set: (value: string) => void };

function makeClock(start: string): Clock {
  let at = start;
  return {
    now: () => at,
    set: (value: string) => {
      at = value;
    },
  };
}

function signInCode(data: string): string {
  return readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
}

async function signIn(url: string, data: string): Promise<string> {
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: signInCode(data) }),
  });
  assert.equal(response.status, 200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}

async function withServer(
  start: string,
  fn: (server: Running, cookie: string, clock: Clock) => Promise<void>,
): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "agnti-approvals-http-"));
  const data = join(root, "data");
  const clock = makeClock(start);
  let server: Running | null = null;
  try {
    server = await startServer({ dataDir: data, port: 0, now: clock.now });
    const cookie = await signIn(server.url, data);
    await fn(server, cookie, clock);
  } finally {
    if (server) await server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

function startBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: "Research suppliers",
    lane: "research",
    ask: "Find three suppliers for the packaging.",
    budgetPence: 120,
    ...overrides,
  };
}

async function signedPost(
  server: Running,
  cookie: string,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return fetch(`${server.url}${path}`, {
    method: "POST",
    headers: { ...H, cookie, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function startPaidJob(
  server: Running,
  cookie: string,
  budgetPence: number,
  title = "Research suppliers",
): Promise<Started> {
  const response = await signedPost(server, cookie, "/api/jobs", startBody({ title, budgetPence }));
  assert.equal(response.status, 201, "the job starts");
  return (await response.json()) as Started;
}

function answer(
  server: Running,
  cookie: string,
  approvalId: string,
  decision: "approve" | "decline",
): Promise<Response> {
  return signedPost(
    server,
    cookie,
    `/api/approvals/${encodeURIComponent(approvalId)}`,
    { answer: decision },
  );
}

async function jobOf(server: Running, cookie: string, id: string): Promise<Job> {
  const response = await fetch(`${server.url}/api/jobs/${encodeURIComponent(id)}`, {
    headers: { cookie },
  });
  assert.equal(response.status, 200);
  return ((await response.json()) as { job: Job }).job;
}

async function approvalsOf(server: Running, cookie: string): Promise<Approval[]> {
  const response = await fetch(`${server.url}/api/approvals`, { headers: { cookie } });
  assert.equal(response.status, 200);
  return ((await response.json()) as { approvals: Approval[] }).approvals;
}

async function spendOf(server: Running, cookie: string): Promise<Spend> {
  const response = await fetch(`${server.url}/api/spend`, { headers: { cookie } });
  assert.equal(response.status, 200);
  return (await response.json()) as Spend;
}

function countRows(server: Running, table: "jobs" | "approvals"): number {
  const row = server.store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
  return Number(row.n);
}

const DB_TEXT = /sqlite|constraint failed|no such table|no such column|foreign key|syntax error/i;

function assertPlainError(value: unknown): asserts value is string {
  assert.equal(typeof value, "string");
  const text = value as string;
  assert.ok(text.length > 0 && text.length <= 200, `short plain reason, got: ${text}`);
  assert.ok(!/[\r\n]/.test(text), `one line reason, got: ${text}`);
  assert.equal(DB_TEXT.test(text), false, `no database text, got: ${text}`);
}

async function errorOf(response: Response): Promise<string> {
  const body = (await response.json()) as { error?: unknown };
  assertPlainError(body.error);
  return body.error;
}

function b64(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

test("approvals, spend and jobs refuse a caller who is not signed in and save nothing", async () => {
  await withServer(START, async (server) => {
    const before = {
      jobs: countRows(server, "jobs"),
      approvals: countRows(server, "approvals"),
    };
    const responses = [
      await fetch(`${server.url}/api/approvals`),
      await fetch(`${server.url}/api/spend`),
      await fetch(`${server.url}/api/jobs?filter=running`),
      await fetch(`${server.url}/api/approvals/missing`, {
        method: "POST",
        headers: H,
        body: JSON.stringify({ answer: "approve" }),
      }),
      await fetch(`${server.url}/api/jobs`, {
        method: "POST",
        headers: H,
        body: JSON.stringify(startBody({ budgetPence: 0 })),
      }),
    ];
    for (const response of responses) {
      assert.equal(response.status, 401);
      assert.equal(await errorOf(response), "sign in first");
    }
    assert.equal(countRows(server, "jobs"), before.jobs);
    assert.equal(countRows(server, "approvals"), before.approvals);
  });
});

test("answering an approval that does not exist is 404 in plain words, including a bad escape and a hidden character", async () => {
  await withServer(START, async (server, cookie) => {
    const ids = ["no-such-approval", "%E0", encodeURIComponent(`appr${String.fromCharCode(0)}x`)];
    for (const id of ids) {
      const response = await signedPost(
        server,
        cookie,
        `/api/approvals/${id}`,
        { answer: "approve" },
      );
      assert.equal(response.status, 404, id);
      assert.equal(await errorOf(response), "no such approval");
    }
    assert.equal(countRows(server, "jobs"), 0);
    assert.equal(countRows(server, "approvals"), 0);
  });
});

test("an approval answered once refuses every later answer and keeps its first state", async () => {
  await withServer(START, async (server, cookie) => {
    const approvedStart = await startPaidJob(server, cookie, 120);
    assert.ok(approvedStart.approvalId);
    const approvedId = approvedStart.approvalId;

    const first = await answer(server, cookie, approvedId, "approve");
    assert.equal(first.status, 200);
    const firstBody = (await first.json()) as { approval: Approval; job: Job };
    assert.equal(firstBody.approval.state, "approved");
    assert.equal(firstBody.job.status, "queued");

    for (const decision of ["decline", "approve"] as const) {
      const again = await answer(server, cookie, approvedId, decision);
      assert.equal(again.status, 409);
      assert.equal(await errorOf(again), "this was already answered");
    }
    const approvedJob = await jobOf(server, cookie, approvedStart.job.id);
    assert.equal(approvedJob.status, "queued");
    assert.equal(approvedJob.spentPence, 0);
    assert.deepEqual(await approvalsOf(server, cookie), []);

    const declinedStart = await startPaidJob(server, cookie, 80, "Check delivery dates");
    assert.ok(declinedStart.approvalId);
    const declinedId = declinedStart.approvalId;
    const declined = await answer(server, cookie, declinedId, "decline");
    assert.equal(declined.status, 200);
    const declinedBody = (await declined.json()) as { approval: Approval; job: Job };
    assert.equal(declinedBody.approval.state, "declined");
    assert.equal(declinedBody.job.status, "stopped");
    assert.equal(declinedBody.job.verdict, "Not approved");

    const late = await answer(server, cookie, declinedId, "approve");
    assert.equal(late.status, 409);
    assert.equal(await errorOf(late), "this was already answered");
    const declinedJob = await jobOf(server, cookie, declinedStart.job.id);
    assert.equal(declinedJob.status, "stopped");
    assert.equal(declinedJob.verdict, "Not approved");
    assert.equal(declinedJob.spentPence, 0);

    const spend = await spendOf(server, cookie);
    assert.equal(spend.monthPence, 0);
    assert.equal(spend.jobs, 0);
    assert.deepEqual(spend.top, []);
  });
});

test("two simultaneous approve requests let exactly one answer win", async () => {
  await withServer(START, async (server, cookie) => {
    const started = await startPaidJob(server, cookie, 120);
    assert.ok(started.approvalId);
    const send = () => answer(server, cookie, started.approvalId!, "approve");
    const responses = await Promise.all([send(), send()]);
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
    const bodies = await Promise.all(responses.map((response) => response.json())) as (
      | { approval: Approval; job: Job }
      | { error: string }
    )[];
    const winner = bodies.find((body) => "approval" in body);
    const loser = bodies.find((body) => "error" in body);
    assert.ok(winner && "approval" in winner);
    assert.equal(winner.approval.state, "approved");
    assert.ok(loser && "error" in loser);
    assertPlainError(loser.error);
    assert.equal(loser.error, "this was already answered");

    const job = await jobOf(server, cookie, started.job.id);
    assert.equal(job.status, "queued");
    assert.equal(job.spentPence, 0);
    assert.deepEqual(await approvalsOf(server, cookie), []);
    assert.equal((await spendOf(server, cookie)).monthPence, 0);
  });
});

test("approve and decline sent at the same time leave the job matching the one accepted answer", async () => {
  await withServer(START, async (server, cookie) => {
    const started = await startPaidJob(server, cookie, 140);
    assert.ok(started.approvalId);
    const responses = await Promise.all([
      answer(server, cookie, started.approvalId!, "approve"),
      answer(server, cookie, started.approvalId!, "decline"),
    ]);
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
    const bodies = await Promise.all(responses.map((response) => response.json())) as (
      | { approval: Approval; job: Job }
      | { error: string }
    )[];
    const winner = bodies.find((body) => "approval" in body);
    const loser = bodies.find((body) => "error" in body);
    assert.ok(winner && "approval" in winner);
    assert.ok(loser && "error" in loser);
    assert.equal(loser.error, "this was already answered");

    const job = await jobOf(server, cookie, started.job.id);
    if (winner.approval.state === "approved") {
      assert.equal(job.status, "queued");
    } else {
      assert.equal(winner.approval.state, "declined");
      assert.equal(job.status, "stopped");
      assert.equal(job.verdict, "Not approved");
    }
    assert.equal(job.spentPence, 0);
    assert.deepEqual(await approvalsOf(server, cookie), []);
    const spend = await spendOf(server, cookie);
    assert.equal(spend.monthPence, 0);
    assert.equal(spend.jobs, 0);
  });
});

test("an approval answer with a wrong body, extra keys or malformed JSON is refused plainly and changes nothing", async () => {
  await withServer(START, async (server, cookie) => {
    const started = await startPaidJob(server, cookie, 150);
    assert.ok(started.approvalId);
    const url = `${server.url}/api/approvals/${encodeURIComponent(started.approvalId)}`;
    const beforeApprovals = server.store.db.prepare("SELECT * FROM approvals").all();
    const beforeJobs = server.store.db.prepare("SELECT * FROM jobs").all();

    const cases: { body: string; type?: string; expected: string }[] = [
      { body: JSON.stringify({}), expected: 'answer must be "approve" or "decline"' },
      { body: JSON.stringify({ answer: 7 }), expected: 'answer must be "approve" or "decline"' },
      { body: JSON.stringify({ answer: ["approve"] }), expected: 'answer must be "approve" or "decline"' },
      { body: JSON.stringify({ answer: "maybe" }), expected: 'answer must be "approve" or "decline"' },
      { body: JSON.stringify({ answer: "approve", extra: true }), expected: "unexpected field" },
      { body: '{"answer":"approve","__proto__":{"x":1}}', expected: "unexpected field" },
      { body: JSON.stringify(["approve"]), expected: "send a JSON object" },
      { body: "null", expected: "send a JSON object" },
      { body: "42", expected: "send a JSON object" },
      { body: '"approve"', expected: "send a JSON object" },
      { body: "{not json", expected: "send JSON" },
      { body: JSON.stringify({ answer: "approve" }), type: "text/plain", expected: "send JSON" },
    ];

    for (const entry of cases) {
      const response = await fetch(url, {
        method: "POST",
        headers: entry.type ? { ...H, cookie, "Content-Type": entry.type } : { ...H, cookie },
        body: entry.body,
      });
      assert.equal(response.status, 400, entry.body);
      const text = await response.text();
      const parsed = JSON.parse(text) as { error?: unknown };
      assertPlainError(parsed.error);
      assert.equal(parsed.error, entry.expected, entry.body);
      assert.equal(text.includes("sqlite"), false, entry.body);
    }

    assert.deepEqual(server.store.db.prepare("SELECT * FROM approvals").all(), beforeApprovals);
    assert.deepEqual(server.store.db.prepare("SELECT * FROM jobs").all(), beforeJobs);
    const job = await jobOf(server, cookie, started.job.id);
    assert.equal(job.status, "needs-you");
    assert.equal(job.spentPence, 0);
    assert.equal((await approvalsOf(server, cookie)).length, 1);
    assert.equal((await spendOf(server, cookie)).monthPence, 0);
  });
});

test("an approval answer without the app header or from another origin is refused and leaves the approval waiting", async () => {
  await withServer(START, async (server, cookie) => {
    const started = await startPaidJob(server, cookie, 200);
    assert.ok(started.approvalId);
    const before = {
      jobs: countRows(server, "jobs"),
      approvals: countRows(server, "approvals"),
    };

    const noHeader = await fetch(
      `${server.url}/api/approvals/${encodeURIComponent(started.approvalId)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ answer: "approve" }),
      },
    );
    assert.equal(noHeader.status, 403);
    assert.equal(await errorOf(noHeader), "not from this app");

    const foreign = await signedPost(
      server,
      cookie,
      `/api/approvals/${encodeURIComponent(started.approvalId)}`,
      { answer: "approve" },
      { Origin: "https://elsewhere.example" },
    );
    assert.equal(foreign.status, 403);
    assert.equal(await errorOf(foreign), "not from this app");

    const foreignJob = await signedPost(
      server,
      cookie,
      "/api/jobs",
      startBody({ budgetPence: 0 }),
      { Origin: "https://elsewhere.example" },
    );
    assert.equal(foreignJob.status, 403);
    assert.equal(await errorOf(foreignJob), "not from this app");

    assert.equal(countRows(server, "jobs"), before.jobs);
    assert.equal(countRows(server, "approvals"), before.approvals);
    const job = await jobOf(server, cookie, started.job.id);
    assert.equal(job.status, "needs-you");
    assert.equal(job.spentPence, 0);
    const waiting = await approvalsOf(server, cookie);
    assert.equal(waiting.length, 1);
    assert.equal(waiting[0].state, "waiting");
    assert.equal((await spendOf(server, cookie)).monthPence, 0);
  });
});

test("a decline sent at the expiry time marks the approval expired and spends nothing", async () => {
  await withServer(START, async (server, cookie, clock) => {
    const started = await startPaidJob(server, cookie, 300);
    assert.ok(started.approvalId);
    clock.set("2026-12-17T09:00:00.000Z");
    const response = await answer(server, cookie, started.approvalId, "decline");
    assert.equal(response.status, 200);
    const body = (await response.json()) as { approval: Approval; job: Job };
    assert.equal(body.approval.state, "expired");
    assert.equal(body.approval.answeredAt, "2026-12-17T09:00:00.000Z");
    assert.equal(body.job.status, "stopped");
    assert.equal(body.job.verdict, "Not approved");
    assert.equal(body.job.spentPence, 0);
    assert.deepEqual(await approvalsOf(server, cookie), []);
    const spend = await spendOf(server, cookie);
    assert.equal(spend.monthPence, 0);
    assert.equal(spend.jobs, 0);
  });
});

test("GET /api/approvals leaves out an approval at the exact moment it expires and answering it later spends nothing", async () => {
  await withServer(START, async (server, cookie, clock) => {
    const started = await startPaidJob(server, cookie, 175);
    assert.ok(started.approvalId);
    assert.equal((await approvalsOf(server, cookie)).length, 1);

    clock.set("2026-12-17T09:00:00.000Z");
    assert.deepEqual(await approvalsOf(server, cookie), []);
    const jobBeforeAnswer = await jobOf(server, cookie, started.job.id);
    assert.equal(jobBeforeAnswer.status, "needs-you");
    assert.equal(jobBeforeAnswer.spentPence, 0);

    const response = await answer(server, cookie, started.approvalId, "approve");
    assert.equal(response.status, 200);
    const body = (await response.json()) as { approval: Approval; job: Job };
    assert.equal(body.approval.state, "expired");
    assert.equal(body.job.status, "stopped");
    assert.equal(body.job.verdict, "Not approved");
    assert.equal(body.job.spentPence, 0);
    assert.equal((await spendOf(server, cookie)).monthPence, 0);
  });
});

test("a budget of zero queues with no approval, and every bad budget is refused plainly without saving a job or approval", async () => {
  await withServer(START, async (server, cookie) => {
    const zero = await signedPost(server, cookie, "/api/jobs", startBody({ budgetPence: 0 }));
    assert.equal(zero.status, 201);
    const zeroBody = (await zero.json()) as Started;
    assert.equal(zeroBody.approvalId, null);
    assert.equal(zeroBody.job.status, "queued");
    assert.equal(zeroBody.job.budgetPence, 0);
    assert.equal(countRows(server, "jobs"), 1);
    assert.equal(countRows(server, "approvals"), 0);

    const bad: { value: unknown; error: string }[] = [
      { value: -1, error: "budget must be between 0 and 5000 pence" },
      { value: -500, error: "budget must be between 0 and 5000 pence" },
      { value: 0.5, error: "budget must be a whole number of pence" },
      { value: 1.5, error: "budget must be a whole number of pence" },
      { value: 0.01, error: "budget must be a whole number of pence" },
      { value: "100", error: "budget must be a whole number of pence" },
      { value: "five", error: "budget must be a whole number of pence" },
      { value: null, error: "budget must be a whole number of pence" },
      { value: true, error: "budget must be a whole number of pence" },
      { value: [], error: "budget must be a whole number of pence" },
      { value: {}, error: "budget must be a whole number of pence" },
      { value: 5001, error: "budget must be between 0 and 5000 pence" },
      { value: 1e21, error: "budget must be between 0 and 5000 pence" },
      { value: Number.MAX_SAFE_INTEGER + 1, error: "budget must be between 0 and 5000 pence" },
    ];

    for (const entry of bad) {
      const response = await signedPost(
        server,
        cookie,
        "/api/jobs",
        startBody({ budgetPence: entry.value }),
      );
      assert.equal(response.status, 400, String(entry.value));
      assert.equal(await errorOf(response), entry.error, String(entry.value));
    }

    assert.equal(countRows(server, "jobs"), 1);
    assert.equal(countRows(server, "approvals"), 0);
    const spend = await spendOf(server, cookie);
    assert.equal(spend.monthPence, 0);
    assert.equal(spend.jobs, 0);
  });
});

test("the top budget of 5000 pence is accepted and asks for the whole amount, and one penny asks for £0.01", async () => {
  await withServer(START, async (server, cookie) => {
    // The monthly limit starts lower than the largest budget, so the owner raises it first.
    const raised = await fetch(`${server.url}/api/spend`, { method: "PUT", headers: { cookie, "Content-Type": "application/json", "X-AGNTI": "1", Origin: server.url }, body: JSON.stringify({ limitPence: 10_000 }) });
    assert.equal(raised.status, 200);
    const top = await startPaidJob(server, cookie, 5000, "Top budget job");
    assert.ok(top.approvalId);
    assert.equal(top.approvalId, `${top.job.id}-spend`);
    assert.equal(top.job.status, "needs-you");
    assert.equal(top.job.budgetPence, 5000);

    const penny = await startPaidJob(server, cookie, 1, "Penny job");
    assert.ok(penny.approvalId);
    assert.equal(penny.job.status, "needs-you");

    const waiting = await approvalsOf(server, cookie);
    assert.equal(waiting.length, 2);
    const topApproval = waiting.find((approval) => approval.id === top.approvalId);
    const pennyApproval = waiting.find((approval) => approval.id === penny.approvalId);
    assert.ok(topApproval);
    assert.equal(topApproval.amountPence, 5000);
    assert.equal(topApproval.reason, "Spend up to £50.00 on: Top budget job");
    assert.equal(topApproval.expiresAt, "2026-12-17T09:00:00.000Z");
    assert.equal(topApproval.state, "waiting");
    assert.ok(pennyApproval);
    assert.equal(pennyApproval.amountPence, 1);
    assert.equal(pennyApproval.reason, "Spend up to £0.01 on: Penny job");
    assert.equal((await spendOf(server, cookie)).monthPence, 0);
  });
});

test("the 21st waiting job is refused in plain words and saves neither a job nor an approval", async () => {
  await withServer(START, async (server, cookie) => {
    for (let index = 1; index <= 20; index += 1) {
      await startPaidJob(server, cookie, 1, `Waiting job ${index}`);
    }
    assert.equal(countRows(server, "jobs"), 20);
    assert.equal(countRows(server, "approvals"), 20);

    const refused = await signedPost(
      server,
      cookie,
      "/api/jobs",
      startBody({ title: "Twenty-first job", budgetPence: 1 }),
    );
    assert.equal(refused.status, 400);
    assert.equal(
      await errorOf(refused),
      "20 jobs are already waiting. Let some finish or stop them first.",
    );
    assert.equal(countRows(server, "jobs"), 20);
    assert.equal(countRows(server, "approvals"), 20);
    assert.equal((await approvalsOf(server, cookie)).length, 20);
    const spend = await spendOf(server, cookie);
    assert.equal(spend.monthPence, 0);
    assert.equal(spend.jobs, 0);
  });
});

test("the monthly spending figure across midnight at the month's end follows the server clock", async () => {
  await withServer("2026-12-31T23:59:59.999Z", async (server, cookie, clock) => {
    const jobs = new JobStore(server.store.db, clock.now);
    clock.set("2026-12-31T23:00:00.000Z");
    jobs.create({
      id: "job-dec",
      title: "December job",
      lane: "research",
      budgetPence: 500,
    });
    jobs.start("job-dec");
    jobs.spend("job-dec", 321);

    clock.set("2027-01-01T00:00:00.000Z");
    jobs.create({
      id: "job-jan",
      title: "January job",
      lane: "research",
      budgetPence: 500,
    });
    jobs.start("job-jan");
    jobs.spend("job-jan", 654);

    clock.set("2026-12-31T23:59:59.999Z");
    assert.deepEqual(await spendOf(server, cookie), {
      monthPence: 321,
      jobs: 1,
      from: "2026-12-01",
      top: [{ id: "job-dec", title: "December job", spentPence: 321 }],
      ceilingPence: 1000,
      ais: [],
    });

    clock.set("2027-01-01T00:00:00.000Z");
    assert.deepEqual(await spendOf(server, cookie), {
      monthPence: 654,
      jobs: 1,
      from: "2027-01-01",
      top: [{ id: "job-jan", title: "January job", spentPence: 654 }],
      ceilingPence: 1000,
      ais: [],
    });
  });
});

test("a passkey answer with no matching passkey is refused and leaves the approval waiting", async () => {
  await withServer(START, async (server, cookie) => {
    const started = await startPaidJob(server, cookie, 130);
    assert.ok(started.approvalId);
    const response = await signedPost(
      server,
      cookie,
      `/api/approvals/${encodeURIComponent(started.approvalId)}/passkey`,
      {
        answer: "approve",
        credentialId: "unknown-credential",
        clientDataJSON: b64("{}"),
        authenticatorData: b64("AA"),
        signature: b64("AA"),
      },
    );
    assert.equal(response.status, 401);
    assert.equal(await errorOf(response), "Face ID did not match");
    const waiting = await approvalsOf(server, cookie);
    assert.equal(waiting.length, 1);
    assert.equal(waiting[0].state, "waiting");
    const job = await jobOf(server, cookie, started.job.id);
    assert.equal(job.status, "needs-you");
    assert.equal(job.spentPence, 0);
    assert.equal((await spendOf(server, cookie)).monthPence, 0);
  });
});

test("a passkey answer with a wrong body or extra keys is refused plainly and changes nothing", async () => {
  await withServer(START, async (server, cookie) => {
    const started = await startPaidJob(server, cookie, 140);
    assert.ok(started.approvalId);
    const url = `${server.url}/api/approvals/${encodeURIComponent(started.approvalId)}/passkey`;
    const valid = {
      answer: "approve",
      credentialId: "some-credential",
      clientDataJSON: b64("{}"),
      authenticatorData: b64("AA"),
      signature: b64("AA"),
    };
    const beforeApprovals = server.store.db.prepare("SELECT * FROM approvals").all();
    const beforeJobs = server.store.db.prepare("SELECT * FROM jobs").all();

    const cases: { body: string; expected: string }[] = [
      { body: JSON.stringify({ ...valid, answer: "maybe" }), expected: "Invalid request" },
      { body: JSON.stringify({ ...valid, credentialId: "" }), expected: "Invalid request" },
      { body: JSON.stringify({ answer: "approve" }), expected: "Invalid request" },
      { body: JSON.stringify({ ...valid, clientDataJSON: "not base64!" }), expected: "Invalid request" },
      { body: JSON.stringify({ ...valid, extra: true }), expected: "unexpected field" },
      { body: "{not json", expected: "send JSON" },
      { body: JSON.stringify([valid]), expected: "send a JSON object" },
    ];

    for (const entry of cases) {
      const response = await fetch(url, {
        method: "POST",
        headers: { ...H, cookie },
        body: entry.body,
      });
      assert.equal(response.status, 400, entry.body);
      assert.equal(await errorOf(response), entry.expected, entry.body);
    }

    assert.deepEqual(server.store.db.prepare("SELECT * FROM approvals").all(), beforeApprovals);
    assert.deepEqual(server.store.db.prepare("SELECT * FROM jobs").all(), beforeJobs);
    const job = await jobOf(server, cookie, started.job.id);
    assert.equal(job.status, "needs-you");
    assert.equal(job.spentPence, 0);
  });
});

test("passkey options for an unknown or already answered approval are refused in plain words", async () => {
  await withServer(START, async (server, cookie) => {
    const missing = await signedPost(server, cookie, "/api/approvals/missing/passkey-options", {});
    assert.equal(missing.status, 404);
    assert.equal(await errorOf(missing), "Approval not found");

    const started = await startPaidJob(server, cookie, 150);
    assert.ok(started.approvalId);
    const declined = await answer(server, cookie, started.approvalId, "decline");
    assert.equal(declined.status, 200);

    const answered = await signedPost(
      server,
      cookie,
      `/api/approvals/${encodeURIComponent(started.approvalId)}/passkey-options`,
      {},
    );
    assert.equal(answered.status, 409);
    assert.equal(await errorOf(answered), "This approval is not waiting");
    const job = await jobOf(server, cookie, started.job.id);
    assert.equal(job.status, "stopped");
    assert.equal(job.verdict, "Not approved");
  });
});

const STOPPED_APPROVAL_FLAG =
  "Flagged: POST /api/approvals/:id answers an approval whose job is stopping, marks it approved, then jobs.release throws and the route returns 500 instead of refusing in plain words and leaving the approval waiting";
// Flagged: POST /api/approvals/:id answers an approval whose job is stopping, marks it approved, then jobs.release throws and the route returns 500 instead of refusing in plain words and leaving the approval waiting
test("answering an approval whose job was stopped is refused in plain words and leaves the approval waiting", { skip: STOPPED_APPROVAL_FLAG }, async () => {
  await withServer(START, async (server, cookie) => {
    const started = await startPaidJob(server, cookie, 150);
    assert.ok(started.approvalId);
    const stopped = await signedPost(server, cookie, `/api/jobs/${encodeURIComponent(started.job.id)}/stop`, {});
    assert.equal(stopped.status, 202);
    const stopping = (await stopped.json()) as { job: Job };
    assert.equal(stopping.job.status, "stopping");

    const response = await answer(server, cookie, started.approvalId, "approve");
    assert.ok(
      response.status >= 400 && response.status < 500,
      `expected a 4xx refusal, got ${response.status}`,
    );
    await errorOf(response);

    const approval = server.store.db
      .prepare("SELECT state FROM approvals WHERE id = ?")
      .get(started.approvalId) as { state: string };
    assert.equal(approval.state, "waiting");
    const job = server.store.db
      .prepare("SELECT status, spent_pence FROM jobs WHERE id = ?")
      .get(started.job.id) as { status: string; spent_pence: number };
    assert.equal(job.status, "stopping");
    assert.equal(job.spent_pence, 0);
  });
});

const PASSKEY_CLOCK_FLAG =
  "Flagged: approvalOptions in apps/server/src/http/passkey-routes.ts checks expiry against the machine's Date.now() instead of the server's clock, so POST /api/approvals/:id/passkey-options refuses a waiting approval as not waiting when the server clock is before today's date";
// Flagged: approvalOptions in apps/server/src/http/passkey-routes.ts checks expiry against the machine's Date.now() instead of the server's clock, so POST /api/approvals/:id/passkey-options refuses a waiting approval as not waiting when the server clock is before today's date
test("passkey options for a waiting approval follow the server clock, not the machine clock", { skip: PASSKEY_CLOCK_FLAG }, async () => {
  await withServer("2000-01-01T09:00:00.000Z", async (server, cookie) => {
    const started = await startPaidJob(server, cookie, 160);
    assert.ok(started.approvalId);
    const response = await signedPost(
      server,
      cookie,
      `/api/approvals/${encodeURIComponent(started.approvalId)}/passkey-options`,
      {},
    );
    assert.equal(response.status, 409);
    assert.equal(await errorOf(response), "No Face ID set up yet");
  });
});
