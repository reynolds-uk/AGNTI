import test from "node:test";
import assert from "node:assert/strict";
import { checkManifest } from "../../../packages/shared/src/manifest.ts";
import { manifestFor } from "../src/jobs/manifest-for.ts";

const now = new Date("2026-12-16T10:00:00.000Z");
const settings = {
  adapter: "sample-adapter",
  adapterVersion: "1.2.3",
  models: ["model-one", "model-two"],
  timeLimitSeconds: 900,
  now,
};

test("research manifest passes the schema check", () => {
  const manifest = manifestFor(
    { id: "job-research-1", lane: "research", budgetPence: 250 },
    settings,
  );
  const result = checkManifest(manifest);
  assert.deepEqual(result, { ok: true, manifest });
});

test("build manifest passes the schema check", () => {
  const manifest = manifestFor(
    { id: "job-build-0001", lane: "build", budgetPence: 500 },
    settings,
  );
  const result = checkManifest(manifest);
  assert.deepEqual(result, { ok: true, manifest });
});

test("research gets search and only time and decision requests", () => {
  const manifest = manifestFor(
    { id: "job-research-2", lane: "research", budgetPence: 100 },
    settings,
  );
  assert.equal(manifest.environment.network, "gateway-and-search");
  assert.deepEqual(manifest.authority.read, ["workspace", "context"]);
  assert.deepEqual(manifest.authority.write, ["workspace", "output"]);
  assert.deepEqual(manifest.authority.tools, []);
  assert.deepEqual(manifest.authority.mayAskFor, ["more-time", "a-decision"]);
});

test("build gets gateway only and may ask for budget too", () => {
  const manifest = manifestFor(
    { id: "job-build-0002", lane: "build", budgetPence: 100 },
    settings,
  );
  assert.equal(manifest.environment.network, "gateway");
  assert.deepEqual(manifest.authority.read, ["workspace", "context"]);
  assert.deepEqual(manifest.authority.write, ["workspace", "output"]);
  assert.deepEqual(manifest.authority.tools, []);
  assert.deepEqual(manifest.authority.mayAskFor, [
    "more-time",
    "more-budget",
    "a-decision",
  ]);
});

test("deadline is now plus the time limit plus ten minutes", () => {
  const manifest = manifestFor(
    { id: "job-deadline-1", lane: "build", budgetPence: 100 },
    { ...settings, timeLimitSeconds: 1800 },
  );
  assert.equal(manifest.deadline, "2026-12-16T10:40:00.000Z");
  assert.equal(manifest.budget.currency, "GBP");
  assert.equal(manifest.budget.limitMinor, 100);
});

test("an empty model list throws", () => {
  assert.throws(
    () =>
      manifestFor(
        { id: "job-empty-0001", lane: "research", budgetPence: 100 },
        { ...settings, models: [] },
      ),
    /Invalid manifest/,
  );
});
