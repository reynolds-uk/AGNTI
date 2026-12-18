import test from "node:test";
import assert from "node:assert/strict";
import { manifestFor } from "../src/jobs/manifest-for.ts";

type Job = Parameters<typeof manifestFor>[0];
type Settings = Parameters<typeof manifestFor>[1];

const now = new Date("2026-12-16T10:00:00.000Z");
const settings: Settings = {
  adapter: "sample-adapter",
  adapterVersion: "1.2.3",
  models: ["model-one", "model-two"],
  timeLimitSeconds: 900,
  now,
};
const job: Job = { id: "job-edge-0001", lane: "research", budgetPence: 250 };

test("a job id at the minimum length is accepted", () => {
  const manifest = manifestFor({ ...job, id: "abcd1234" }, settings);
  assert.equal(manifest.jobId, "abcd1234");
});

test("a job id one character below the minimum is refused", () => {
  assert.throws(
    () => manifestFor({ ...job, id: "abcd123" }, settings),
    /Invalid manifest/,
  );
});

test("a job id at the maximum length is accepted", () => {
  const id = "a" + "b".repeat(63);
  const manifest = manifestFor({ ...job, id }, settings);
  assert.equal(manifest.jobId, id);
});

test("a job id one character over the maximum is refused", () => {
  assert.throws(
    () => manifestFor({ ...job, id: "a" + "b".repeat(64) }, settings),
    /Invalid manifest/,
  );
});

test("an empty job id is refused", () => {
  assert.throws(() => manifestFor({ ...job, id: "" }, settings), /Invalid manifest/);
});

test("an adapter name at the minimum length is accepted", () => {
  const manifest = manifestFor(job, { ...settings, adapter: "ab" });
  assert.equal(manifest.engine.adapter, "ab");
});

test("an adapter name one character below the minimum is refused", () => {
  assert.throws(
    () => manifestFor(job, { ...settings, adapter: "a" }),
    /Invalid manifest/,
  );
});

test("an adapter name at the maximum length is accepted", () => {
  const adapter = "a" + "b".repeat(31);
  const manifest = manifestFor(job, { ...settings, adapter });
  assert.equal(manifest.engine.adapter, adapter);
});

test("an adapter name one character over the maximum is refused", () => {
  assert.throws(
    () => manifestFor(job, { ...settings, adapter: "a" + "b".repeat(32) }),
    /Invalid manifest/,
  );
});

test("an adapter name containing a space is refused", () => {
  assert.throws(
    () => manifestFor(job, { ...settings, adapter: "sample adapter" }),
    /Invalid manifest/,
  );
});

test("a version at the minimum length is accepted", () => {
  const manifest = manifestFor(job, { ...settings, adapterVersion: "v" });
  assert.equal(manifest.engine.version, "v");
});

test("an empty version is refused", () => {
  assert.throws(
    () => manifestFor(job, { ...settings, adapterVersion: "" }),
    /Invalid manifest/,
  );
});

test("a version at the maximum length is accepted", () => {
  const version = "v".repeat(64);
  const manifest = manifestFor(job, { ...settings, adapterVersion: version });
  assert.equal(manifest.engine.version, version);
});

test("a version one character over the maximum is refused", () => {
  assert.throws(
    () => manifestFor(job, { ...settings, adapterVersion: "v".repeat(65) }),
    /Invalid manifest/,
  );
});

test("a version with spaces, quotes, emoji and non-English letters is accepted", () => {
  const version = 'v 1.2 "β" 🔧';
  const manifest = manifestFor(job, { ...settings, adapterVersion: version });
  assert.equal(manifest.engine.version, version);
});

test("eight allowed models are accepted", () => {
  const models = Array.from({ length: 8 }, (_, i) => `model-${i}`);
  const manifest = manifestFor(job, { ...settings, models });
  assert.equal(manifest.modelRoute.allowedModels.length, 8);
});

test("nine allowed models are refused", () => {
  const models = Array.from({ length: 9 }, (_, i) => `model-${i}`);
  assert.throws(() => manifestFor(job, { ...settings, models }), /Invalid manifest/);
});

