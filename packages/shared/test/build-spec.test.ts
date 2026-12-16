import { test } from "node:test";
import assert from "node:assert/strict";
import { checkBuildSpec } from "../src/build-spec.ts";

const good = () => ({
  specVersion: 1 as const,
  jobId: "job-123",
  title: "Add the build spec check",
  goal: "Check a build job's spec and report every problem.",
  mayTouch: ["packages/shared/src/build-spec.ts"],
  frozenTests: ["packages/shared/test/existing.test.ts"],
  doneWhen: ["node --test packages/shared/test/build-spec.test.ts"],
  timeLimitSeconds: 300,
  budgetMinor: 500,
});

function errorsOf(x: unknown): string[] {
  const r = checkBuildSpec(x);
  assert.equal(r.ok, false, "expected the spec to be refused");
  return r.ok ? [] : r.errors;
}

function refusedWith(change: Record<string, unknown>, part: string): void {
  const errors = errorsOf({ ...good(), ...change });
  assert.ok(
    errors.some((e) => e.includes(part)),
    `expected an error containing ${JSON.stringify(part)}, got ${JSON.stringify(errors)}`,
  );
}

test("a good spec passes", () => {
  const r = checkBuildSpec(good());
  assert.equal(r.ok, true, JSON.stringify(r));
});

test("a non-object is refused", () => {
  for (const v of [null, [], "spec", 1, true]) {
    assert.equal(checkBuildSpec(v).ok, false);
  }
});

test("refuses a wrong specVersion", () => {
  refusedWith({ specVersion: 2 }, "specVersion");
  refusedWith({ specVersion: "1" }, "specVersion");
  refusedWith({ specVersion: undefined }, "specVersion");
});

test("refuses a bad jobId", () => {
  for (const v of ["ab", "a".repeat(65), "Job-1", "job_1", "job 1", "", 5, null]) {
    refusedWith({ jobId: v }, "jobId");
  }
  for (const v of ["abc", "a".repeat(64), "job-123", "0-0"]) {
    const r = checkBuildSpec({ ...good(), jobId: v });
    assert.equal(r.ok, true, `${v}: ${JSON.stringify(r)}`);
  }
});

test("refuses a bad title", () => {
  for (const v of ["", "x".repeat(121), 5, null]) {
    refusedWith({ title: v }, "title");
  }
  assert.equal(checkBuildSpec({ ...good(), title: "x" }).ok, true);
  assert.equal(checkBuildSpec({ ...good(), title: "x".repeat(120) }).ok, true);
});

test("refuses a bad goal", () => {
  for (const v of ["", "x".repeat(4001), 5, null]) {
    refusedWith({ goal: v }, "goal");
  }
  assert.equal(checkBuildSpec({ ...good(), goal: "x" }).ok, true);
  assert.equal(checkBuildSpec({ ...good(), goal: "x".repeat(4000) }).ok, true);
});

test("refuses bad mayTouch counts", () => {
  refusedWith({ mayTouch: [] }, "mayTouch");
  refusedWith({ mayTouch: Array.from({ length: 51 }, (_, i) => `src/file-${i}.ts`) }, "mayTouch");
  refusedWith({ mayTouch: "src/file.ts" }, "mayTouch");
  refusedWith({ mayTouch: [5] }, "mayTouch");
});

test("refuses bad frozenTests counts", () => {
  assert.equal(checkBuildSpec({ ...good(), frozenTests: [] }).ok, true);
  refusedWith({ frozenTests: Array.from({ length: 51 }, (_, i) => `test/file-${i}.ts`) }, "frozenTests");
  refusedWith({ frozenTests: "test/file.ts" }, "frozenTests");
  refusedWith({ frozenTests: [null] }, "frozenTests");
});

