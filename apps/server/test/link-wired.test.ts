import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { LinkSettings } from "../src/jobs/link.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
const outputText = "the job output stays private";
// Built at run time so no secret-looking value sits in the file.
const token = "agk_" + "x".repeat(32);

type FakeJob = {
  jobId: string;
  state: "running" | "passed" | "failed" | "stopped";
  lastStep: string | null;
  result: { verdict: string; reasons: string[]; output: string; pence: number } | null;
};

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(""));
  });
}

function reply(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function startFakeHelper(expected: string) {
  const fakeJobs = new Map<string, FakeJob>();
  const requests: string[] = [];
  const started: { jobId: string; prompt: string; manifest: unknown }[] = [];

  const server = createServer((req, res) => {
    void (async () => {
      const method = req.method ?? "GET";
      const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      requests.push(`${method} ${pathname}`);
      if (req.headers.authorization !== `Bearer ${expected}`) {
        reply(res, 401, { error: "unauthorized" });
        return;
      }

      if (method === "POST" && pathname === "/v1/jobs") {
        const body = JSON.parse(await readBody(req)) as { manifest?: { jobId?: unknown }; prompt?: unknown };
        const jobId = String(body.manifest?.jobId ?? "");
        const prompt = String(body.prompt ?? "");
        started.push({ jobId, prompt, manifest: body.manifest });
        fakeJobs.set(jobId, {
          jobId,
          state: "passed",
          lastStep: "checked",
          result: { verdict: "passed", reasons: ["done"], output: outputText, pence: 12 },
        });
        reply(res, 202, { jobId });
        return;
      }

      const resultMatch = /^\/v1\/jobs\/([^/]+)\/result$/.exec(pathname);
      if (method === "GET" && resultMatch) {
        const job = fakeJobs.get(decodeURIComponent(resultMatch[1]));
        if (!job) {
          reply(res, 404, { error: "unknown job" });
          return;
        }
        if (job.state === "running" || !job.result) {
          reply(res, 409, { error: "job still running" });
          return;
        }
        reply(res, 200, job.result);
        return;
      }

      const stopMatch = /^\/v1\/jobs\/([^/]+)\/stop$/.exec(pathname);
      if (method === "POST" && stopMatch) {
        const job = fakeJobs.get(decodeURIComponent(stopMatch[1]));
        if (!job) {
          reply(res, 404, { error: "unknown job" });
          return;
        }
        job.state = "stopped";
        job.result = null;
        reply(res, 202, { jobId: job.jobId });
        return;
      }

      const jobMatch = /^\/v1\/jobs\/([^/]+)$/.exec(pathname);
      if (method === "GET" && jobMatch) {
        const job = fakeJobs.get(decodeURIComponent(jobMatch[1]));
        if (!job) {
          reply(res, 404, { error: "unknown job" });
          return;
        }
        reply(res, 200, {
          jobId: job.jobId,
          state: job.state,
          lastStep: job.lastStep,
          startedAt: "2026-01-01T09:00:00.000Z",
          endedAt: job.state === "running" ? null : "2026-01-01T09:00:01.000Z",
        });
        return;
      }

      reply(res, 404, { error: "no such route" });
    })();
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    started,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

function captureConsole() {
  const lines: string[] = [];
  const log = console.log;
  const error = console.error;
  console.log = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  console.error = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  return {
    lines,
    restore() {
      console.log = log;
      console.error = error;
    },
  };
}

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "agnti-link-wired-"));
}

function writeTokenFile(dir: string, mode: number): string {
  const path = join(dir, "helper-token");
  writeFileSync(path, `${token}\n`, { mode });
  chmodSync(path, mode);
  return path;
}

function linkSettingsFor(url: string, helperTokenPath: string, everyMs: number): LinkSettings {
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

async function startAndApprove(url: string, cookie: string, ask: string): Promise<string> {
  const started = await fetch(`${url}/api/jobs`, {
    method: "POST",
    headers: { ...H, cookie },
    body: JSON.stringify({ title: "Research suppliers", lane: "research", ask, budgetPence: 120 }),
  });
  assert.equal(started.status, 201);
  const body = (await started.json()) as { job: { id: string }; approvalId: string | null };
  assert.ok(body.approvalId);
  const approved = await fetch(`${url}/api/approvals/${encodeURIComponent(body.approvalId)}`, {
    method: "POST",
    headers: { ...H, cookie },
    body: JSON.stringify({ answer: "approve" }),
  });
  assert.equal(approved.status, 200);
  return body.job.id;
}

async function getJob(url: string, cookie: string, id: string) {
  const r = await fetch(`${url}/api/jobs/${encodeURIComponent(id)}`, { headers: { cookie } });
  assert.equal(r.status, 200);
  return ((await r.json()) as {
    job: { status: string; spentPence: number; verdict: string | null };
  }).job;
}

async function waitFor<T>(read: () => Promise<T | null>, ms: number, what: string): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value !== null) return value;
    if (Date.now() >= end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

test("a job started and approved is sent to the fake helper and finishes passed with its spend", async () => {
  const dir = tempDir();
  const helper = await startFakeHelper(token);
  const captured = captureConsole();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    const tokenPath = writeTokenFile(dir, 0o600);
    server = await startServer({
      dataDir: join(dir, "data"),
      port: 0,
      link: linkSettingsFor(helper.url, tokenPath, 20),
    });
    const cookie = await signIn(server.url, join(dir, "data"));
    const ask = "Find three suppliers for the packaging.";
    const id = await startAndApprove(server.url, cookie, ask);

    const finished = await waitFor(
      async () => {
        const job = await getJob(server!.url, cookie, id);
        return job.status === "passed" ? job : null;
      },
      4000,
      "the job to pass through the helper",
    );

    assert.equal(finished.status, "passed");
    assert.equal(finished.spentPence, 12);
    assert.equal(finished.verdict, "done");
    assert.equal(helper.started.length, 1);
    assert.equal(helper.started[0].jobId, id);
    assert.ok(helper.started[0].prompt.includes(ask));
    assert.deepEqual(helper.requests, [
      "POST /v1/jobs",
      `GET /v1/jobs/${id}`,
      `GET /v1/jobs/${id}/result`,
    ]);

    const tickLines = captured.lines.filter((line) => line.startsWith("link: "));
    assert.ok(tickLines.some((line) => line.includes(`${id}: started`)));
    assert.ok(tickLines.some((line) => line.includes(`${id}: passed`)));
    assert.ok(captured.lines.every((line) => !line.includes(ask)));
    assert.ok(captured.lines.every((line) => !line.includes(outputText)));
  } finally {
    if (server) await server.close();
    captured.restore();
    await helper.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("with no link, an approved job is not sent anywhere", async () => {
  const dir = tempDir();
  const helper = await startFakeHelper(token);
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({ dataDir: join(dir, "data"), port: 0 });
    const cookie = await signIn(server.url, join(dir, "data"));
    const id = await startAndApprove(server.url, cookie, "Find three suppliers for the packaging.");

    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(helper.requests.length, 0);
    const job = await getJob(server.url, cookie, id);
    assert.equal(job.status, "queued");
  } finally {
    if (server) await server.close();
    await helper.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a bad token file logs helper link off and the server still answers", async () => {
  const dir = tempDir();
  const helper = await startFakeHelper(token);
  const captured = captureConsole();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    const tokenPath = writeTokenFile(dir, 0o644);
    server = await startServer({
      dataDir: join(dir, "data"),
      port: 0,
      link: linkSettingsFor(helper.url, tokenPath, 20),
    });

    const health = await fetch(`${server.url}/api/health`);
    assert.equal(health.status, 200);
    const offLines = captured.lines.filter((line) => line.startsWith("helper link off: "));
    assert.equal(offLines.length, 1);
    assert.match(offLines[0], /group or other permissions/);

    const cookie = await signIn(server.url, join(dir, "data"));
    await startAndApprove(server.url, cookie, "Find three suppliers for the packaging.");
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(helper.requests.length, 0);
  } finally {
    if (server) await server.close();
    captured.restore();
    await helper.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
