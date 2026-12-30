import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import type { LinkSettings } from "../src/jobs/link.ts";
import { ApiError, api } from "../../web/src/api.ts";
import { getBrief, getToday, markPromiseDone, movePromiseDue } from "../../web/src/today-api.ts";
import type { ApprovalAnswer } from "../../web/src/work-api.ts";
import { answerApproval, getJob, listApprovals, redirectJob, startJob, stopJob } from "../../web/src/work-api.ts";
import type { Filter } from "../../web/src/work-model.ts";
import { plainReason } from "../../web/src/went-wrong.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
// Built at run time so no secret-looking value sits in the file.
const token = "agk_" + "x".repeat(32);

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-contract-today-work-${label}-`));
  return { root, data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const codeIn = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code: codeIn(data) }),
  });
  assert.equal(r.status, 200);
  const cookie = (r.headers.get("set-cookie") ?? "").split(";")[0];
  await r.text();
  return cookie;
}

function installWebFetch(base: string, initialCookie: string | null) {
  const real = globalThis.fetch;
  let cookie = initialCookie;
  const requests: string[] = [];
  const wrapped = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    assert.ok(raw.startsWith("/"), `the web app must call a relative address, got ${raw}`);
    const headers = new Headers(init?.headers ?? undefined);
    if (cookie !== null && cookie.length > 0) headers.set("cookie", cookie);
    requests.push(raw);
    const res = await real(new URL(raw, base), { ...init, headers });
    if (initialCookie !== null) {
      const set = res.headers.get("set-cookie");
      if (set !== null) {
        const pair = set.split(";")[0];
        cookie = pair.endsWith("=") ? "" : pair;
      }
    }
    return res;
  };
  globalThis.fetch = wrapped as typeof fetch;
  return { requests, restore: () => { globalThis.fetch = real; } };
}

async function rejectsWith(promise: Promise<unknown>, message: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof Error, "expected an Error");
    // The server's own words when they say enough, and a whole sentence for its short refusals.
    assert.equal(error.message, plainReason(message));
    return true;
  });
}

function linkFor(baseUrl: string, tokenFile: string): LinkSettings {
  return {
    baseUrl,
    helperTokenPath: tokenFile,
    everyMs: 3_600_000,
    maxRunning: 1,
    adapter: { research: "research-adapter", build: "build-adapter" },
    adapterVersion: "1.0.0",
    models: ["model-a"],
    timeLimitSeconds: 600,
  };
}

async function startFakeHelper(expected: string) {
  const redirects: { jobId: string; text: string }[] = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const reply = (status: number, body: object) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (req.headers.authorization !== `Bearer ${expected}`) {
        reply(401, { error: "unauthorized" });
        return;
      }
      const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      const match = /^\/v1\/jobs\/([^/]+)\/redirect$/.exec(pathname);
      if (req.method === "POST" && match) {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { text?: unknown };
        const jobId = decodeURIComponent(match[1]);
        redirects.push({ jobId, text: String(body.text ?? "") });
        reply(202, { jobId });
        return;
      }
      reply(404, { error: "no such route" });
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    redirects,
    close: () => new Promise<void>((ok) => {
      server.close(() => ok());
      server.closeAllConnections();
    }),
  };
}

test("Today and the brief: the web app's functions read what the server sends", async () => {
  const t = tmp("today");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  try {
    let nowIso = "2026-12-17T09:00:00.000Z";
    server = await startServer({ dataDir: t.data, port: 0, now: () => nowIso });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;

    await api.save("Send the draft today", "commitment");
    await api.save("Book the room tomorrow", "commitment");
    await api.save("Call the bank", "commitment");

    const waiting = await startJob({
      title: "Price check",
      lane: "research",
      ask: "Check the prices.",
      budgetPence: 500,
    });
    assert.equal(typeof waiting.approvalId, "string");
    const waitingId = String(waiting.job.id);
    assert.equal(waiting.job.status, "needs-you");

    const queued = await startJob({
      title: "Queued job",
      lane: "build",
      ask: "Build the shelf.",
      budgetPence: 0,
    });
    assert.equal(queued.approvalId, null);
    const queuedId = String(queued.job.id);

    const jobs = new JobStore(server.store.db, () => nowIso);
    const slow = jobs.create({
      id: "job-slow-contract",
      title: "Slow job",
      lane: "research",
      ask: "Take a while.",
      budgetPence: 0,
    });
    jobs.start(slow.id);
    const failed = jobs.create({
      id: "job-failed-contract",
      title: "Failed job",
      lane: "research",
      ask: "Try it.",
      budgetPence: 0,
    });
    jobs.start(failed.id);
    nowIso = "2026-12-17T10:31:00.000Z";
    jobs.finish(failed.id, "failed", "No source found");

    const today = await getToday();
    assert.deepEqual(Object.keys(today).sort(), [
      "approvals",
      "commitments",
      "failed",
      "needsYou",
      "running",
      "stuck",
      "zone",
    ]);
    assert.deepEqual(today.approvals, [{
      id: waiting.approvalId,
      jobTitle: "Price check",
      amountPence: 500,
      expiresAt: "2026-12-18T09:00:00.000Z",
    }]);
    assert.ok(today.needsYou.some((job) => job.id === waitingId && job.title === "Price check"));
    assert.ok(today.running.some((job) => job.id === queuedId && job.title === "Queued job"));
    assert.ok(!today.running.some((job) => job.id === slow.id));
    assert.deepEqual(today.stuck, [{
      id: slow.id,
      title: "Slow job",
      minutes: 91,
    }]);
    assert.deepEqual(today.failed, [{
      id: failed.id,
      title: "Failed job",
      endedAt: nowIso,
    }]);
    assert.deepEqual(today.commitments.map((commitment) => ({ text: commitment.text, due: commitment.due })), [
      { text: "Send the draft today", due: "2026-12-17" },
      { text: "Book the room tomorrow", due: "2026-12-18" },
      { text: "Call the bank", due: null },
    ]);

    const brief = await getBrief();
    assert.deepEqual(Object.keys(brief).sort(), ["headline", "madeAt", "sections"]);
    assert.equal(brief.madeAt, nowIso);
    assert.equal(brief.headline, "2 things need you this morning.");
    assert.ok(brief.sections.some((section) => section.title === "Needs your yes"));
    assert.ok(brief.sections.some((section) => section.title === "Finished since yesterday"));
    assert.ok(brief.sections.some((section) => section.title === "Due today"));
    for (const section of brief.sections) {
      assert.equal(typeof section.title, "string");
      assert.ok(Array.isArray(section.lines));
      assert.ok(section.lines.every((line) => typeof line === "string"));
    }

    const promises = today.commitments;
    const toMove = promises.find((commitment) => commitment.text === "Book the room tomorrow");
    const toDone = promises.find((commitment) => commitment.text === "Call the bank");
    assert.ok(toMove && toDone);
    const moved = await movePromiseDue(toMove.id, { when: "next-week" });
    assert.equal(moved.item.kind, "fact");
    assert.equal(moved.due, "2026-12-24");
    const completed = await markPromiseDone(toDone.id);
    assert.equal(completed.item.kind, "fact");
    const afterActions = await getToday();
    assert.deepEqual(
      afterActions.commitments.map((commitment) => ({ text: commitment.text, due: commitment.due })),
      [
        { text: "Send the draft today", due: "2026-12-17" },
        { text: "Book the room tomorrow", due: "2026-12-24" },
      ],
    );

    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    if (restore) restore();
    if (server) await server.close();
    t.done();
  }
});

// Fault: StartedJob.approvalId was typed and checked as a string, so a job started with a budget of 0 made startJob reject the server's null approvalId as unreadable.
test("a job started with no budget gets a queued job and a null approvalId", async () => {
  const t = tmp("start-free");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  try {
    const now = "2026-12-17T09:00:00.000Z";
    server = await startServer({ dataDir: t.data, port: 0, now: () => now });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;

    const started = await startJob({
      title: "Free check",
      lane: "research",
      ask: "Check the shelf.",
      budgetPence: 0,
    });
    assert.equal(started.approvalId, null);
    assert.equal(started.job.status, "queued");
    assert.equal(started.job.title, "Free check");
    const id = String(started.job.id);

    const detail = await getJob(id);
    assert.equal(detail.job.id, id);
    assert.equal(detail.job.status, "queued");
    assert.deepEqual(detail.approvals, []);
    assert.deepEqual(detail.steps, []);

    await rejectsWith(
      startJob({ title: "Bad", lane: "other", ask: "Do it.", budgetPence: 10 }),
      "lane must be research or build",
    );
    await rejectsWith(
      startJob({ title: "", lane: "research", ask: "Do it.", budgetPence: 10 }),
      "title must be between 1 and 120 characters",
    );
  } finally {
    if (restore) restore();
    if (server) await server.close();
    t.done();
  }
});

// Fault: JobDetail.approvals was typed as the list's Approval, which has a jobTitle; a job's detail sends approval rows without jobTitle and with state, answeredAt and answeredHow.
test("a job's detail approvals match the job detail type", async () => {
  const t = tmp("detail-approval");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  try {
    const now = "2026-12-17T09:00:00.000Z";
    server = await startServer({ dataDir: t.data, port: 0, now: () => now });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;

    const started = await startJob({
      title: "Paid check",
      lane: "research",
      ask: "Check prices.",
      budgetPence: 200,
    });
    assert.equal(typeof started.approvalId, "string");
    const id = String(started.job.id);
    const detail = await getJob(id);
    assert.equal(detail.job.id, id);
    assert.equal(detail.job.budgetPence, 200);
    assert.equal(detail.job.spentPence, 0);
    assert.equal(detail.job.lastStep, "Waiting for your yes to spend");
    assert.equal(detail.approvals.length, 1);
    const approval = detail.approvals[0];
    assert.equal(approval.id, started.approvalId);
    assert.equal(approval.jobId, id);
    assert.equal(approval.kind, "spend");
    assert.equal(approval.state, "waiting");
    assert.equal(approval.amountPence, 200);
    assert.ok(approval.reason.includes("Spend up to £2.00"));
    assert.equal(approval.createdAt, now);
    assert.equal(approval.expiresAt, "2026-12-18T09:00:00.000Z");
    assert.equal(approval.answeredAt, null);
    assert.equal(approval.answeredHow, null);
  } finally {
    if (restore) restore();
    if (server) await server.close();
    t.done();
  }
});

test("the Work calls: jobs, approvals, stop, redirect and every refusal", async () => {
  const t = tmp("work");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  try {
    const nowIso = "2026-12-17T09:00:00.000Z";
    server = await startServer({ dataDir: t.data, port: 0, now: () => nowIso });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;

    const paid = await startJob({
      title: "Check prices",
      lane: "research",
      ask: "Check the prices.",
      budgetPence: 150,
    });
    const paidId = String(paid.job.id);
    assert.equal(typeof paid.approvalId, "string");
    if (typeof paid.approvalId !== "string") throw new Error("expected a waiting approval");
    const approvalId = paid.approvalId;

    const waiting = await listApprovals();
    assert.equal(waiting.length, 1);
    assert.equal(waiting[0].id, approvalId);
    assert.equal(waiting[0].jobId, paidId);
    assert.equal(waiting[0].jobTitle, "Check prices");
    assert.equal(waiting[0].amountPence, 150);
    assert.equal(waiting[0].state, "waiting");
    assert.equal(waiting[0].expiresAt, "2026-12-18T09:00:00.000Z");

    assert.equal(await answerApproval(approvalId, "approve"), undefined);
    assert.deepEqual(await listApprovals(), []);
    const approved = await getJob(paidId);
    assert.equal(approved.job.status, "queued");
    assert.equal(approved.approvals[0].state, "approved");
    assert.equal(approved.approvals[0].answeredHow, "session");
    assert.equal(approved.approvals[0].answeredAt, nowIso);

    await rejectsWith(answerApproval(approvalId, "decline"), "this was already answered");
    await rejectsWith(
      answerApproval(approvalId, "maybe" as ApprovalAnswer),
      'answer must be "approve" or "decline"',
    );
    await rejectsWith(answerApproval("no-such-approval", "approve"), "no such approval");

    assert.equal(await stopJob(paidId), undefined);
    assert.equal((await getJob(paidId)).job.status, "stopping");
    await rejectsWith(stopJob("no-such-job"), "no such job");
    await rejectsWith(getJob("no-such-job"), "no such job");

    const declinedStart = await startJob({
      title: "Check delivery dates",
      lane: "build",
      ask: "Check the dates.",
      budgetPence: 200,
    });
    if (typeof declinedStart.approvalId !== "string") throw new Error("expected a waiting approval");
    assert.equal(await answerApproval(declinedStart.approvalId, "decline"), undefined);
    const declined = await getJob(String(declinedStart.job.id));
    assert.equal(declined.job.status, "stopped");
    assert.equal(declined.job.verdict, "Not approved");
    assert.equal(declined.approvals[0].state, "declined");
    assert.equal(declined.approvals[0].answeredHow, "session");
    await rejectsWith(stopJob(String(declinedStart.job.id)), "already finished");

    const jobs = new JobStore(server.store.db, () => nowIso);
    const running = jobs.create({
      id: "job-contract-running",
      title: "Running job",
      lane: "research",
      ask: "Run it.",
      budgetPence: 0,
    });
    jobs.start(running.id);
    await rejectsWith(redirectJob(running.id, "   "), "Write what the job should do instead.");
    await rejectsWith(redirectJob(running.id, "x".repeat(2001)), "Keep it under 2000 characters.");
    await rejectsWith(redirectJob(running.id, "Check\u0000the tests."), "Remove the hidden characters.");
    await rejectsWith(redirectJob(running.id, "Check the tests."), "the workshop link is off");
    await rejectsWith(redirectJob("no-such-job", "Check the tests."), "no such job");

    const queuedStart = await startJob({
      title: "Queued check",
      lane: "research",
      ask: "Wait for a turn.",
      budgetPence: 0,
    });
    await rejectsWith(
      redirectJob(String(queuedStart.job.id), "Check the tests."),
      "only a running job can take a new instruction",
    );

    for (let i = 0; i < 19; i++) {
      const filled = await startJob({
        title: `Waiting check ${i}`,
        lane: "research",
        ask: "Wait for a turn.",
        budgetPence: 0,
      });
      assert.equal(filled.approvalId, null);
    }
    await rejectsWith(
      startJob({ title: "One more check", lane: "research", ask: "Wait.", budgetPence: 0 }),
      "20 jobs are already waiting. Let some finish or stop them first.",
    );

    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    if (restore) restore();
    if (server) await server.close();
    t.done();
  }
});

test("redirecting a running job through the linked helper returns normally", async () => {
  const t = tmp("redirect");
  const helper = await startFakeHelper(token);
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  try {
    const tokenFile = join(t.root, "helper-link-token.txt");
    writeFileSync(tokenFile, `${token}\n`, { mode: 0o600 });
    chmodSync(tokenFile, 0o600);
    const now = "2026-12-17T09:00:00.000Z";
    server = await startServer({
      dataDir: t.data,
      port: 0,
      now: () => now,
      link: linkFor(helper.url, tokenFile),
    });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;

    const started = await startJob({
      title: "Running check",
      lane: "research",
      ask: "Check the shelf.",
      budgetPence: 0,
    });
    const id = String(started.job.id);
    new JobStore(server.store.db, () => now).start(id);

    assert.equal(await redirectJob(id, "Check the tests instead."), undefined);
    assert.equal(helper.redirects.length, 1);
    assert.equal(helper.redirects[0].jobId, id);
    assert.equal(
      helper.redirects[0].text,
      "New instruction from the owner. Stop what you are doing and do this instead:\n\n" +
        "Check the tests instead.",
    );
  } finally {
    if (restore) restore();
    if (server) await server.close();
    await helper.close();
    t.done();
  }
});

test("the API calls in api.ts agree with the server and turn errors into ApiError", async () => {
  const t = tmp("api");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  try {
    let nowIso = "2026-12-17T09:00:00.000Z";
    server = await startServer({ dataDir: t.data, port: 0, now: () => nowIso });
    const cookie = await signIn(server.url, t.data);
    const web = installWebFetch(server.url, cookie);
    restore = web.restore;

    assert.deepEqual(await api.session(), { signedIn: true, passkey: false });

    const saved = await api.save("Call the supplier", "note");
    assert.equal(typeof saved.item.id, "number");
    assert.equal(saved.item.kind, "note");
    assert.equal(saved.item.text, "Call the supplier");
    assert.equal(saved.item.origin, "said");
    assert.equal(saved.item.passage, null);
    assert.equal(typeof saved.item.importedAt, "string");
    assert.equal(saved.item.retractedAt, null);
    assert.equal(typeof saved.item.source.title, "string");
    assert.equal(typeof saved.item.source.kind, "string");
    assert.equal(typeof saved.undoUntil, "string");

    const found = await api.search("supplier");
    const hit = found.hits.find((entry) => entry.item.id === saved.item.id);
    assert.ok(hit);
    assert.ok(hit.match === "exact" || hit.match === "words");
    assert.equal(hit.item.text, "Call the supplier");

    assert.deepEqual(await api.undo(saved.item.id), { undone: true });
    assert.ok(!(await api.search("supplier")).hits.some((entry) => entry.item.id === saved.item.id));

    const late = await api.save("Call the bank", "note");
    nowIso = "2026-12-17T09:10:00.000Z";
    await assert.rejects(
      api.undo(late.item.id),
      (error: unknown) => error instanceof ApiError &&
        error.status === 409 &&
        error.message === plainReason("too late to undo; supersede it instead"),
    );
    await assert.rejects(
      api.undo(999999),
      (error: unknown) => error instanceof ApiError &&
        error.status === 404 &&
        error.message === plainReason("no such record"),
    );
    await assert.rejects(
      api.save("", "note"),
      (error: unknown) => error instanceof ApiError &&
        error.status === 400 &&
        error.message === "Text must be 1 to 20,000 characters",
    );
    await assert.rejects(
      api.search("x".repeat(201)),
      (error: unknown) => error instanceof ApiError &&
        error.status === 400 &&
        error.message === "Search must be 200 characters or fewer",
    );

    const added = await api.addProject("Garden room", "work");
    assert.equal(typeof added.id, "number");
    const projects = await api.projects();
    const project = projects.projects.find((entry) => entry.id === added.id);
    assert.ok(project);
    assert.deepEqual({ id: project.id, name: project.name, life: project.life }, {
      id: added.id,
      name: "Garden room",
      life: "work",
    });
    await assert.rejects(
      api.addProject("Garden room", "work"),
      (error: unknown) => error instanceof ApiError &&
        error.status === 409 &&
        error.message === "A project with that name already exists.",
    );
    await assert.rejects(
      api.addProject("", "work"),
      (error: unknown) => error instanceof ApiError &&
        error.status === 400 &&
        error.message === "Name must be 1 to 80 characters",
    );
    await assert.rejects(
      api.addProject("Shed", "other" as never),
      (error: unknown) => error instanceof ApiError &&
        error.status === 400 &&
        error.message === "life must be work or personal",
    );

    const started = await startJob({
      title: "API job",
      lane: "research",
      ask: "Check it.",
      budgetPence: 0,
    });
    const jobId = String(started.job.id);
    const running = await api.jobs("running");
    assert.ok(running.jobs.some((job) => job.id === jobId && job.title === "API job"));
    const one = await api.job(jobId);
    assert.equal(one.job.id, jobId);
    assert.equal(one.job.status, "queued");
    await assert.rejects(
      api.jobs("bogus" as Filter),
      (error: unknown) => error instanceof ApiError &&
        error.status === 400 &&
        error.message === "filter must be running, needs-you or finished",
    );
    await assert.rejects(
      api.job("no-such-job"),
      (error: unknown) => error instanceof ApiError &&
        error.status === 404 &&
        error.message === plainReason("no such job"),
    );

    await assert.rejects(
      api.signIn("WRONG-CODE"),
      (error: unknown) => error instanceof ApiError &&
        error.status === 401 &&
        error.message !== "" &&
        error.message !== plainReason("sign in first"),
    );
    assert.deepEqual(await api.session(), { signedIn: true, passkey: false });

    assert.deepEqual(await api.signOut(), { signedIn: false });
    assert.deepEqual(await api.session(), { signedIn: false, passkey: false });
    await assert.rejects(
      api.jobs("running"),
      (error: unknown) => error instanceof ApiError &&
        error.status === 401 &&
        error.message === plainReason("sign in first"),
    );
    assert.deepEqual(await api.signIn(codeIn(t.data)), { signedIn: true });
    assert.deepEqual(await api.session(), { signedIn: true, passkey: false });

    assert.ok(web.requests.every((path) => path.startsWith("/api/")));
  } finally {
    if (restore) restore();
    if (server) await server.close();
    t.done();
  }
});

test("signed out, every web call becomes an error or the signed-out session state", async () => {
  const t = tmp("signed-out");
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  let restore: (() => void) | null = null;
  try {
    const now = "2026-12-17T09:00:00.000Z";
    server = await startServer({ dataDir: t.data, port: 0, now: () => now });
    await signIn(server.url, t.data);
    const web = installWebFetch(server.url, null);
    restore = web.restore;

    assert.deepEqual(await api.session(), { signedIn: false, passkey: false });
    await rejectsWith(getToday(), "sign in first");
    await rejectsWith(getBrief(), "sign in first");
    await rejectsWith(listApprovals(), "sign in first");
    await rejectsWith(
      startJob({ title: "Check", lane: "research", ask: "Check it.", budgetPence: 0 }),
      "sign in first",
    );
    await rejectsWith(answerApproval("approval-1", "approve"), "sign in first");
    await rejectsWith(stopJob("job-1"), "sign in first");
    await rejectsWith(redirectJob("job-1", "Check the tests."), "sign in first");
    await rejectsWith(getJob("job-1"), "sign in first");
    await assert.rejects(
      api.jobs("running"),
      (error: unknown) => error instanceof ApiError &&
        error.status === 401 &&
        error.message === plainReason("sign in first"),
    );
    await assert.rejects(
      api.signIn("WRONG-CODE"),
      (error: unknown) => error instanceof ApiError &&
        error.status === 401 &&
        error.message !== "" &&
        error.message !== plainReason("sign in first"),
    );
  } finally {
    if (restore) restore();
    if (server) await server.close();
    t.done();
  }
});
