import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import { JobStore } from "../src/jobs/jobs.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

type Job = { id: string; title: string; status: string; verdict: string | null; endedAt: string | null };
type Started = { job: Job; approvalId: string | null };
type Today = {
  approvals: { id: string; jobTitle: string; amountPence: number; expiresAt: string }[];
  needsYou: { id: string; title: string }[];
  failed: { id: string; title: string; endedAt: string }[];
  running: { id: string; title: string }[];
  stuck: { id: string; title: string; minutes: number }[];
  commitments: { id: number; text: string; due: string | null }[];
};

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-journey-return-"));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

function jobInput(title: string, budgetPence: number) {
  return { title, lane: "research", ask: `Check ${title.toLowerCase()}.`, budgetPence };
}

// Fault: a promise's due date was worked out from the time Today was read, not the time the promise was saved, so a promise due last week moved to next month instead of showing as overdue.
test("return: Today orders approvals soonest to expire first, promises earliest due first with the oldest overdue, jobs needing you newest first, lists no job twice, and drops an answered approval and a taken-back promise on the next read", async () => {
  const t = tmp();
  let now = "2026-12-18T09:00:00.000Z";
  const s = await startServer({ dataDir: t.data, port: 0, undoSeconds: 3600, now: () => now });
  try {
    const cookie = await signIn(s.url, t.data);
    const jobs = new JobStore(s.store.db, () => now);
    const get = async <T>(path: string): Promise<T> => {
      const r = await fetch(`${s.url}${path}`, { headers: { cookie } });
      assert.equal(r.status, 200, path);
      return (await r.json()) as T;
    };
    const post = async <T>(path: string, body: object): Promise<T> => {
      const r = await fetch(`${s.url}${path}`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify(body),
      });
      assert.ok(r.status >= 200 && r.status < 300, `${path}: ${r.status}`);
      return (await r.json()) as T;
    };

    // A promise saved five days ago, for the 20th.
    const overdue = (await post<{ item: { id: number } }>("/api/records", {
      kind: "commitment",
      text: "Pay the deposit by the 20th",
    })).item;

    now = "2026-12-23T07:00:00.000Z";
    const stuckJob = (await post<Started>("/api/jobs", jobInput("Slow research", 0))).job;
    jobs.start(stuckJob.id);

    now = "2026-12-23T08:00:00.000Z";
    const earlyApproval = await post<Started>("/api/jobs", jobInput("Pay the printer", 100));

    now = "2026-12-23T08:30:00.000Z";
    const passed = (await post<Started>("/api/jobs", jobInput("Supplier search", 0))).job;
    jobs.start(passed.id);

    now = "2026-12-23T09:00:00.000Z";
    const lateApproval = await post<Started>("/api/jobs", jobInput("Book the venue", 200));

    now = "2026-12-23T09:05:00.000Z";
    const dueToday = (await post<{ item: { id: number } }>("/api/records", {
      kind: "commitment",
      text: "Send the invoice today",
    })).item;

    now = "2026-12-23T09:10:00.000Z";
    const nextWeek = (await post<{ item: { id: number } }>("/api/records", {
      kind: "commitment",
      text: "Book the MOT by the 30th",
    })).item;

    now = "2026-12-23T09:20:00.000Z";
    const quick = (await post<Started>("/api/jobs", jobInput("Quick check", 0))).job;
    jobs.start(quick.id);

    now = "2026-12-23T09:30:00.000Z";
    jobs.finish(passed.id, "passed", "Found three suppliers");

    now = "2026-12-23T09:40:00.000Z";
    const failed = (await post<Started>("/api/jobs", jobInput("Check prices", 0))).job;
    jobs.start(failed.id);
    now = "2026-12-23T09:50:00.000Z";
    jobs.finish(failed.id, "failed", "No suppliers found");

    now = "2026-12-23T10:00:00.000Z";
    const today = await get<Today>("/api/today");

    assert.deepEqual(today.approvals, [
      {
        id: earlyApproval.approvalId,
        jobTitle: "Pay the printer",
        amountPence: 100,
        expiresAt: "2026-12-24T08:00:00.000Z",
      },
      {
        id: lateApproval.approvalId,
        jobTitle: "Book the venue",
        amountPence: 200,
        expiresAt: "2026-12-24T09:00:00.000Z",
      },
    ]);
    assert.deepEqual(today.needsYou.map((j) => j.id), [lateApproval.job.id, earlyApproval.job.id]);

    assert.deepEqual(today.stuck, [
      { id: stuckJob.id, title: "Slow research", minutes: 180 },
    ]);
    assert.deepEqual(today.running.map((j) => j.id), [quick.id]);
    assert.ok(!today.running.some((j) => j.id === stuckJob.id));

    assert.deepEqual(today.failed, [
      { id: failed.id, title: "Check prices", endedAt: "2026-12-23T09:50:00.000Z" },
    ]);

    assert.deepEqual(today.commitments, [
      { id: overdue.id, text: "Pay the deposit by the 20th", due: "2026-12-20" },
      { id: dueToday.id, text: "Send the invoice today", due: "2026-12-23" },
      { id: nextWeek.id, text: "Book the MOT by the 30th", due: "2026-12-30" },
    ]);

    const listedJobIds = [
      ...today.needsYou,
      ...today.failed,
      ...today.running,
      ...today.stuck,
    ].map((j) => j.id);
    assert.equal(new Set(listedJobIds).size, listedJobIds.length, "no job is listed twice");

    const finished = await get<{ jobs: Job[] }>("/api/jobs?filter=finished");
    const done = finished.jobs.find((j) => j.id === passed.id);
    assert.ok(done, "the finished job is in the finished list");
    assert.equal(done.status, "passed");
    assert.equal(done.verdict, "Found three suppliers");

    const answer = await post<{ approval: { state: string } }>(
      `/api/approvals/${earlyApproval.approvalId}`,
      { answer: "approve" },
    );
    assert.equal(answer.approval.state, "approved");
    const undone = await post<{ undone: boolean }>(`/api/records/${dueToday.id}/undo`, {});
    assert.equal(undone.undone, true);

    const next = await get<Today>("/api/today");
    assert.deepEqual(next.approvals.map((a) => a.id), [lateApproval.approvalId]);
    assert.deepEqual(next.needsYou.map((j) => j.id), [lateApproval.job.id]);
    assert.deepEqual(next.commitments, [
      { id: overdue.id, text: "Pay the deposit by the 20th", due: "2026-12-20" },
      { id: nextWeek.id, text: "Book the MOT by the 30th", due: "2026-12-30" },
    ]);
  } finally {
    await s.close();
    t.done();
  }
});

