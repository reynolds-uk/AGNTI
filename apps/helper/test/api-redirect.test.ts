import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { startHelperApi } from "../src/api.ts";
import type { JobRunner } from "../src/api.ts";
import { dryRunner } from "../src/dry-runner.ts";

type Call = (
  path: string,
  options?: { method?: string; body?: unknown },
) => Promise<Response>;

function manifestFor(jobId: string) {
  return {
    manifestVersion: 1,
    jobId,
    engine: { adapter: "dry", version: "1" },
    modelRoute: { allowedModels: ["model-a"] },
    environment: { network: "none", timeLimitSeconds: 60 },
    authority: { read: [], write: [], tools: [], mayAskFor: [] },
    budget: { currency: "GBP", limitMinor: 0 },
    deadline: "2027-01-01T00:00:00.000Z",
  };
}

async function openApi(runner: JobRunner, fn: (call: Call) => Promise<void>): Promise<void> {
  const token = "agk_" + "x".repeat(32);
  const hash = createHash("sha256").update(token).digest();
  const api = await startHelperApi({ host: "127.0.0.1", port: 0, tokenHash: hash, runner });
  const call: Call = (path, options) =>
    fetch(`${api.url}${path}`, {
      method: options?.method ?? "POST",
      headers: {
        authorization: `Bearer ${token}`,
        ...(options?.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  try {
    await fn(call);
  } finally {
    await api.close();
  }
}

async function startJob(call: Call, jobId: string): Promise<void> {
  const res = await call("/v1/jobs", {
    body: { manifest: manifestFor(jobId), prompt: "do the work" },
  });
  assert.equal(res.status, 202);
}

test("redirect accepts a new instruction for a running job and reports the step", async () => {
  await openApi(dryRunner({ stepMs: 5000, steps: ["working"] }), async (call) => {
    const jobId = "job-redirect-0001";
    try {
      await startJob(call, jobId);
      const res = await call(`/v1/jobs/${jobId}/redirect`, {
        body: { text: "check the second file" },
      });
      assert.equal(res.status, 202);
      const info = (await (await call(`/v1/jobs/${jobId}`, { method: "GET" })).json()) as {
        lastStep: string;
      };
      assert.equal(info.lastStep, "took a new instruction");
    } finally {
      await call(`/v1/jobs/${jobId}/stop`, { method: "POST" });
    }
  });
});

test("redirect returns 404 for an unknown job", async () => {
  await openApi(dryRunner({ stepMs: 5000, steps: ["working"] }), async (call) => {
    const res = await call("/v1/jobs/job-unknown-0001/redirect", {
      body: { text: "check the second file" },
    });
    assert.equal(res.status, 404);
  });
});

test("redirect returns 409 for a finished job", async () => {
  await openApi(dryRunner({ stepMs: 1, steps: ["quick"] }), async (call) => {
    const jobId = "job-finished-0001";
    await startJob(call, jobId);
    let state = "running";
    for (let i = 0; i < 200 && state === "running"; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      const info = (await (await call(`/v1/jobs/${jobId}`, { method: "GET" })).json()) as {
        state: string;
      };
      state = info.state;
    }
    assert.notEqual(state, "running");
    const res = await call(`/v1/jobs/${jobId}/redirect`, {
      body: { text: "check the second file" },
    });
    assert.equal(res.status, 409);
  });
});

test("redirect returns 501 when the runner has no redirect", async () => {
  const dry = dryRunner({ stepMs: 5000, steps: ["working"] });
  const runner: JobRunner = { start: dry.start, stop: dry.stop };
  await openApi(runner, async (call) => {
    const jobId = "job-no-redirect-0001";
    try {
      await startJob(call, jobId);
      const res = await call(`/v1/jobs/${jobId}/redirect`, {
        body: { text: "check the second file" },
      });
      assert.equal(res.status, 501);
      const body = (await res.json()) as { error: string };
      assert.equal(body.error, "this runner cannot take a new instruction");
    } finally {
      await call(`/v1/jobs/${jobId}/stop`, { method: "POST" });
    }
  });
});

test("redirect returns 400 for empty and over-long text", async () => {
  await openApi(dryRunner({ stepMs: 5000, steps: ["working"] }), async (call) => {
    const jobId = "job-bad-text-0001";
    try {
      await startJob(call, jobId);
      const empty = await call(`/v1/jobs/${jobId}/redirect`, { body: { text: "" } });
      assert.equal(empty.status, 400);
      const tooLong = await call(`/v1/jobs/${jobId}/redirect`, {
        body: { text: "x".repeat(2001) },
      });
      assert.equal(tooLong.status, 400);
    } finally {
      await call(`/v1/jobs/${jobId}/stop`, { method: "POST" });
    }
  });
});
