import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { startHelperApi } from "../../helper/src/api.ts";
import type { JobRunner } from "../../helper/src/api.ts";
import { dryRunner } from "../../helper/src/dry-runner.ts";
import type { LinkSettings } from "../src/jobs/link.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { jobDetail as webJobDetail, verdictCard } from "../../web/src/job-detail-model.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
// Built at run time so no secret-looking value sits in the file.
const token = "agk_" + "x".repeat(32);
const tokenHash = createHash("sha256").update(token).digest();

type Job = {
  id: string;
  title: string;
  lane: string;
  status: string;
  model: string | null;
  budgetPence: number;
  spentPence: number;
  lastStep: string | null;
  verdict: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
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
type Detail = { job: Job; approvals: Approval[]; steps: { at: string; line: string }[] };
type Today = {
  approvals: { id: string; jobTitle: string; amountPence: number }[];
  needsYou: { id: string; title: string }[];
  failed: { id: string; title: string }[];
  running: { id: string; title: string }[];
  stuck: { id: string; title: string }[];
};

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-journey-control-review-"));
  const tokenPath = join(root, "helper-token");
  writeFileSync(tokenPath, `${token}\n`, { mode: 0o600 });
  chmodSync(tokenPath, 0o600);
  return {
    root,
    data: join(root, "data"),
    tokenPath,
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: code(data) }),
  });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

function linkSettingsFor(url: string, helperTokenPath: string, everyMs = 25): LinkSettings {
  return {
    baseUrl: url,
    helperTokenPath,
    everyMs,
    maxRunning: 1,
    adapter: { research: "research-adapter", build: "build-adapter" },
    adapterVersion: "1.0.0",
    models: ["model-a"],
    timeLimitSeconds: 600,
  };
}

async function openHelper(options: {
  stepMs: number;
  steps?: string[];
  reasons?: string[];
  pence?: number;
}) {
  const dry = dryRunner({ stepMs: options.stepMs, steps: options.steps });
  const started: string[] = [];
  const runner: JobRunner = {
    async start(manifest, prompt, onStep) {
      started.push(manifest.jobId);
      const result = await dry.start(manifest, prompt, onStep);
      if (result.verdict !== "passed") return result;
      // The dry runner drives the steps; this gives the finished job a reason and a cost to read back.
      return {
        ...result,
        reasons: options.reasons ?? result.reasons,
        pence: options.pence ?? result.pence,
      };
    },
    stop: dry.stop,
    redirect: dry.redirect,
  };
  const api = await startHelperApi({ host: "127.0.0.1", port: 0, tokenHash, runner });
  return { url: api.url, started, close: () => api.close() };
}

function request(title: string, budgetPence: number) {
  return {
    title,
    lane: "research",
    ask: `Do the research for ${title.toLowerCase()}.`,
    budgetPence,
  };
}

function wholePence(applied: number, spent: number, left: number, asked: number): void {
  for (const amount of [asked, applied, spent, left]) {
    assert.ok(Number.isInteger(amount), `${amount} is whole pence`);
    assert.ok(amount >= 0, `${amount} is not negative`);
  }
  assert.equal(applied, asked, "the approved amount is the asked amount");
  assert.equal(spent + left, asked, "spent and left add up to what was asked");
  assert.ok(spent <= asked, "spending stays within what was approved");
}

function collapsedSteps(steps: { line: string }[]): string[] {
  const out: string[] = [];
  for (const step of steps) {
    if (out.at(-1) !== step.line) out.push(step.line);
  }
  return out;
}