test("refuses a bad path in either list", () => {
  const badPaths = [
    "/abs/path.ts",
    "a/../b.ts",
    "..",
    "a\\b.ts",
    "a/*.ts",
    "x".repeat(201),
    "",
  ];
  for (const p of badPaths) {
    refusedWith({ mayTouch: [p] }, "mayTouch");
    refusedWith({ frozenTests: [p] }, "frozenTests");
  }
});

test("accepts a plain relative path of 200 characters", () => {
  const p = "x".repeat(200);
  assert.equal(checkBuildSpec({ ...good(), mayTouch: [p] }).ok, true);
});

test("a path in both mayTouch and frozenTests is refused with the exact message", () => {
  const path = "packages/shared/test/existing.test.ts";
  const errors = errorsOf({ ...good(), mayTouch: [path, "src/a.ts"], frozenTests: [path] });
  assert.deepEqual(errors, [`a frozen test cannot also be in May touch: ${path}`]);
});

test("refuses bad doneWhen lists", () => {
  refusedWith({ doneWhen: [] }, "doneWhen");
  refusedWith({ doneWhen: Array.from({ length: 21 }, () => "true") }, "doneWhen");
  refusedWith({ doneWhen: "true" }, "doneWhen");
  refusedWith({ doneWhen: [5] }, "doneWhen");
  refusedWith({ doneWhen: [""] }, "doneWhen");
  refusedWith({ doneWhen: ["x".repeat(501)] }, "doneWhen");
  refusedWith({ doneWhen: ["echo one\necho two"] }, "doneWhen");
  refusedWith({ doneWhen: ["echo one\recho two"] }, "doneWhen");
  assert.equal(checkBuildSpec({ ...good(), doneWhen: ["x"] }).ok, true);
  assert.equal(checkBuildSpec({ ...good(), doneWhen: ["x".repeat(500)] }).ok, true);
});

test("refuses a bad timeLimitSeconds", () => {
  for (const v of [59, 7201, 60.5, "60", NaN, Infinity, null]) {
    refusedWith({ timeLimitSeconds: v }, "timeLimitSeconds");
  }
  assert.equal(checkBuildSpec({ ...good(), timeLimitSeconds: 60 }).ok, true);
  assert.equal(checkBuildSpec({ ...good(), timeLimitSeconds: 7200 }).ok, true);
});

test("refuses a bad budgetMinor", () => {
  for (const v of [-1, 100001, 1.5, "0", NaN, Infinity, null]) {
    refusedWith({ budgetMinor: v }, "budgetMinor");
  }
  assert.equal(checkBuildSpec({ ...good(), budgetMinor: 0 }).ok, true);
  assert.equal(checkBuildSpec({ ...good(), budgetMinor: 100000 }).ok, true);
});

test("refuses any other key", () => {
  refusedWith({ extra: true }, "extra");
});

test("refuses missing fields", () => {
  for (const key of Object.keys(good())) {
    const spec: Record<string, unknown> = { ...good() };
    delete spec[key];
    const errors = errorsOf(spec);
    assert.ok(
      errors.some((e) => e.includes(key)),
      `expected an error containing ${key}, got ${JSON.stringify(errors)}`,
    );
  }
});

test("two broken rules give two errors", () => {
  const errors = errorsOf({ ...good(), jobId: "Bad", timeLimitSeconds: 10 });
  assert.equal(errors.length, 2, JSON.stringify(errors));
  assert.ok(errors.some((e) => e.includes("jobId")));
  assert.ok(errors.some((e) => e.includes("timeLimitSeconds")));
});

test("reports every broken rule at once", () => {
  const errors = errorsOf({
    ...good(),
    specVersion: 2,
    jobId: "Bad",
    title: "",
    goal: "",
    mayTouch: ["/a.ts"],
    frozenTests: ["/a.ts"],
    doneWhen: ["a\nb"],
    timeLimitSeconds: 1,
    budgetMinor: -1,
    extra: true,
  });
  assert.ok(errors.length >= 10, JSON.stringify(errors));
});