test("return: failed jobs newest ended first, stuck jobs longest first only past ninety minutes, and running jobs newest created first", async () => {
  const t = tmp();
  let now = "2026-12-23T08:00:00.000Z";
  const s = await startServer({ dataDir: t.data, port: 0, now: () => now });
  try {
    const cookie = await signIn(s.url, t.data);
    const jobs = new JobStore(s.store.db, () => now);
    const get = async <T>(path: string): Promise<T> => {
      const r = await fetch(`${s.url}${path}`, { headers: { cookie } });
      assert.equal(r.status, 200, path);
      return (await r.json()) as T;
    };
    const post = async <T>(path: string, body: object): Promise<T> => {
      const r = await fetch(`${s.url}${path}`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify(body),
      });
      assert.equal(r.status, 201, path);
      return (await r.json()) as T;
    };

    const olderFailed = (await post<Started>("/api/jobs", jobInput("Older failure", 0))).job;
    jobs.start(olderFailed.id);
    now = "2026-12-23T08:30:00.000Z";
    jobs.finish(olderFailed.id, "failed", "No answer");

    now = "2026-12-23T09:00:00.000Z";
    const newerFailed = (await post<Started>("/api/jobs", jobInput("Newer failure", 0))).job;
    jobs.start(newerFailed.id);
    const newestRunning = (await post<Started>("/api/jobs", jobInput("Newest run", 0))).job;
    jobs.start(newestRunning.id);

    now = "2026-12-23T09:30:00.000Z";
    const newerRunning = (await post<Started>("/api/jobs", jobInput("Newer run", 0))).job;
    jobs.start(newerRunning.id);

    now = "2026-12-23T09:45:00.000Z";
    jobs.finish(newerFailed.id, "failed", "Timed out");

    now = "2026-12-23T10:00:00.000Z";
    const today = await get<Today>("/api/today");

    assert.deepEqual(today.failed.map((j) => j.id), [newerFailed.id, olderFailed.id]);
    assert.deepEqual(today.stuck, []);
    assert.deepEqual(today.running.map((j) => j.id), [
      newerRunning.id,
      newestRunning.id,
    ]);

    // Start two jobs older than ninety minutes at read time, oldest first, and one exactly at ninety minutes.
    now = "2026-12-23T07:00:00.000Z";
    const oldestStuck = (await post<Started>("/api/jobs", jobInput("Oldest stuck", 0))).job;
    jobs.start(oldestStuck.id);
    now = "2026-12-23T07:30:00.000Z";
    const newerStuck = (await post<Started>("/api/jobs", jobInput("Newer stuck", 0))).job;
    jobs.start(newerStuck.id);
    now = "2026-12-23T08:30:00.000Z";
    const exactlyNinety = (await post<Started>("/api/jobs", jobInput("No longer than expected", 0))).job;
    jobs.start(exactlyNinety.id);
    now = "2026-12-23T10:00:00.000Z";

    const ordered = await get<Today>("/api/today");
    assert.deepEqual(ordered.stuck, [
      { id: oldestStuck.id, title: "Oldest stuck", minutes: 180 },
      { id: newerStuck.id, title: "Newer stuck", minutes: 150 },
    ]);
    assert.ok(!ordered.running.some((j) => j.id === oldestStuck.id || j.id === newerStuck.id));
    assert.ok(ordered.running.some((j) => j.id === exactlyNinety.id));
  } finally {
    await s.close();
    t.done();
  }
});

