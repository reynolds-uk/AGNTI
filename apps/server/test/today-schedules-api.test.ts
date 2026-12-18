import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-today-schedules-api-"));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

test("today, brief, schedules, rules and job detail need a signed-in owner", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const routes: { method: string; path: string; body?: object }[] = [
      { method: "GET", path: "/api/jobs/job-1" },
      { method: "GET", path: "/api/today" },
      { method: "GET", path: "/api/brief" },
      { method: "GET", path: "/api/schedules" },
      { method: "POST", path: "/api/schedules", body: {} },
      { method: "POST", path: "/api/schedules/1/pause", body: { paused: true } },
      { method: "POST", path: "/api/schedules/1/end", body: {} },
      { method: "GET", path: "/api/rules" },
    ];
    for (const route of routes) {
      const r = await fetch(`${s.url}${route.path}`, {
        method: route.method,
        headers: H,
        body: route.body ? JSON.stringify(route.body) : undefined,
      });
      assert.equal(r.status, 401, `${route.method} ${route.path}`);
    }
  } finally {
    await s.close();
    t.done();
  }
});

test("the routes return their handler bodies", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const cookie = await signIn(s.url, t.data);
    const headers = { ...H, cookie };

    const created = await fetch(`${s.url}/api/jobs`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: "Check the garden",
        lane: "research",
        ask: "Check the garden room.",
        budgetPence: 0,
      }),
    });
    assert.equal(created.status, 201);
    const createdBody = (await created.json()) as { job: { id: string } };

    const detail = await fetch(`${s.url}/api/jobs/${createdBody.job.id}`, { headers });
    assert.equal(detail.status, 200);
    const detailBody = (await detail.json()) as {
      job: { id: string };
      approvals: unknown[];
      steps: unknown[];
    };
    assert.equal(detailBody.job.id, createdBody.job.id);
    assert.deepEqual(detailBody.approvals, []);
    assert.deepEqual(detailBody.steps, []);

    const today = await fetch(`${s.url}/api/today`, { headers });
    assert.equal(today.status, 200);
    const todayResult = (await today.json()) as { approvals: unknown[] };
    assert.deepEqual(todayResult.approvals, []);

    const brief = await fetch(`${s.url}/api/brief`, { headers });
    assert.equal(brief.status, 200);
    const briefResult = (await brief.json()) as { headline: string; madeAt: string };
    assert.equal(typeof briefResult.headline, "string");
    assert.equal(typeof briefResult.madeAt, "string");

    const list = await fetch(`${s.url}/api/schedules`, { headers });
    assert.equal(list.status, 200);
    assert.deepEqual(((await list.json()) as { schedules: unknown[] }).schedules, []);

    const input = {
      title: "Research the garden room",
      lane: "research",
      ask: "Find the latest garden room research.",
      budgetPence: 0,
      rule: "every 2h",
    };
    const added = await fetch(`${s.url}/api/schedules`, {
      method: "POST",
      headers,
      body: JSON.stringify(input),
    });
    assert.equal(added.status, 201);
    const addedBody = (await added.json()) as { schedule: { id: number; title: string } };
    assert.equal(addedBody.schedule.title, input.title);

    const paused = await fetch(`${s.url}/api/schedules/${addedBody.schedule.id}/pause`, {
      method: "POST",
      headers,
      body: JSON.stringify({ paused: true }),
    });
    assert.equal(paused.status, 200);
    assert.equal(((await paused.json()) as { schedule: { paused: boolean } }).schedule.paused, true);

    const ended = await fetch(`${s.url}/api/schedules/${addedBody.schedule.id}/end`, {
      method: "POST",
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(ended.status, 200);
    assert.ok(((await ended.json()) as { schedule: { endedAt: string | null } }).schedule.endedAt);

    const rules = await fetch(`${s.url}/api/rules`, { headers });
    assert.equal(rules.status, 200);
    const rulesResult = (await rules.json()) as { set: boolean; rules: unknown[]; errors: unknown[] };
    assert.equal(rulesResult.set, false);
    assert.deepEqual(rulesResult.rules, []);
    assert.deepEqual(rulesResult.errors, []);
  } finally {
    await s.close();
    t.done();
  }
});

test("with scheduleEveryMs, a due £0 schedule makes a queued job", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0, scheduleEveryMs: 50 });
  try {
    const cookie = await signIn(s.url, t.data);
    const headers = { ...H, cookie };

    const added = await fetch(`${s.url}/api/schedules`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: "Due garden check",
        lane: "build",
        ask: "Check the garden.",
        budgetPence: 0,
        rule: "every 1h",
      }),
    });
    assert.equal(added.status, 201);
    const addedBody = (await added.json()) as { schedule: { id: number } };
    s.store.db
      .prepare("UPDATE schedules SET next_run_at = ? WHERE id = ?")
      .run(new Date(Date.now() - 60_000).toISOString(), addedBody.schedule.id);

    const deadline = Date.now() + 500;
    let queued: { id: string; title: string; status: string } | null = null;
    while (Date.now() < deadline) {
      const r = await fetch(`${s.url}/api/jobs?filter=running`, { headers });
      assert.equal(r.status, 200);
      const body = (await r.json()) as { jobs: { id: string; title: string; status: string }[] };
      queued = body.jobs.find((j) => j.title === "Due garden check" && j.status === "queued") ?? null;
      if (queued) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.ok(queued, "expected a queued job for the due schedule");
  } finally {
    await s.close();
    t.done();
  }
});
