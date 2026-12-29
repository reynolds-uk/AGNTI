import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { startHelperApi } from "../src/api.ts";
import type { JobRunner } from "../src/api.ts";
import type { Manifest } from "../../../packages/shared/src/manifest.ts";

const token = "agk_" + "x".repeat(32);
const tokenHash = createHash("sha256").update(token).digest();

function manifestFor(jobId: string): Manifest {
  return {
    manifestVersion: 1,
    jobId,
    engine: { adapter: "fake", version: "1.0.0" },
    modelRoute: { allowedModels: ["test-model"] },
    environment: { network: "none", timeLimitSeconds: 60 },
    authority: {
      read: ["context"],
      write: [],
      tools: [{ name: "read", readOnly: true }],
      mayAskFor: ["a-decision"],
    },
    budget: { currency: "GBP", limitMinor: 100 },
    deadline: "2099-01-01T00:00:00.000Z",
  };
}

const auth = (t: string): Record<string, string> => ({
  authorization: `Bearer ${t}`,
  "content-type": "application/json",
});

async function withApi(
  runner: JobRunner,
  body: (url: string) => Promise<void>,
): Promise<void> {
  const api = await startHelperApi({ host: "127.0.0.1", port: 0, tokenHash, runner });
  try {
    await body(api.url);
  } finally {
    await api.close();
  }
}

async function waitForState(url: string, id: string, state: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const res = await fetch(`${url}/v1/jobs/${id}`, { headers: auth(token) });
    const body = (await res.json()) as { state: string };
    if (body.state === state) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`job ${id} never reached ${state}`);
}

