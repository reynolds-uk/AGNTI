// Order R1: the Record side of stage 1's pass mark: the first job's manifest, its files and how it is watched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkManifest } from "../../../packages/shared/src/manifest.ts";
import { firstJobId, firstJobManifest, readInputFolder, runFirstJob } from "../src/jobs/first-job.ts";
import type { FirstJobDispatch } from "../src/jobs/first-job.ts";
import type { DispatchResult, DispatchStatus } from "../src/jobs/dispatch.ts";

const now = new Date("2026-12-18T09:05:00Z");

test("the job id suits the helper and the gateway; the manifest is valid, 0p, gateway door only, no authority", () => {
  assert.equal(firstJobId(now), "check2-20261218-0905");
  const m = firstJobManifest({ jobId: firstJobId(now), adapter: "fake-engine", version: "1.63.0", models: ["qwen3.6:35b-a3b"], timeLimitSeconds: 900, now });
  assert.equal(checkManifest(m).ok, true);
  assert.deepEqual(m.budget, { currency: "GBP", limitMinor: 0 });
  assert.equal(m.environment.network, "gateway");
  assert.deepEqual(m.authority, { read: [], write: [], tools: [], mayAskFor: [] });
  assert.equal(m.deadline, "2026-12-18T09:25:00.000Z");
});

test("the folder: plain files only, by name; hidden files skipped; links refused; the helper's limits", () => {
  const dir = mkdtempSync(join(tmpdir(), "first-job-"));
  try {
    writeFileSync(join(dir, "b.md"), "two");
    writeFileSync(join(dir, "a.md"), "one");
    writeFileSync(join(dir, ".DS_Store"), "x");
    mkdirSync(join(dir, "sub"));
    assert.deepEqual(readInputFolder(dir), [{ name: "a.md", text: "one" }, { name: "b.md", text: "two" }]);
    symlinkSync(join(dir, "a.md"), join(dir, "c.md"));
    assert.throws(() => readInputFolder(dir), /c\.md: links are not read/);
    rmSync(join(dir, "c.md"));
    writeFileSync(join(dir, "empty.md"), "");
    assert.throws(() => readInputFolder(dir), /empty\.md: text must be/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function fakeDispatch(states: DispatchStatus[], result: DispatchResult) {
  const calls: string[] = [];
  let i = 0;
  const d: FirstJobDispatch = {
    async start(_m, _p, files) { calls.push(`start ${files?.length}`); },
    async status() { calls.push("status"); return states[Math.min(i++, states.length - 1)]; },
    async result() { calls.push("result"); return result; },
    async stop() { calls.push("stop"); },
  };
  return { d, calls };
}
const st = (state: DispatchStatus["state"], lastStep: string): DispatchStatus => ({ jobId: "check2-20261218-0905", state, lastStep, startedAt: null, endedAt: null });
const m = firstJobManifest({ jobId: "check2-20261218-0905", adapter: "fake-engine", version: "1.63.0", models: ["m"], timeLimitSeconds: 60, now });
const files = [{ name: "a.md", text: "one" }];

test("watching: each new step printed once, then the verdict, the spend and the answer; passed exits 0", async () => {
  const { d, calls } = fakeDispatch(
    [st("running", "the sandbox is ready"), st("running", "the sandbox is ready"), st("running", "writing the answer"), st("passed", "checked: passed")],
    { verdict: "passed", reasons: [], output: "The answer.", pence: 0, usage: { requests: 3, overshoots: 0, known: true } },
  );
  const lines: string[] = [];
  const r = await runFirstJob({ dispatch: d, manifest: m, question: "q", files, everyMs: 1, waitMs: 60_000, print: (l) => lines.push(l), sleep: async () => {} });
  assert.equal(r.code, 0);
  assert.equal(calls[0], "start 1");
  assert.deepEqual(lines, [
    "started check2-20261218-0905: 1 file(s), budget 0p, gateway door only",
    "step: the sandbox is ready",
    "step: writing the answer",
    "step: checked: passed",
    "verdict: passed",
    "spent: 0p, 3 model request(s)",
    "--- answer\nThe answer.",
  ]);
});

test("a failed job exits 1 with its reasons; one that runs too long is stopped", async () => {
  const failed = fakeDispatch([st("failed", "checked: failed")], { verdict: "failed", reasons: ["the answer holds no JSON"], output: "", pence: 0 });
  const lines: string[] = [];
  assert.equal((await runFirstJob({ dispatch: failed.d, manifest: m, question: "q", files, everyMs: 1, waitMs: 60_000, print: (l) => lines.push(l), sleep: async () => {} })).code, 1);
  assert.ok(lines.includes("reason: the answer holds no JSON"));

  let t = 0;
  const slow = fakeDispatch([st("running", "the engine started")], { verdict: "failed", reasons: ["stopped"], output: "", pence: 0 });
  const r = await runFirstJob({ dispatch: slow.d, manifest: m, question: "q", files, everyMs: 1000, waitMs: 5000, print: () => {}, sleep: async (ms) => { t += ms; }, now: () => t });
  assert.equal(r.code, 1);
  assert.ok(slow.calls.includes("stop"));
});