test("a model name at the maximum length is accepted", () => {
  const model = "m".repeat(128);
  const manifest = manifestFor(job, { ...settings, models: [model] });
  assert.equal(manifest.modelRoute.allowedModels[0], model);
});

test("a model name one character over the maximum is refused", () => {
  assert.throws(
    () => manifestFor(job, { ...settings, models: ["m".repeat(129)] }),
    /Invalid manifest/,
  );
});

test("an empty model name is refused", () => {
  assert.throws(
    () => manifestFor(job, { ...settings, models: [""] }),
    /Invalid manifest/,
  );
});

test("a model name with spaces, quotes, emoji or non-English letters is refused", () => {
  assert.throws(
    () => manifestFor(job, { ...settings, models: ['mod el-"?b"-🔧'] }),
    /Invalid manifest/,
  );
});

test("the minimum time limit is accepted", () => {
  const manifest = manifestFor(job, { ...settings, timeLimitSeconds: 1 });
  assert.equal(manifest.environment.timeLimitSeconds, 1);
});

test("the minimum time limit gives the ten-minute grace deadline", () => {
  const manifest = manifestFor(job, { ...settings, timeLimitSeconds: 1 });
  assert.equal(manifest.deadline, "2026-12-16T10:10:01.000Z");
});

test("a time limit of zero is refused", () => {
  assert.throws(
    () => manifestFor(job, { ...settings, timeLimitSeconds: 0 }),
    /Invalid manifest/,
  );
});

test("the maximum time limit is accepted", () => {
  const manifest = manifestFor(job, { ...settings, timeLimitSeconds: 86400 });
  assert.equal(manifest.environment.timeLimitSeconds, 86400);
});

test("a time limit one second over the maximum is refused", () => {
  assert.throws(
    () => manifestFor(job, { ...settings, timeLimitSeconds: 86401 }),
    /Invalid manifest/,
  );
});

test("a budget of zero is accepted", () => {
  const manifest = manifestFor({ ...job, budgetPence: 0 }, settings);
  assert.equal(manifest.budget.limitMinor, 0);
});

test("a negative budget is refused", () => {
  assert.throws(
    () => manifestFor({ ...job, budgetPence: -1 }, settings),
    /Invalid manifest/,
  );
});

test("the maximum budget is accepted", () => {
  const manifest = manifestFor({ ...job, budgetPence: 100000 }, settings);
  assert.equal(manifest.budget.limitMinor, 100000);
});

test("a budget one penny over the maximum is refused", () => {
  assert.throws(
    () => manifestFor({ ...job, budgetPence: 100001 }, settings),
    /Invalid manifest/,
  );
});

test("repeated and out-of-order model names are kept as given", () => {
  const models = ["zeta-model", "alpha-model", "zeta-model", "mid-model"];
  const manifest = manifestFor(job, { ...settings, models });
  assert.deepEqual(manifest.modelRoute.allowedModels, models);
});

test("two calls with the same input give the same manifest", () => {
  assert.deepEqual(manifestFor(job, settings), manifestFor(job, settings));
});

test("a null job id is refused", () => {
  assert.throws(
    () => manifestFor({ ...job, id: null as unknown as string }, settings),
    /Invalid manifest/,
  );
});

test("a number where the adapter name should be is refused", () => {
  assert.throws(
    () => manifestFor(job, { ...settings, adapter: 42 as unknown as string }),
    /Invalid manifest/,
  );
});

test("an array where the job object should be is refused", () => {
  assert.throws(
    () => manifestFor([] as unknown as Job, settings),
    /Invalid manifest/,
  );
});

test("a settings object without models is refused", () => {
  const incomplete = {
    adapter: settings.adapter,
    adapterVersion: settings.adapterVersion,
    timeLimitSeconds: settings.timeLimitSeconds,
    now: settings.now,
  };
  assert.throws(
    () => manifestFor(job, incomplete as unknown as Settings),
    /Invalid manifest/,
  );
});
