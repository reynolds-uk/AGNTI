// The two-worker journey: two worker profiles and two stand-in helpers.
// Both workers are listed, a job can be sent to each by name, one going away
// leaves the other working, and nothing crosses between their names.
// Today the running server has one helper link (one AGNTI_HELPER_URL, one
// token and one Dispatch) and POST /api/jobs refuses a worker name; sending a
// job to a named worker needs changes under apps/server/src/jobs and the
// server's link wiring, which are read-only for this task.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/index.ts";
import type { Running } from "../src/index.ts";
import type { LinkSettings } from "../src/jobs/link.ts";

const H = { "Content-Type": "application/json", "X-AGNTI": "1" };
// Built at run time so no secret-looking value sits in the file.
const helperWord = "agk_" + "w".repeat(32);

function tmp(label: string) {
  const root = mkdtempSync(join(tmpdir(), `agnti-two-workers-${label}-`));
  return {
    root,
    data: join(root, "data"),
    done: () => rmSync(root, { recursive: true, force: true }),
  };
}

function withWorkersFolder(folder: string): () => void {
  const saved = process.env.AGNTI_WORKERS;
  process.env.AGNTI_WORKERS = folder;
  return () => {
    if (saved === undefined) delete process.env.AGNTI_WORKERS;
    else process.env.AGNTI_WORKERS = saved;
  };
}

async function signIn(url: string, data: string): Promise<string> {
  const code = readFileSync(join(data, "sign-in-code.txt"), "utf8").trim();
  const response = await fetch(`${url}/api/session`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ code }),
  });
  assert.equal(response.status, 200);
  const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0];
  await response.text();
  return cookie;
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

