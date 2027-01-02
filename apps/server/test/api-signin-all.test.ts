import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DatabaseSync } from "node:sqlite";
import { startServer } from "../src/index.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };

function tmp() {
  const root = mkdtempSync(join(tmpdir(), "agnti-api-signin-all-"));
  return { data: join(root, "data"), done: () => rmSync(root, { recursive: true, force: true }) };
}

// Every protected API route and method the server answers. Keep this table in step
// with the routes in apps/server/src.
const ROUTES: { method: string; path: string; body?: unknown }[] = [
  { method: "GET", path: "/api/notify" },
  { method: "PUT", path: "/api/notify", body: { endpoint: "https://push.example/a" } },
  { method: "DELETE", path: "/api/notify" },
  { method: "POST", path: "/api/notify/test" },
  { method: "GET", path: "/api/about" },
  { method: "GET", path: "/api/system" },
  { method: "GET", path: "/api/system/diagnostics" },
  { method: "GET", path: "/api/system/requests" },
  { method: "POST", path: "/api/download", body: { confidential: true } },
  { method: "PUT", path: "/api/system/settings/AGNTI_MODEL", body: { value: "x" } },
  { method: "DELETE", path: "/api/system/settings/AGNTI_MODEL" },
  { method: "GET", path: "/api/ais" },
  { method: "POST", path: "/api/ais", body: { address: "https://ai.example", key: "x" } },
  { method: "PUT", path: "/api/ais/chat", body: { id: "local" } },
  { method: "GET", path: "/api/ais/key-aaaaaaaaaa/models" },
  { method: "PUT", path: "/api/ais/key-aaaaaaaaaa", body: { notes: true } },
  { method: "POST", path: "/api/ais/key-aaaaaaaaaa/try" },
  { method: "POST", path: "/api/ais/tool:northlight/sign-in" },
  { method: "GET", path: "/api/ais/local/models" },
  { method: "POST", path: "/api/ais/local/fetch", body: { model: "x" } },
  { method: "DELETE", path: "/api/ais/local/fetch" },
  { method: "PUT", path: "/api/ais/tool:northlight/sign-in", body: { code: "x" } },
  { method: "DELETE", path: "/api/ais/tool:northlight/sign-in" },
  { method: "POST", path: "/api/ais/tool:northlight/sign-out" },
  { method: "POST", path: "/api/ais/tool:northlight/install" },
  { method: "DELETE", path: "/api/ais/key-aaaaaaaaaa" },
  { method: "GET", path: "/api/packs" },
  { method: "POST", path: "/api/sample" },
  { method: "POST", path: "/api/sample/take-out" },
  { method: "POST", path: "/api/bring-in/check", body: { files: [{ name: "a.md", text: "- not read" }] } },
  { method: "POST", path: "/api/bring-in/look", body: { files: [{ name: "a.md", text: "- not read" }] } },
  { method: "POST", path: "/api/bring-in/place", body: { ai: "local", projects: [], notes: [{ text: "not read", heading: null, file: "a" }] } },
  { method: "POST", path: "/api/bring-in", body: { files: [{ name: "a.md", text: "- not saved" }], projectName: "A", life: "work", confidential: false } },
  { method: "GET", path: "/api/chat" },
  { method: "GET", path: "/api/chat/suggestions" },
  { method: "GET", path: "/api/chat/picked?mail=aaaaaaaaaaaaaaaaaaaaaa" },
  { method: "POST", path: "/api/chat", body: { message: "hello" } },
  { method: "POST", path: "/api/chat/stop", body: { conversationId: "a" } },
  { method: "GET", path: "/api/chats" },
  { method: "GET", path: "/api/chats?q=x" },
  { method: "GET", path: "/api/chats/a" },
  { method: "POST", path: "/api/chats/a/name", body: { title: "x" } },
  { method: "DELETE", path: "/api/chats/a" },
  { method: "GET", path: "/api/chats/a/files/1/1" },
  { method: "POST", path: "/api/feedback", body: { kind: "screen", note: "not saved" } },
  { method: "GET", path: "/api/feedback" },
  { method: "POST", path: "/api/feedback/1/close" },
  { method: "GET", path: "/api/jobs" },
  { method: "GET", path: "/api/spend" },
  { method: "POST", path: "/api/jobs", body: {} },
  { method: "GET", path: "/api/first-day" },
  { method: "GET", path: "/api/mcp/status" },
  { method: "PUT", path: "/api/mcp", body: { on: true } },
  { method: "GET", path: "/api/backups" },
  { method: "PUT", path: "/api/backups", body: { disk: null } },
  { method: "POST", path: "/api/backups/now", body: {} },
  { method: "GET", path: "/api/today" },
  { method: "GET", path: "/api/activity" },
  { method: "GET", path: "/api/brief" },
  { method: "GET", path: "/api/schedules" },
  { method: "POST", path: "/api/schedules", body: {} },
  { method: "POST", path: "/api/schedules/1/pause", body: {} },
  { method: "POST", path: "/api/schedules/1/end" },
  { method: "GET", path: "/api/rules" },
  { method: "GET", path: "/api/workers" },
  { method: "GET", path: "/api/factories" },
  { method: "GET", path: "/api/factory" },
  { method: "GET", path: "/api/factory?factory=alpha" },
  { method: "GET", path: "/api/factory/changes/T63-01" },
  { method: "GET", path: "/api/factory/changes/T63-01?factory=alpha" },
  { method: "GET", path: "/api/factory/changes" },
  { method: "GET", path: "/api/factory/changes?factory=alpha" },
  { method: "PUT", path: "/api/factory/changes/T63-01/mark", body: {} },
  { method: "PUT", path: "/api/factory/changes/T63-01/mark?factory=alpha", body: {} },
  { method: "GET", path: "/api/factory/tasks" },
  { method: "GET", path: "/api/factory/tasks?factory=alpha" },
  { method: "POST", path: "/api/factory/tasks", body: {} },
  { method: "POST", path: "/api/factory/tasks?factory=alpha", body: {} },
  { method: "POST", path: "/api/factory/tasks/T63-01/hold", body: {} },
  { method: "POST", path: "/api/factory/tasks/T63-01/hold?factory=alpha", body: {} },
  { method: "POST", path: "/api/factory/tasks/T63-01/release", body: {} },
  { method: "GET", path: "/api/approvals" },
  { method: "POST", path: "/api/session/device-code" },
  { method: "GET", path: "/api/building" },
  { method: "POST", path: "/api/building" },
  { method: "PUT", path: "/api/building/key" },
  { method: "GET", path: "/api/building/there" },
  { method: "DELETE", path: "/api/building/key" },
  { method: "PUT", path: "/api/building/code/1" },
  { method: "PUT", path: "/api/building/code/new" },
  { method: "DELETE", path: "/api/building/code/1" },
  { method: "GET", path: "/api/building/00000000-0000-4000-8000-000000000000" },
  { method: "POST", path: "/api/building/00000000-0000-4000-8000-000000000000/put-in" },
  { method: "GET", path: "/api/building/00000000-0000-4000-8000-000000000000/pages" },
  { method: "GET", path: "/api/calendar" },
  { method: "GET", path: "/api/calendar?days=14" },
  { method: "GET", path: "/api/calendar/aaaaaaaaaaaaaaaaaaaaaa" },
  { method: "GET", path: "/api/calendars" },
  { method: "POST", path: "/api/calendars", body: { address: "https://calendar.example/a.ics" } },
  { method: "PUT", path: "/api/calendars/cal-aaaaaaaaaa", body: { shared: true } },
  { method: "POST", path: "/api/calendars/cal-aaaaaaaaaa/read" },
  { method: "DELETE", path: "/api/calendars/cal-aaaaaaaaaa" },
  { method: "GET", path: "/api/recordings" },
  { method: "GET", path: "/api/recordings?find=drains" },
  { method: "POST", path: "/api/recordings", body: { confidential: false, language: "en", writeUp: true } },
  { method: "POST", path: "/api/recordings/speech", body: { language: "en" } },
  { method: "DELETE", path: "/api/recordings/speech" },
  { method: "GET", path: "/api/recordings/aaaaaaaaaaaaaaaaaaaaaa" },
  { method: "PUT", path: "/api/recordings/aaaaaaaaaaaaaaaaaaaaaa", body: { title: "A meeting" } },
  { method: "DELETE", path: "/api/recordings/aaaaaaaaaaaaaaaaaaaaaa" },
  { method: "POST", path: "/api/recordings/aaaaaaaaaaaaaaaaaaaaaa/sound?at=0" },
  { method: "DELETE", path: "/api/recordings/aaaaaaaaaaaaaaaaaaaaaa/sound" },
  { method: "POST", path: "/api/recordings/aaaaaaaaaaaaaaaaaaaaaa/end" },
  { method: "POST", path: "/api/recordings/aaaaaaaaaaaaaaaaaaaaaa/again", body: {} },
  { method: "POST", path: "/api/recordings/aaaaaaaaaaaaaaaaaaaaaa/write", body: {} },
  { method: "POST", path: "/api/recordings/aaaaaaaaaaaaaaaaaaaaaa/keep", body: { keep: [{ n: 0, text: "x" }] } },
  { method: "POST", path: "/api/recordings/aaaaaaaaaaaaaaaaaaaaaa/seen", body: {} },
  { method: "GET", path: "/api/mailboxes" },
  { method: "POST", path: "/api/mailboxes", body: { address: "sam@field.example" } },
  { method: "POST", path: "/api/mailboxes/find", body: { address: "sam@field.example" } },
  { method: "PUT", path: "/api/mailboxes/mbx-aaaaaaaaaa", body: { shared: true } },
  { method: "POST", path: "/api/mailboxes/mbx-aaaaaaaaaa/read" },
  { method: "DELETE", path: "/api/mailboxes/mbx-aaaaaaaaaa" },
  { method: "GET", path: "/api/mail" },
  { method: "GET", path: "/api/mail?most=5" },
  { method: "GET", path: "/api/mail/aaaaaaaaaaaaaaaaaaaaaa" },
  { method: "POST", path: "/api/mail/aaaaaaaaaaaaaaaaaaaaaa/away" },
  { method: "POST", path: "/api/mail/aaaaaaaaaaaaaaaaaaaaaa/back" },
  { method: "GET", path: "/api/use" },
  { method: "PUT", path: "/api/use" },
  { method: "GET", path: "/api/plans" },
  { method: "PUT", path: "/api/plans" },
  { method: "POST", path: "/api/plans/routes" },
  { method: "POST", path: "/api/plans/again" },
  { method: "POST", path: "/api/ais/local/proof" },
  { method: "PUT", path: "/api/ais/local/proof" },
  { method: "GET", path: "/api/work" },
  { method: "POST", path: "/api/work/do" },
  { method: "POST", path: "/api/work/move" },
  { method: "POST", path: "/api/work/hold" },
  { method: "POST", path: "/api/standing/1/change" },
  { method: "GET", path: "/api/compare" },
  { method: "POST", path: "/api/compare" },
  { method: "GET", path: "/api/compare/00aa11bb22cc33dd" },
  { method: "DELETE", path: "/api/compare/00aa11bb22cc33dd" },
  { method: "POST", path: "/api/compare/00aa11bb22cc33dd/pick" },
  { method: "GET", path: "/api/standing" },
  { method: "POST", path: "/api/standing" },
  { method: "GET", path: "/api/standing/from/chat-1/1" },
  { method: "POST", path: "/api/standing/1/run" },
  { method: "GET", path: "/api/across" },
  { method: "POST", path: "/api/across" },
  { method: "GET", path: "/api/projects/1/brief" },
  { method: "POST", path: "/api/projects/1/brief" },
  { method: "GET", path: "/api/passkeys" },
  { method: "DELETE", path: "/api/passkeys/abc" },
  { method: "POST", path: "/api/passkeys/options" },
  { method: "POST", path: "/api/passkeys", body: {} },
  { method: "POST", path: "/api/approvals/a1/passkey-options" },
  { method: "POST", path: "/api/approvals/a1/passkey", body: {} },
  { method: "POST", path: "/api/approvals/a1", body: { answer: "approve" } },
  { method: "POST", path: "/api/jobs/j1/redirect", body: { instruction: "carry on" } },
  { method: "POST", path: "/api/jobs/j1/stop" },
  { method: "GET", path: "/api/jobs/j1" },
  { method: "GET", path: "/api/projects" },
  { method: "POST", path: "/api/projects", body: { name: "Example" } },
  { method: "GET", path: "/api/projects/1" },
  { method: "GET", path: "/api/projects/1/items" },
  { method: "GET", path: "/api/search?q=x" },
  { method: "GET", path: "/api/context?q=x" },
  { method: "POST", path: "/api/records", body: { kind: "note", text: "not saved" } },
  { method: "GET", path: "/api/records/1" },
  { method: "GET", path: "/api/records/1/history" },
  { method: "POST", path: "/api/records/1/undo" },
  { method: "POST", path: "/api/records/1/replace", body: { text: "corrected words" } },
  { method: "POST", path: "/api/records/1/checked" },
  { method: "POST", path: "/api/records/1/done", body: {} },
  { method: "POST", path: "/api/records/1/due", body: {} },
];