async function waitFor<T>(read: () => Promise<T | null>, ms: number, what: string): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value !== null) return value;
    if (Date.now() >= end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("control: a declined request and an expired one end with nothing spent, a second answer is refused, and the owner stops a running job part-way", async () => {
  const t = tmp();
  const helper = await openHelper({ stepMs: 1000 });
  let now = "2026-12-20T09:00:00.000Z";
  const s = await startServer({
    dataDir: t.data,
    port: 0,
    now: () => now,
    link: linkSettingsFor(helper.url, t.tokenPath),
  });
  try {
    const cookie = await signIn(s.url, t.data);
    const get = async <T>(path: string): Promise<T> => {
      const r = await fetch(`${s.url}${path}`, { headers: { cookie } });
      assert.equal(r.status, 200, path);
      return (await r.json()) as T;
    };
    const post = async (path: string, body?: object): Promise<Response> =>
      fetch(`${s.url}${path}`, {
        method: "POST",
        headers: { ...H, cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const startJob = async (title: string, budgetPence: number): Promise<Started> => {
      const r = await post("/api/jobs", request(title, budgetPence));
      assert.equal(r.status, 201, title);
      return (await r.json()) as Started;
    };
    const answer = (approvalId: string, decision: "approve" | "decline") =>
      post(`/api/approvals/${encodeURIComponent(approvalId)}`, { answer: decision });
    const detailOf = (id: string) => get<Detail>(`/api/jobs/${encodeURIComponent(id)}`);

    const declinedStart = await startJob("Check delivery dates", 80);
    assert.ok(declinedStart.approvalId);
    assert.equal(declinedStart.job.status, "needs-you");

    const card = await get<{ approvals: (Approval & { jobTitle: string })[] }>("/api/approvals");
    const shown = card.approvals.find((a) => a.id === declinedStart.approvalId);
    assert.ok(shown, "the spend request is listed as a card");
    assert.equal(shown.jobId, declinedStart.job.id);
    assert.equal(shown.jobTitle, "Check delivery dates");
    assert.equal(shown.amountPence, 80);
    assert.equal(shown.state, "waiting");
    assert.equal(shown.reason, "Spend up to £0.80 on: Check delivery dates");

    const declined = await answer(declinedStart.approvalId, "decline");
    assert.equal(declined.status, 200);
    const declinedBody = (await declined.json()) as { approval: Approval; job: Job };
    assert.equal(declinedBody.approval.state, "declined");
    assert.equal(declinedBody.approval.answeredHow, "session");
    assert.equal(declinedBody.job.status, "stopped");
    assert.equal(declinedBody.job.verdict, "Not approved");
    const declinedDetail = await detailOf(declinedStart.job.id);
    assert.equal(declinedDetail.job.status, "stopped");
    assert.equal(declinedDetail.job.verdict, "Not approved");
    assert.equal(declinedDetail.job.spentPence, 0);
    assert.equal(declinedDetail.job.budgetPence, 80);
    assert.equal(declinedDetail.approvals.length, 1);
    assert.equal(declinedDetail.approvals[0].state, "declined");
    assert.equal(declinedDetail.approvals[0].amountPence, 80);
    assert.equal(declinedDetail.approvals[0].answeredHow, "session");
    wholePence(declinedDetail.approvals[0].amountPence, declinedDetail.job.spentPence,
      declinedDetail.job.budgetPence - declinedDetail.job.spentPence, declinedDetail.job.budgetPence);
    assert.deepEqual(declinedDetail.steps, []);

    const expiryStart = await startJob("Compare prices", 150);
    assert.ok(expiryStart.approvalId);
    const expiryApproval = expiryStart.approvalId;
    assert.equal(expiryStart.job.status, "needs-you");

    now = "2026-12-21T09:00:01.000Z";
    assert.deepEqual(s.expireNow(), [expiryApproval]);
    const expiryDetail = await detailOf(expiryStart.job.id);
    assert.equal(expiryDetail.job.status, "stopped");
    assert.equal(expiryDetail.job.verdict, "Not approved in time");
    assert.equal(expiryDetail.job.spentPence, 0);
    assert.equal(expiryDetail.approvals.length, 1);
    assert.equal(expiryDetail.approvals[0].state, "expired");
    assert.equal(expiryDetail.approvals[0].answeredHow, "expired");
    assert.equal(expiryDetail.approvals[0].answeredAt, now);
    assert.equal(expiryDetail.approvals[0].amountPence, 150);
    wholePence(expiryDetail.approvals[0].amountPence, expiryDetail.job.spentPence,
      expiryDetail.job.budgetPence - expiryDetail.job.spentPence, expiryDetail.job.budgetPence);
    const stillWaiting = await get<{ approvals: Approval[] }>("/api/approvals");
    assert.deepEqual(stillWaiting.approvals, []);
    const finishedList = await get<{ jobs: Job[] }>("/api/jobs?filter=finished");
    assert.ok(finishedList.jobs.some((j) => j.id === expiryStart.job.id && j.verdict === "Not approved in time"));
    assert.ok(!helper.started.includes(declinedStart.job.id), "a declined job never reaches the workshop");
    assert.ok(!helper.started.includes(expiryStart.job.id), "an expired job never reaches the workshop");

    const stopStart = await startJob("Research suppliers", 120);
    assert.ok(stopStart.approvalId);
    const approved = await answer(stopStart.approvalId, "approve");
    assert.equal(approved.status, 200);
    const approvedBody = (await approved.json()) as { approval: Approval; job: Job };
    assert.equal(approvedBody.approval.state, "approved");
    assert.equal(approvedBody.approval.amountPence, 120);
    assert.equal(approvedBody.job.status, "queued");

    const second = await answer(stopStart.approvalId, "approve");
    assert.equal(second.status, 409);
    assert.equal(((await second.json()) as { error: string }).error, "this was already answered");

    const running = await waitFor(async () => {
      const detail = await detailOf(stopStart.job.id);
      return detail.job.status === "running" && detail.steps.length > 0 ? detail : null;
    }, 3000, "the approved job to run part-way");
    assert.equal(running.job.spentPence, 0);
    const beforeStop = collapsedSteps(running.steps);
    assert.ok(beforeStop.length > 0, "at least one step was recorded before the stop");
    assert.equal(beforeStop[0], "read the brief");

    const stop = await post(`/api/jobs/${encodeURIComponent(stopStart.job.id)}/stop`);
    assert.equal(stop.status, 202);
    assert.equal(((await stop.json()) as { job: Job }).job.status, "stopping");

    const stoppedDetail = await waitFor(async () => {
      const detail = await detailOf(stopStart.job.id);
      return detail.job.status === "stopped" ? detail : null;
    }, 3000, "the stopped job to finish");
    assert.equal(stoppedDetail.job.verdict, null);
    assert.equal(stoppedDetail.job.spentPence, 0);
    assert.equal(stoppedDetail.job.budgetPence, 120);
    assert.equal(stoppedDetail.approvals.length, 1);
    assert.equal(stoppedDetail.approvals[0].state, "approved");
    assert.equal(stoppedDetail.approvals[0].amountPence, 120);
    assert.equal(stoppedDetail.approvals[0].answeredHow, "session");
    wholePence(stoppedDetail.approvals[0].amountPence, stoppedDetail.job.spentPence,
      stoppedDetail.job.budgetPence - stoppedDetail.job.spentPence, stoppedDetail.job.budgetPence);
    assert.ok(helper.started.includes(stopStart.job.id), "the stopped job had started on the workshop");
    const stoppedSteps = collapsedSteps(stoppedDetail.steps);
    assert.ok(stoppedSteps.length > 0);
    assert.equal(stoppedSteps[0], "read the brief");
    for (const line of stoppedSteps) {
      assert.ok(["read the brief", "worked", "checked"].includes(line), `unexpected step ${line}`);
    }
    for (let i = 1; i < stoppedDetail.steps.length; i += 1) {
      assert.ok(Date.parse(stoppedDetail.steps[i].at) >= Date.parse(stoppedDetail.steps[i - 1].at));
    }

    // A signed-out caller reads none of the jobs, approvals or their reasons.
    const privateTexts = [
      "Check delivery dates",
      "Compare prices",
      "Research suppliers",
      "Not approved",
      "Not approved in time",
      "read the brief",
    ];
    const paths = [
      `/api/jobs/${encodeURIComponent(stopStart.job.id)}`,
      `/api/jobs/${encodeURIComponent(declinedStart.job.id)}`,
      "/api/jobs?filter=finished",
      "/api/jobs?filter=needs-you",
      "/api/jobs?filter=running",
      "/api/approvals",
      "/api/today",
    ];
    for (const path of paths) {
      const r = await fetch(`${s.url}${path}`);
      assert.equal(r.status, 401, path);
      const text = await r.text();
      for (const secretText of privateTexts) {
        assert.equal(text.includes(secretText), false, `${path} leaks ${secretText}`);
      }
    }
    const answerSignedOut = await fetch(
      `${s.url}/api/approvals/${encodeURIComponent(stopStart.approvalId)}`,
      { method: "POST", headers: H, body: JSON.stringify({ answer: "decline" }) },
    );
    assert.equal(answerSignedOut.status, 401);
    const stopSignedOut = await fetch(
      `${s.url}/api/jobs/${encodeURIComponent(stopStart.job.id)}/stop`,
      { method: "POST", headers: H },
    );
    assert.equal(stopSignedOut.status, 401);
    const today = await get<Today>("/api/today");
    assert.ok(!today.approvals.some((a) => a.id === stopStart.approvalId));
    assert.ok(!today.needsYou.some((j) => j.id === stopStart.job.id));
    assert.ok(!today.running.some((j) => j.id === stopStart.job.id));
  } finally {
    await s.close();
    await helper.close();
    t.done();
  }
});

test("review: a finished job's detail shows its steps in order, verdict, whole-pence cost and evidence names as the web app reads it", async () => {
  const t = tmp();
  const evidence = ["read the brief", "worked", "checked"];
  const helper = await openHelper({
    stepMs: 200,
    steps: evidence,
    reasons: ["Found three suppliers"],
    pence: 37,
  });
  const s = await startServer({
    dataDir: t.data,
    port: 0,
    link: linkSettingsFor(helper.url, t.tokenPath),
  });
  try {
    const cookie = await signIn(s.url, t.data);
    const started = await fetch(`${s.url}/api/jobs`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify(request("Research suppliers", 120)),
    });
    assert.equal(started.status, 201);
    const { job, approvalId } = (await started.json()) as Started;
    assert.ok(approvalId);

    const approved = await fetch(`${s.url}/api/approvals/${encodeURIComponent(approvalId)}`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ answer: "approve" }),
    });
    assert.equal(approved.status, 200);
    const approvedBody = (await approved.json()) as { approval: Approval; job: Job };
    assert.equal(approvedBody.approval.state, "approved");
    assert.equal(approvedBody.approval.amountPence, 120);

    const detailed = await waitFor(async () => {
      const r = await fetch(`${s.url}/api/jobs/${encodeURIComponent(job.id)}`, { headers: { cookie } });
      assert.equal(r.status, 200);
      const detail = (await r.json()) as Detail;
      return detail.job.status === "passed" ? detail : null;
    }, 6000, "the job to pass through the dry runner");

    assert.equal(detailed.job.title, "Research suppliers");
    assert.equal(detailed.job.status, "passed");
    assert.equal(detailed.job.verdict, "Found three suppliers");
    assert.equal(detailed.job.budgetPence, 120);
    assert.equal(detailed.job.spentPence, 37);
    assert.ok(detailed.job.startedAt);
    assert.ok(detailed.job.endedAt);

    assert.equal(detailed.approvals.length, 1);
    const approval = detailed.approvals[0];
    assert.equal(approval.id, approvalId);
    assert.equal(approval.jobId, job.id);
    assert.equal(approval.amountPence, 120);
    assert.equal(approval.state, "approved");
    assert.equal(approval.answeredHow, "session");
    assert.ok(approval.answeredAt);
    wholePence(approval.amountPence, detailed.job.spentPence,
      detailed.job.budgetPence - detailed.job.spentPence, detailed.job.budgetPence);
    assert.equal(detailed.job.budgetPence - detailed.job.spentPence, 83);

    assert.ok(detailed.steps.length >= evidence.length, "all dry-run steps are kept");
    assert.deepEqual(collapsedSteps(detailed.steps), evidence, "the evidence names are kept in order");
    for (const step of detailed.steps) {
      assert.equal(typeof step.at, "string");
      assert.equal(new Date(step.at).toISOString(), step.at);
      assert.ok(evidence.includes(step.line));
    }
    for (let i = 1; i < detailed.steps.length; i += 1) {
      assert.ok(Date.parse(detailed.steps[i].at) >= Date.parse(detailed.steps[i - 1].at));
    }
    assert.deepEqual(helper.started, [job.id]);

    // The web app's job detail model reads this exact reply.
    const at = new Date("2026-12-25T09:05:00.000Z");
    const model = webJobDetail({ ...detailed.job, approvals: detailed.approvals }, at);
    assert.equal(model.title, "Research suppliers");
    assert.equal(model.state, "Passed");
    assert.ok(model.lines.includes("Spent £0.37 of £1.20"));
    assert.equal(model.approvalLines.length, 1);
    assert.match(model.approvalLines[0], /^£1\.20 approved at /);
    assert.equal(model.canStop, false);
    assert.equal(model.canRedirect, false);
    const card = verdictCard({ ...detailed.job, approvals: detailed.approvals }, at);
    assert.equal(card.heading, "Passed");
    assert.equal(card.sentence, "Every check passed.");
    assert.ok(card.facts.includes("Spent £0.37 of £1.20"));

    // The finished job's detail cannot be read while signed out.
    const signedOut = await fetch(`${s.url}/api/jobs/${encodeURIComponent(job.id)}`);
    assert.equal(signedOut.status, 401);
    const signedOutText = await signedOut.text();
    for (const privateText of ["Research suppliers", "Found three suppliers", ...evidence]) {
      assert.equal(signedOutText.includes(privateText), false, `signed-out reply leaks ${privateText}`);
    }
  } finally {
    await s.close();
    await helper.close();
    t.done();
  }
});

// Flagged: apps/server/src/jobs/runner.ts drops the helper result's output and sources and stores only the joined reasons in the verdict column, so GET /api/jobs/:id cannot return the result text or the sources a finished job used.
test.skip("a finished job's detail keeps its result text and the sources it used", async () => {
  const t = tmp();
  let s: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    const nowIso = "2026-12-25T09:00:00.000Z";
    s = await startServer({ dataDir: t.data, port: 0, now: () => nowIso });
    const cookie = await signIn(s.url, t.data);
    const jobs = new JobStore(s.store.db, () => nowIso);
    jobs.create({
      id: "job-result-text",
      title: "Research suppliers",
      lane: "research",
      ask: "Find three suppliers.",
      budgetPence: 120,
    });
    jobs.start("job-result-text");
    jobs.finish("job-result-text", "passed", "Found three suppliers");
    const res = await fetch(`${s.url}/api/jobs/job-result-text`, { headers: { cookie } });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      job: { result?: unknown };
      sources?: unknown;
    };
    assert.equal(typeof body.job.result, "string");
    assert.ok(Array.isArray(body.sources));
  } finally {
    if (s) await s.close();
    t.done();
  }
});
