import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-api-signin-all-"));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

// Every protected API route and method the server answers. Keep this table in step
// with the routes in apps/server/src/http/server.ts.
const ROUTES: { method: string; path: string; body?: unknown }[] = [
  { method: "GET", path: "/api/chat" },
  { method: "POST", path: "/api/chat", body: { message: "hello" } },
  { method: "GET", path: "/api/jobs" },
  { method: "POST", path: "/api/jobs", body: {} },
  { method: "GET", path: "/api/jobs/j1" },
  { method: "POST", path: "/api/jobs/j1/stop" },
  { method: "POST", path: "/api/jobs/j1/redirect", body: { instruction: "carry on" } },
  { method: "GET", path: "/api/approvals" },
  { method: "POST", path: "/api/approvals/a1", body: { answer: "approve" } },
  { method: "POST", path: "/api/approvals/a1/passkey-options" },
  { method: "POST", path: "/api/approvals/a1/passkey", body: {} },
  { method: "GET", path: "/api/projects" },
  { method: "POST", path: "/api/projects", body: { name: "Example" } },
  { method: "GET", path: "/api/search?q=x" },
  { method: "GET", path: "/api/context?q=x" },
  { method: "POST", path: "/api/records", body: { kind: "note", text: "not saved" } },
  { method: "GET", path: "/api/records/1" },
  { method: "GET", path: "/api/records/1/history" },
  { method: "POST", path: "/api/records/1/undo" },
  { method: "GET", path: "/api/packs" },
  { method: "POST", path: "/api/passkeys/options" },
  { method: "POST", path: "/api/passkeys", body: {} },
  { method: "GET", path: "/api/feedback" },
  { method: "POST", path: "/api/feedback", body: { kind: "screen", note: "not saved" } },
  { method: "GET", path: "/api/today" },
  { method: "GET", path: "/api/brief" },
  { method: "GET", path: "/api/schedules" },
  { method: "POST", path: "/api/schedules", body: {} },
  { method: "POST", path: "/api/schedules/1/pause", body: {} },
  { method: "POST", path: "/api/schedules/1/end" },
  { method: "GET", path: "/api/rules" },
  { method: "GET", path: "/api/workers" },
  { method: "GET", path: "/api/system/requests" },
];

const TABLES = ["projects", "sources", "records", "jobs", "approvals", "passkeys", "feedback", "schedules", "job_steps"] as const;

function snapshot(db: DatabaseSync): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const table of TABLES) {
    const row = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
    counts[table] = Number(row.n);
  }
  return counts;
}

test("every API route needs sign-in, and only health answers without one", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    assert.equal((await fetch(`${s.url}/api/health`)).status, 200);

    const before = snapshot(s.store.db);
    for (const route of ROUTES) {
      const labels = `${route.method} ${route.path}`;
      const isPost = route.method !== "GET";
      const res = await fetch(`${s.url}${route.path}`, {
        method: route.method,
        headers: isPost ? { ...H, Origin: s.url } : undefined,
        body: isPost ? JSON.stringify(route.body ?? {}) : undefined,
      });
      assert.equal(res.status, 401, `${labels} answered without a session`);
    }

    assert.deepEqual(snapshot(s.store.db), before, "a request without a session saved something");
  } finally {
    await s.close();
    t.done();
  }
});
