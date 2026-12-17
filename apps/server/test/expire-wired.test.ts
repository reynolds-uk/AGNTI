import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-expire-wired-"));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

test("the server expires a late approval and stops its job", async () => {
  const t = tmp();
  let nowIso = "2026-12-16T09:00:00.000Z";
  const s = await startServer({ dataDir: t.data, port: 0, now: () => nowIso });
  try {
    const cookie = await signIn(s.url, t.data);
    const started = await fetch(`${s.url}/api/jobs`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({
        title: "Research suppliers",
        lane: "research",
        ask: "Find three suppliers for the packaging.",
        budgetPence: 150,
      }),
    });
    assert.equal(started.status, 201);
    const body = (await started.json()) as { job: { id: string }; approvalId: string | null };
    assert.ok(body.approvalId);

    nowIso = "2026-12-17T09:00:01.000Z";
    assert.deepEqual(s.expireNow(), [body.approvalId]);

    const approvals = await fetch(`${s.url}/api/approvals`, { headers: { cookie } });
    assert.equal(approvals.status, 200);
    assert.deepEqual(((await approvals.json()) as { approvals: unknown[] }).approvals, []);

    const finished = await fetch(`${s.url}/api/jobs?filter=finished`, { headers: { cookie } });
    assert.equal(finished.status, 200);
    const { jobs } = (await finished.json()) as { jobs: { id: string; status: string; verdict: string | null }[] };
    const job = jobs.find((j) => j.id === body.job.id);
    assert.ok(job, "the job is listed as finished");
    assert.equal(job.status, "stopped");
    assert.equal(job.verdict, "Not approved in time");
  } finally {
    await s.close();
    t.done();
  }
});
