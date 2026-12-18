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

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
// Built at run time so no secret-looking value sits in the file.
const token = "agk_" + "x".repeat(32);

type FakeJob = {
  jobId: string;
  state: "running" | "passed" | "failed" | "stopped";
  lastStep: string | null;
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
  const redirects: { jobId: string; text: string }[] = [];

  const server = createServer((req, res) => {
    void (async () => {
      const method = req.method ?? "GET";
      const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (req.headers.authorization !== `Bearer ${expected}`) {
        reply(res, 401, { error: "unauthorized" });
        return;
      }

      if (method === "POST" && pathname === "/v1/jobs") {
        const body = JSON.parse(await readBody(req)) as { manifest?: { jobId?: unknown } };
        const jobId = String(body.manifest?.jobId ?? "");
        fakeJobs.set(jobId, { jobId, state: "running", lastStep: "reading the files" });
        reply(res, 202, { jobId });
        return;
      }

      const redirectMatch = /^\/v1\/jobs\/([^/]+)\/redirect$/.exec(pathname);
      if (method === "POST" && redirectMatch) {
        const jobId = decodeURIComponent(redirectMatch[1]);
        const body = JSON.parse(await readBody(req)) as { text?: unknown };
        redirects.push({ jobId, text: String(body.text ?? "") });
        reply(res, 202, { jobId });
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
          endedAt: null,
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
    redirects,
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
  return mkdtempSync(join(tmpdir(), "agnti-jobs-redirect-api-"));
}

function writeTokenFile(dir: string): string {
  const path = join(dir, "helper-token");
  writeFileSync(path, `${token}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
  return path;
}

function linkSettingsFor(url: string, helperTokenPath: string): LinkSettings {
  return {
    baseUrl: url,
    helperTokenPath,
    everyMs: 20,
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

async function startJob(url: string, cookie: string): Promise<{ id: string; status: string }> {
  const started = await fetch(`${url}/api/jobs`, {
    method: "POST",
    headers: { ...H, cookie },
    body: JSON.stringify({
      title: "Research suppliers",
      lane: "research",
      ask: "Find three suppliers for the packaging.",
      budgetPence: 0,
    }),
  });
  assert.equal(started.status, 201);
  const body = (await started.json()) as { job: { id: string; status: string } };
  return { id: body.job.id, status: body.job.status };
}

async function getJob(url: string, cookie: string, id: string) {
  const r = await fetch(`${url}/api/jobs/${encodeURIComponent(id)}`, { headers: { cookie } });
  assert.equal(r.status, 200);
  return ((await r.json()) as { job: { status: string; lastStep: string | null } }).job;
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

test("redirecting a running job sends the prompt to the helper and answers 202", async () => {
  const dir = tempDir();
  const helper = await startFakeHelper(token);
  const captured = captureConsole();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({
      dataDir: join(dir, "data"),
      port: 0,
      link: linkSettingsFor(helper.url, writeTokenFile(dir)),
    });
    const cookie = await signIn(server.url, join(dir, "data"));
    const { id, status } = await startJob(server.url, cookie);
    assert.equal(status, "queued");

    await waitFor(
      async () => {
        const job = await getJob(server!.url, cookie, id);
        return job.status === "running" && job.lastStep === "reading the files" ? job : null;
      },
      4000,
      "the job to be running",
    );

    const instruction = "Check the tests instead.";
    const redirected = await fetch(`${server.url}/api/jobs/${encodeURIComponent(id)}/redirect`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ instruction }),
    });
    assert.equal(redirected.status, 202);

    assert.equal(helper.redirects.length, 1);
    assert.equal(helper.redirects[0].jobId, id);
    assert.equal(
      helper.redirects[0].text,
      "New instruction from the owner. Stop what you are doing and do this instead:\n\n" +
        "Check the tests instead.\n\n(You were at: reading the files)",
    );
    assert.ok(captured.lines.every((line) => !line.includes(instruction)));
  } finally {
    if (server) await server.close();
    captured.restore();
    await helper.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("redirecting a job that is not running answers 409", async () => {
  const dir = tempDir();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({ dataDir: join(dir, "data"), port: 0 });
    const cookie = await signIn(server.url, join(dir, "data"));
    const { id, status } = await startJob(server.url, cookie);
    assert.equal(status, "queued");

    const redirected = await fetch(`${server.url}/api/jobs/${encodeURIComponent(id)}/redirect`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ instruction: "Check the tests instead." }),
    });
    assert.equal(redirected.status, 409);
    assert.equal(
      ((await redirected.json()) as { error: string }).error,
      "only a running job can take a new instruction",
    );
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("redirecting a running job with no link answers 503", async () => {
  const dir = tempDir();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({ dataDir: join(dir, "data"), port: 0 });
    const cookie = await signIn(server.url, join(dir, "data"));
    const { id } = await startJob(server.url, cookie);
    new JobStore(server.store.db).start(id);

    const redirected = await fetch(`${server.url}/api/jobs/${encodeURIComponent(id)}/redirect`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ instruction: "Check the tests instead." }),
    });
    assert.equal(redirected.status, 503);
    assert.equal(
      ((await redirected.json()) as { error: string }).error,
      "the workshop link is off",
    );
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("redirecting with an empty instruction answers 400", async () => {
  const dir = tempDir();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({ dataDir: join(dir, "data"), port: 0 });
    const cookie = await signIn(server.url, join(dir, "data"));
    const { id } = await startJob(server.url, cookie);
    new JobStore(server.store.db).start(id);

    const redirected = await fetch(`${server.url}/api/jobs/${encodeURIComponent(id)}/redirect`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ instruction: "   " }),
    });
    assert.equal(redirected.status, 400);
    assert.equal(
      ((await redirected.json()) as { error: string }).error,
      "Write what the job should do instead.",
    );
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("redirecting needs a signed-in owner and the app header", async () => {
  const dir = tempDir();
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({ dataDir: join(dir, "data"), port: 0 });
    const body = JSON.stringify({ instruction: "Check the tests instead." });

    const signedOut = await fetch(`${server.url}/api/jobs/job-1/redirect`, {
      method: "POST",
      headers: H,
      body,
    });
    assert.equal(signedOut.status, 401);

    const cookie = await signIn(server.url, join(dir, "data"));
    const noHeader = await fetch(`${server.url}/api/jobs/job-1/redirect`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie },
      body,
    });
    assert.equal(noHeader.status, 403);
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