// Routes that are meant to answer without a session: the health check and signing in.
const SIGN_IN_FREE = ["/api/health", "/api/session", "/api/session/passkey-options", "/api/session/passkey"];

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

function pathnameOf(path: string): string {
  const cut = path.indexOf("?");
  return cut === -1 ? path : path.slice(0, cut);
}

test("the route table names every route of the server that needs sign-in", () => {
  const listed = [...new Set(ROUTES.map((route) => pathnameOf(route.path)))], missing: string[] = [];
  let exact = 0, shaped = 0;
  for (const file of readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"))) {
    const source = readFileSync(join(SRC, file), "utf8");
    for (const [, route] of source.matchAll(/path === "(\/api\/[^"]+)"/g)) {
      exact++;
      if (!SIGN_IN_FREE.includes(route!) && !listed.includes(route!)) missing.push(`${route} in ${file}`);
    }
    // A pattern, wherever it stands: path.match(/^\/api\/…$/) or /^\/api\/…$/.exec(path).
    for (const [, text] of source.matchAll(/\/(\^\\\/api\\\/(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[\n])*)\//g)) {
      shaped++;
      if (!listed.some((route) => new RegExp(text!).test(route))) missing.push(`${text!.replace(/\\\//g, "/")} in ${file}`);
    }
  }
  assert.ok(exact > 50 && shaped > 20, `the routes were found: ${exact} and ${shaped}`);
  assert.deepEqual(missing, [], `routes missing from the sign-in list: ${missing.join(", ")}`);
});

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