async function startStandInWorker(label: string, expected: string) {
  const jobs = new Map<string, { ask: string; result: string }>();
  const started: { jobId: string; ask: string; prompt: string }[] = [];
  const server = createServer((req, res) => {
    void (async () => {
      const method = req.method ?? "GET";
      const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (req.headers.authorization !== `Bearer ${expected}`) {
        reply(res, 401, { error: "unauthorized" });
        return;
      }
      if (method === "POST" && pathname === "/v1/jobs") {
        const body = JSON.parse(await readBody(req)) as {
          manifest?: { jobId?: unknown };
          prompt?: unknown;
        };
        const jobId = String(body.manifest?.jobId ?? "");
        const prompt = String(body.prompt ?? "");
        started.push({ jobId, ask: prompt, prompt });
        jobs.set(jobId, { ask: prompt, result: `${label} finished` });
        reply(res, 202, { jobId });
        return;
      }
      const resultMatch = /^\/v1\/jobs\/([^/]+)\/result$/.exec(pathname);
      if (method === "GET" && resultMatch) {
        const job = jobs.get(decodeURIComponent(resultMatch[1]));
        if (!job) {
          reply(res, 404, { error: "unknown job" });
          return;
        }
        reply(res, 200, {
          verdict: "passed",
          reasons: [`${label} done`],
          output: job.result,
          pence: 5,
        });
        return;
      }
      const jobMatch = /^\/v1\/jobs\/([^/]+)$/.exec(pathname);
      if (method === "GET" && jobMatch) {
        const job = jobs.get(decodeURIComponent(jobMatch[1]));
        if (!job) {
          reply(res, 404, { error: "unknown job" });
          return;
        }
        reply(res, 200, {
          jobId: decodeURIComponent(jobMatch[1]),
          state: "passed",
          lastStep: `${label} checked`,
          startedAt: "2026-12-24T09:00:00.000Z",
          endedAt: "2026-12-24T09:00:01.000Z",
        });
        return;
      }
      const stopMatch = /^\/v1\/jobs\/([^/]+)\/stop$/.exec(pathname);
      if (method === "POST" && stopMatch) {
        reply(res, 202, { jobId: decodeURIComponent(stopMatch[1]) });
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
    started,
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}

function linkTo(url: string, tokenPath: string): LinkSettings {
  return {
    baseUrl: url,
    helperTokenPath: tokenPath,
    everyMs: 20,
    maxRunning: 1,
    adapter: { research: "research-adapter", build: "build-adapter" },
    adapterVersion: "1.0.0",
    models: ["model-a"],
    timeLimitSeconds: 600,
  };
}

function writeProfile(folder: string, id: string, lane: "research" | "build"): void {
  writeFileSync(join(folder, `${id}.json`), JSON.stringify({
    profileVersion: 1,
    id,
    role: lane === "research" ? "Researcher" : "Builder",
    lane,
    adapter: "local-worker",
    model: null,
    budgetPence: 0,
    timeLimitSeconds: 300,
    mayAskFor: [],
  }));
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

async function getJson<T>(url: string, path: string, cookie: string): Promise<T> {
  const response = await fetch(`${url}${path}`, { headers: { cookie } });
  assert.equal(response.status, 200);
  return await response.json() as T;
}

async function postJob(url: string, cookie: string, body: unknown): Promise<Response> {
  return fetch(`${url}/api/jobs`, {
    method: "POST",
    headers: { ...H, cookie },
    body: JSON.stringify(body),
  });
}

// Flagged: one helper link, no worker name on POST /api/jobs and no per-worker
// routing in apps/server/src/jobs (read-only here), so this journey cannot pass yet.
test("two workers are listed, each takes a job by name, and one going away leaves the other working", {
  skip: "one helper link and no named worker on a job; needs changes under apps/server/src/jobs",
}, async () => {
  const t = tmp("journey");
  const folder = join(t.root, "workers");
  mkdirSync(folder);
  writeProfile(folder, "research-1", "research");
  writeProfile(folder, "build-2", "build");
  const tokenPath = join(folder, "helper-token");
  writeFileSync(tokenPath, `${helperWord}\n`, { mode: 0o600 });
  chmodSync(tokenPath, 0o600);
  const restoreEnv = withWorkersFolder(folder);
  let research: Awaited<ReturnType<typeof startStandInWorker>> | null = null;
  let build: Awaited<ReturnType<typeof startStandInWorker>> | null = null;
  let server: Running | null = null;
  try {
    research = await startStandInWorker("research-1", helperWord);
    build = await startStandInWorker("build-2", helperWord);
    server = await startServer({
      dataDir: t.data,
      port: 0,
      workersDir: folder,
      link: linkTo(research.url, tokenPath),
    });
    const cookie = await signIn(server.url, t.data);

    const workersReply = await getJson<{ profiles: { id: string; lane: string }[] }>(
      server.url, "/api/workers", cookie,
    );
    assert.deepEqual(
      workersReply.profiles.map((profile) => [profile.id, profile.lane]),
      [["build-2", "build"], ["research-1", "research"]],
    );

    const researchAsk = "Find three suppliers for the packaging.";
    const researchJob = await postJob(server.url, cookie, {
      title: "Research suppliers",
      lane: "research",
      ask: researchAsk,
      budgetPence: 0,
      worker: "research-1",
    });
    assert.equal(researchJob.status, 201);
    await waitFor(
      async () => research.started.length > 0 ? research.started[0] : null,
      4000,
      "the research worker to take its job",
    );
    assert.ok(research.started[0].ask.includes(researchAsk));
    assert.equal(research.started[0].ask.includes("Build a table"), false);

    const buildAsk = "Build a table from the plan.";
    const buildJob = await postJob(server.url, cookie, {
      title: "Build a table",
      lane: "build",
      ask: buildAsk,
      budgetPence: 0,
      worker: "build-2",
    });
    assert.equal(buildJob.status, 201);
    await waitFor(
      async () => build.started.length > 0 ? build.started[0] : null,
      4000,
      "the build worker to take its job",
    );
    assert.ok(build.started[0].ask.includes(buildAsk));
    assert.equal(build.started[0].ask.includes(researchAsk), false);

    await research.close();
    research = null;
    const status = await getJson<{
      status: { workers: { name: string; kinds: string[]; reachable: boolean; checkedAt: string }[] };
    }>(server.url, "/api/system", cookie);
    const byName = new Map(status.status.workers.map((worker) => [worker.name, worker]));
    assert.deepEqual(byName.get("research-1")?.kinds, ["research"]);
    assert.deepEqual(byName.get("build-2")?.kinds, ["build"]);
    assert.equal(byName.get("research-1")?.reachable, false);
    assert.equal(byName.get("build-2")?.reachable, true);

    const buildAgain = await postJob(server.url, cookie, {
      title: "Build another table",
      lane: "build",
      ask: buildAsk,
      budgetPence: 0,
      worker: "build-2",
    });
    assert.equal(buildAgain.status, 201);
    await waitFor(
      async () => build.started.length > 1 ? build.started[1] : null,
      4000,
      "the build worker to keep working",
    );
    assert.equal(build.started[1].ask.includes(researchAsk), false);
  } finally {
    if (server) await server.close();
    if (research) await research.close();
    if (build) await build.close();
    restoreEnv();
    t.done();
  }
});