test("no token is 401", async () => {
  const runner: JobRunner = {
    start: async () => ({ verdict: "passed", reasons: [], output: "", pence: 0 }),
    stop: async () => {},
  };
  await withApi(runner, async (url) => {
    const res = await fetch(`${url}/v1/jobs/nope`);
    assert.equal(res.status, 401);
    const post = await fetch(`${url}/v1/jobs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ manifest: manifestFor("job-0001"), prompt: "hi" }),
    });
    assert.equal(post.status, 401);
  });
});

test("a wrong token is 401", async () => {
  const runner: JobRunner = {
    start: async () => ({ verdict: "passed", reasons: [], output: "", pence: 0 }),
    stop: async () => {},
  };
  await withApi(runner, async (url) => {
    const res = await fetch(`${url}/v1/jobs/nope`, { headers: auth(token + "y") });
    assert.equal(res.status, 401);
  });
});

test("a bad manifest is 400", async () => {
  let started = false;
  const runner: JobRunner = {
    start: async () => {
      started = true;
      return { verdict: "passed", reasons: [], output: "", pence: 0 };
    },
    stop: async () => {},
  };
  await withApi(runner, async (url) => {
    const res = await fetch(`${url}/v1/jobs`, {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ manifest: { manifestVersion: 2 }, prompt: "hi" }),
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { problems?: unknown[] };
    assert.ok(Array.isArray(body.problems) && body.problems.length > 0);
    assert.equal(started, false);
  });
});

test("start, poll until passed, read result, then duplicate is 409", async () => {
  const runner: JobRunner = {
    start: async (_manifest, _prompt, onStep) => {
      onStep("working");
      return { verdict: "passed", reasons: ["all good"], output: "done", pence: 25 };
    },
    stop: async () => {},
  };
  await withApi(runner, async (url) => {
    const start = await fetch(`${url}/v1/jobs`, {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ manifest: manifestFor("job-0001"), prompt: "do it" }),
    });
    assert.equal(start.status, 202);
    assert.deepEqual(await start.json(), { jobId: "job-0001" });

    await waitForState(url, "job-0001", "passed");
    const jobRes = await fetch(`${url}/v1/jobs/job-0001`, { headers: auth(token) });
    assert.equal(jobRes.status, 200);
    const job = (await jobRes.json()) as { lastStep: string; endedAt: string | null };
    assert.equal(job.lastStep, "working");
    assert.ok(job.endedAt);

    const result = await fetch(`${url}/v1/jobs/job-0001/result`, { headers: auth(token) });
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), {
      verdict: "passed",
      reasons: ["all good"],
      output: "done",
      pence: 25,
    });

    const again = await fetch(`${url}/v1/jobs`, {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ manifest: manifestFor("job-0001"), prompt: "again" }),
    });
    assert.equal(again.status, 409);
  });
});

test("stop ends the job as stopped", async () => {
  let stoppedId = "";
  let release: () => void = () => {};
  const runner: JobRunner = {
    start: () =>
      new Promise((resolve) => {
        release = () => resolve({ verdict: "passed", reasons: [], output: "late", pence: 1 });
      }),
    stop: async (jobId) => {
      stoppedId = jobId;
      release();
    },
  };
  await withApi(runner, async (url) => {
    const start = await fetch(`${url}/v1/jobs`, {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ manifest: manifestFor("job-0002"), prompt: "run" }),
    });
    assert.equal(start.status, 202);
    const stop = await fetch(`${url}/v1/jobs/job-0002/stop`, {
      method: "POST",
      headers: auth(token),
    });
    assert.equal(stop.status, 202);
    assert.equal(stoppedId, "job-0002");
    const jobRes = await fetch(`${url}/v1/jobs/job-0002`, { headers: auth(token) });
    const job = (await jobRes.json()) as { state: string };
    assert.equal(job.state, "stopped");
  });
});

test("a throwing runner gives failed", async () => {
  const runner: JobRunner = {
    start: async () => {
      throw new Error("boom");
    },
    stop: async () => {},
  };
  await withApi(runner, async (url) => {
    const start = await fetch(`${url}/v1/jobs`, {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ manifest: manifestFor("job-0003"), prompt: "run" }),
    });
    assert.equal(start.status, 202);
    await waitForState(url, "job-0003", "failed");
    const result = await fetch(`${url}/v1/jobs/job-0003/result`, { headers: auth(token) });
    assert.equal(result.status, 200);
    const body = (await result.json()) as { verdict: string; reasons: string[] };
    assert.equal(body.verdict, "failed");
    assert.deepEqual(body.reasons, ["the helper failed: boom"]);
  });
});

test("a body over 256 KB is 413", async () => {
  const runner: JobRunner = {
    start: async () => ({ verdict: "passed", reasons: [], output: "", pence: 0 }),
    stop: async () => {},
  };
  await withApi(runner, async (url) => {
    const res = await fetch(`${url}/v1/jobs`, {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ manifest: manifestFor("job-0004"), prompt: "x".repeat(256 * 1024 + 10) }),
    });
    assert.equal(res.status, 413);
  });
});

test("a stop that was not verified stays so, however often it is asked for", async () => {
  let end: (r: { verdict: string; reasons: string[]; output: string; pence: number }) => void = () => {};
  let asked = 0;
  const runner = {
    start: () => new Promise((resolve) => { end = resolve; }),
    // As the engine's runner does: once the job has gone from its list, there is nothing left to stop.
    stop: async () => { asked += 1; if (asked === 1) throw new Error("the stop was not verified: process: 812 node"); },
  } as unknown as JobRunner;
  await withApi(runner, async (url) => {
    const post = (path: string, body?: object) => fetch(`${url}${path}`, { method: "POST", headers: auth(token), body: body && JSON.stringify(body) });
    await post("/v1/jobs", { manifest: manifestFor("job-0812"), prompt: "run" });
    const stop = async () => { const r = await post("/v1/jobs/job-0812/stop"); return [r.status, ((await r.json()) as { error?: string }).error]; };
    const no = [500, "stop failed: the stop was not verified: process: 812 node"];
    assert.deepEqual(await stop(), no);
    assert.deepEqual(await stop(), no, "before the job has ended");
    end({ verdict: "failed", reasons: ["stopped", "the stop was not verified: process: 812 node"], output: "", pence: 0 });
    await waitForState(url, "job-0812", "failed");
    assert.deepEqual(await stop(), no, "and after");
  });
});

test("a job that ended by itself, and whose own stop was not verified, is not called stopped either", async () => {
  const runner: JobRunner = { start: async () => ({ verdict: "failed", reasons: ["the stop was not verified: process: 9 node"], output: "", pence: 0 }), stop: async () => {} };
  await withApi(runner, async (url) => {
    await fetch(`${url}/v1/jobs`, { method: "POST", headers: auth(token), body: JSON.stringify({ manifest: manifestFor("job-0813"), prompt: "run" }) });
    await waitForState(url, "job-0813", "failed");
    assert.equal((await fetch(`${url}/v1/jobs/job-0813/stop`, { method: "POST", headers: auth(token) })).status, 500);
  });
});
