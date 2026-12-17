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
// Built at run time so no secret-looking value sits in the file.
const token = "agk_" + "x".repeat(32);

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "agnti-push-wired-"));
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

function validJob() {
  return {
    title: "Research suppliers",
    lane: "research",
    ask: "Find three suppliers for the packaging.",
    budgetPence: 150,
  };
}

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

async function startFakeHelper(mode: "passed" | "failed") {
  const server = createServer((req, res) => {
    void (async () => {
      const method = req.method ?? "GET";
      const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (req.headers.authorization !== `Bearer ${token}`) {
        reply(res, 401, { error: "unauthorized" });
        return;
      }
      if (method === "POST" && pathname === "/v1/jobs") {
        const body = JSON.parse(await readBody(req)) as { manifest?: { jobId?: unknown } };
        const jobId = String(body.manifest?.jobId ?? "");
        if (mode === "failed") {
          reply(res, 500, { error: "the workshop engine failed" });
          return;
        }
        reply(res, 202, { jobId });
        return;
      }
      const resultMatch = /^\/v1\/jobs\/([^/]+)\/result$/.exec(pathname);
      if (method === "GET" && resultMatch) {
        reply(res, 200, { verdict: "passed", reasons: ["done"], output: "private output", pence: 12 });
        return;
      }
      const jobMatch = /^\/v1\/jobs\/([^/]+)$/.exec(pathname);
      if (method === "GET" && jobMatch) {
        reply(res, 200, {
          jobId: decodeURIComponent(jobMatch[1]),
          state: mode === "failed" ? "failed" : "passed",
          lastStep: "checked",
          startedAt: "2026-01-01T09:00:00.000Z",
          endedAt: "2026-01-01T09:00:01.000Z",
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
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

function linkFor(url: string, helperTokenPath: string): LinkSettings {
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

async function waitFor<T>(read: () => Promise<T | null>, ms: number, what: string): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value !== null) return value;
    if (Date.now() >= end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

test("starting a job with a budget sends one approval notice", async () => {
  const dir = tempDir();
  const notices: string[] = [];
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({
      dataDir: join(dir, "data"),
      port: 0,
      push: { send: (what) => { notices.push(what); } },
    });
    const cookie = await signIn(server.url, join(dir, "data"));

    const paid = await fetch(`${server.url}/api/jobs`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify(validJob()),
    });
    assert.equal(paid.status, 201);
    const paidBody = (await paid.json()) as { approvalId: string | null };
    assert.ok(paidBody.approvalId);
    assert.deepEqual(notices, ["approval"]);

    const free = await fetch(`${server.url}/api/jobs`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify({ ...validJob(), budgetPence: 0 }),
    });
    assert.equal(free.status, 201);
    assert.equal(((await free.json()) as { approvalId: string | null }).approvalId, null);
    assert.deepEqual(notices, ["approval"]);
  } finally {
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a slow push does not hold up the request", async () => {
  const dir = tempDir();
  const notices: string[] = [];
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({
      dataDir: join(dir, "data"),
      port: 0,
      push: { send: (what) => { notices.push(what); return gate; } },
    });
    const cookie = await signIn(server.url, join(dir, "data"));
    const started = await fetch(`${server.url}/api/jobs`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify(validJob()),
    });
    assert.equal(started.status, 201);
    assert.deepEqual(notices, ["approval"]);
  } finally {
    release();
    if (server) await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("with no push option and no push address nothing is sent", async () => {
  const dir = tempDir();
  const previous = process.env.AGNTI_PUSH_URL;
  delete process.env.AGNTI_PUSH_URL;
  const originalFetch = globalThis.fetch;
  let sent = 0;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).startsWith("https://")) sent++;
    return originalFetch(input, init);
  }) as typeof fetch;
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({ dataDir: join(dir, "data"), port: 0 });
    const cookie = await signIn(server.url, join(dir, "data"));
    const started = await fetch(`${server.url}/api/jobs`, {
      method: "POST",
      headers: { ...H, cookie },
      body: JSON.stringify(validJob()),
    });
    assert.equal(started.status, 201);
    assert.equal(sent, 0);
  } finally {
    if (server) await server.close();
    globalThis.fetch = originalFetch;
    if (previous === undefined) delete process.env.AGNTI_PUSH_URL;
    else process.env.AGNTI_PUSH_URL = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a bad push setting logs push off and the server keeps running", async () => {
  const dir = tempDir();
  const previous = process.env.AGNTI_PUSH_URL;
  process.env.AGNTI_PUSH_URL = "http://push.example/abcdefgh";
  const lines: string[] = [];
  const error = console.error;
  console.error = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  let server: Awaited<ReturnType<typeof startServer>> | null = null;
  try {
    server = await startServer({ dataDir: join(dir, "data"), port: 0 });
    const health = await fetch(`${server.url}/api/health`);
    assert.equal(health.status, 200);
    const off = lines.filter((line) => line.startsWith("push off: "));
    assert.equal(off.length, 1);
    assert.match(off[0], /https/);
  } finally {
    if (server) await server.close();
    console.error = error;
    if (previous === undefined) delete process.env.AGNTI_PUSH_URL;
    else process.env.AGNTI_PUSH_URL = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const [mode, expected] of [
  ["passed", "job-finished"],
  ["failed", "job-failed"],
] as const) {
  test(`when the link tick finishes a job as ${mode}, it sends ${expected}`, async () => {
    const dir = tempDir();
    const helper = await startFakeHelper(mode);
    const notices: string[] = [];
    let server: Awaited<ReturnType<typeof startServer>> | null = null;
    try {
      const tokenPath = join(dir, "helper-token");
      writeFileSync(tokenPath, `${token}\n`, { mode: 0o600 });
      chmodSync(tokenPath, 0o600);
      server = await startServer({
        dataDir: join(dir, "data"),
        port: 0,
        link: linkFor(helper.url, tokenPath),
        push: { send: (what) => { notices.push(what); } },
      });
      const cookie = await signIn(server.url, join(dir, "data"));
      const started = await fetch(`${server.url}/api/jobs`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify(validJob()),
      });
      assert.equal(started.status, 201);
      const body = (await started.json()) as { job: { id: string }; approvalId: string | null };
      assert.ok(body.approvalId);
      const approved = await fetch(`${server.url}/api/approvals/${encodeURIComponent(body.approvalId)}`, {
        method: "POST",
        headers: { ...H, cookie },
        body: JSON.stringify({ answer: "approve" }),
      });
      assert.equal(approved.status, 200);

      await waitFor(
        async () => {
          const r = await fetch(`${server!.url}/api/jobs/${encodeURIComponent(body.job.id)}`, { headers: { cookie } });
          assert.equal(r.status, 200);
          const job = (await r.json()) as { job: { status: string } };
          return job.job.status === mode ? job.job : null;
        },
        4000,
        `the job to finish ${mode}`,
      );
      await waitFor(async () => (notices.includes(expected) ? true : null), 1000, expected);
      assert.deepEqual(notices, ["approval", expected]);
    } finally {
      if (server) await server.close();
      await helper.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