test("return: Today keeps at most ten current promises, newest saved first then earliest due first", async () => {
  const t = tmp();
  let now = Date.parse("2026-12-23T09:00:00.000Z");
  const s = await startServer({ dataDir: t.data, port: 0, now: () => new Date(now).toISOString() });
  try {
    const cookie = await signIn(s.url, t.data);
    const post = async <T>(path: string, body: object): Promise<T> => {
      const r = await fetch(`${s.url}${path}`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify(body),
      });
      assert.equal(r.status, 201, path);
      return (await r.json()) as T;
    };
    const ids: number[] = [];
    for (let i = 0; i < 12; i += 1) {
      now += 60_000;
      ids.push((await post<{ item: { id: number } }>("/api/records", {
        kind: "commitment",
        text: `Promise ${i + 1}`,
      })).item.id);
    }

    const r = await fetch(`${s.url}/api/today`, { headers: { cookie } });
    assert.equal(r.status, 200);
    const today = (await r.json()) as Today;

    assert.equal(today.commitments.length, 10);
    assert.deepEqual(today.commitments.map((c) => c.id), ids.slice(2).reverse());
    assert.ok(today.commitments.every((c) => c.due === null));
  } finally {
    await s.close();
    t.done();
  }
});

test("return: an empty record gives empty Today lists, not an error", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const trial = await fetch(`${s.url}/api/today`);
    assert.equal(trial.status, 401);

    const cookie = await signIn(s.url, t.data);
    const r = await fetch(`${s.url}/api/today`, { headers: { cookie } });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), {
      approvals: [],
      needsYou: [],
      failed: [],
      running: [],
      stuck: [],
      commitments: [],
      zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
  } finally {
    await s.close();
    t.done();
  }
});
