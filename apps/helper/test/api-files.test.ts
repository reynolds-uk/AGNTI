// Order R1: the helper's door takes the owner's files for a job and returns what the job's key was used for.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { startHelperApi } from "../src/api.ts";
import type { JobRunner } from "../src/api.ts";

const tok = randomBytes(24).toString("hex");
const tokenHash = createHash("sha256").update(tok).digest();
const headers = { authorization: `Bearer ${tok}`, "content-type": "application/json" };
const manifest = (jobId: string) => ({
  manifestVersion: 1,
  jobId,
  engine: { adapter: "fake", version: "1.0.0" },
  modelRoute: { allowedModels: ["m"] },
  environment: { network: "gateway", timeLimitSeconds: 60 },
  authority: { read: [], write: [], tools: [], mayAskFor: [] },
  budget: { currency: "GBP", limitMinor: 0 },
  deadline: "2099-01-01T00:00:00.000Z",
});

function recording(): { runner: JobRunner; seen: unknown[] } {
  const seen: unknown[] = [];
  return {
    seen,
    runner: {
      async start(_m, _p, onStep, files) {
        seen.push(files);
        onStep("done");
        return { verdict: "passed", reasons: [], output: "ok", pence: 0, usage: { requests: 2, overshoots: 0, known: true } };
      },
      async stop() {},
    },
  };
}

test("files reach the runner as sent; the result carries the usage", async () => {
  const { runner, seen } = recording();
  const api = await startHelperApi({ host: "127.0.0.1", port: 0, tokenHash, runner });
  try {
    const files = [{ name: "a.md", text: "one" }, { name: "b.md", text: "two" }];
    const r = await fetch(`${api.url}/v1/jobs`, { method: "POST", headers, body: JSON.stringify({ manifest: manifest("research-0001"), prompt: "q", files }) });
    assert.equal(r.status, 202);
    let res: Response | undefined;
    for (let i = 0; i < 50; i++) {
      res = await fetch(`${api.url}/v1/jobs/research-0001/result`, { headers });
      if (res.status === 200) break;
      await new Promise((x) => setTimeout(x, 10));
    }
    assert.equal(res?.status, 200);
    assert.deepEqual(await res!.json(), { verdict: "passed", reasons: [], output: "ok", pence: 0, usage: { requests: 2, overshoots: 0, known: true } });
    assert.deepEqual(seen, [files]);
    // No files: the runner is told so (the dry runner ignores it; the engine runner refuses).
    await fetch(`${api.url}/v1/jobs`, { method: "POST", headers, body: JSON.stringify({ manifest: manifest("research-0002"), prompt: "q" }) });
    await new Promise((x) => setTimeout(x, 20));
    assert.equal(seen[1], undefined);
  } finally {
    await api.close();
  }
});

test("bad files are refused at the door with 400, before the runner sees anything", async () => {
  const { runner, seen } = recording();
  const api = await startHelperApi({ host: "127.0.0.1", port: 0, tokenHash, runner });
  try {
    for (const files of [[], [{ name: "../x", text: "a" }], [{ name: "a", text: "" }], "a.md", [{ name: "a", text: "a", path: "/etc" }]]) {
      const r = await fetch(`${api.url}/v1/jobs`, { method: "POST", headers, body: JSON.stringify({ manifest: manifest("research-0003"), prompt: "q", files }) });
      assert.equal(r.status, 400, JSON.stringify(files));
      assert.match(((await r.json()) as { error: string }).error, /^files: /);
    }
    assert.equal(seen.length, 0);
  } finally {
    await api.close();
  }
});

test("a stopped job's result keeps what the runner says the key spent", async () => {
  let release: () => void = () => {};
  const runner: JobRunner = {
    start: () => new Promise((resolve) => {
      release = () => resolve({ verdict: "failed", reasons: ["stopped"], output: "", pence: 7, usage: { requests: 3, overshoots: 0, known: true } });
    }),
    async stop() { setTimeout(() => release(), 5); },
  };
  const api = await startHelperApi({ host: "127.0.0.1", port: 0, tokenHash, runner });
  try {
    await fetch(`${api.url}/v1/jobs`, { method: "POST", headers, body: JSON.stringify({ manifest: manifest("research-0004"), prompt: "q", files: [{ name: "a", text: "a" }] }) });
    const s = await fetch(`${api.url}/v1/jobs/research-0004/stop`, { method: "POST", headers });
    assert.equal(s.status, 202);
    await new Promise((x) => setTimeout(x, 50));
    const r = await (await fetch(`${api.url}/v1/jobs/research-0004/result`, { headers })).json();
    assert.deepEqual(r, { verdict: "failed", reasons: ["stopped"], output: "", pence: 7, usage: { requests: 3, overshoots: 0, known: true } });
  } finally {
    await api.close();
  }
});

test("asking after a running job renews its lease; asking after a finished one does not", async () => {
  const renewed: string[] = [];
  let finish: () => void = () => {};
  const runner: JobRunner = {
    start: () => new Promise((resolve) => { finish = () => resolve({ verdict: "passed", reasons: [], output: "", pence: 0 }); }),
    async stop() {},
    renew: (id) => { renewed.push(id); },
  };
  const api = await startHelperApi({ host: "127.0.0.1", port: 0, tokenHash, runner });
  try {
    await fetch(`${api.url}/v1/jobs`, { method: "POST", headers, body: JSON.stringify({ manifest: manifest("research-0005"), prompt: "q", files: [{ name: "a", text: "a" }] }) });
    await fetch(`${api.url}/v1/jobs/research-0005`, { headers });
    await fetch(`${api.url}/v1/jobs/research-0005`, { headers });
    assert.deepEqual(renewed, ["research-0005", "research-0005"]);
    finish();
    await new Promise((x) => setTimeout(x, 20));
    await fetch(`${api.url}/v1/jobs/research-0005`, { headers });
    assert.equal(renewed.length, 2);
  } finally {
    await api.close();
  }
});
