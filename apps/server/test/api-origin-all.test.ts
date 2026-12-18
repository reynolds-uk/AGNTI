import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-api-origin-all-"));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

const code = (data: string) => readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();

async function signIn(url: string, data: string): Promise<string> {
  const r = await fetch(`${url}/api/session`, { method: "POST", headers: H, body: JSON.stringify({ code: code(data) }) });
  assert.equal(r.status, 200);
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}

const POST_ROUTES = [
  "/api/session",
  "/api/chat",
  "/api/feedback",
  "/api/jobs",
  "/api/schedules",
  "/api/schedules/s1/pause",
  "/api/schedules/s1/end",
  "/api/passkeys/options",
  "/api/passkeys",
  "/api/approvals/a1/passkey-options",
  "/api/approvals/a1/passkey",
  "/api/approvals/a1",
  "/api/jobs/j1/redirect",
  "/api/jobs/j1/stop",
  "/api/projects",
  "/api/records",
  "/api/records/1/undo",
];

test("every POST route needs the app's header and origin, and saves nothing otherwise", async () => {
  const t = tmp();
  const s = await startServer({ dataDir: t.data, port: 0 });
  try {
    const cookie = await signIn(s.url, t.data);
    const count = (table: string) =>
      (s.store.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    const beforeJobs = count("jobs");
    const beforeSchedules = count("schedules");
    const body = JSON.stringify({});

    for (const path of POST_ROUTES) {
      const noHeader = await fetch(`${s.url}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body,
      });
      assert.equal(noHeader.status, 403, `${path} without the app header`);

      const foreign = await fetch(`${s.url}${path}`, {
        method: "POST",
        headers: { ...H, cookie, Origin: "https://elsewhere.example" },
        body,
      });
      assert.equal(foreign.status, 403, `${path} from another origin`);
    }

    assert.equal(count("jobs"), beforeJobs, "jobs table is unchanged");
    assert.equal(count("schedules"), beforeSchedules, "schedules table is unchanged");
  } finally {
    await s.close();
    t.done();
  }
});
