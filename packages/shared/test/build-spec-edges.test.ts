import { test } from "node:test";
import assert from "node:assert/strict";
import { checkBuildSpec } from "../src/build-spec.ts";

function good() {
  return {
    specVersion: 1 as const,
    jobId: "job-123",
    title: "Add the build spec check",
    goal: "Check a build job's spec and report every problem.",
    mayTouch: ["packages/shared/src/build-spec.ts"],
    frozenTests: ["packages/shared/test/existing.test.ts"],
    doneWhen: ["node --test packages/shared/test/build-spec.test.ts"],
    timeLimitSeconds: 300,
    budgetMinor: 500,
  };
}

function errorsOf(x: unknown): string[] {
  const r = checkBuildSpec(x);
  assert.equal(r.ok, false, "expected the spec to be refused");
  return r.ok ? [] : r.errors;
}

test("empty object is refused and reports every missing key", () => {
  assert.deepEqual(checkBuildSpec({}), {
    ok: false,
    errors: [
      "missing specVersion",
      "missing jobId",
      "missing title",
      "missing goal",
      "missing mayTouch",
      "missing frozenTests",
      "missing doneWhen",
      "missing timeLimitSeconds",
      "missing budgetMinor",
    ],
  });
});

test("null, arrays and primitives are refused with the object message", () => {
  for (const x of [null, [], ["x"], "spec", 42, true, undefined]) {
    assert.deepEqual(checkBuildSpec(x), {
      ok: false,
      errors: ["the build spec must be an object"],
    });
  }
});

test("a missing title is reported while other fields stay valid", () => {
  const x: Record<string, unknown> = { ...good() };
  delete x.title;
  assert.deepEqual(errorsOf(x), ["missing title"]);
});

test("unknown keys are listed in object key order", () => {
  assert.deepEqual(errorsOf({ ...good(), zeta: 1, alpha: 2 }), [
    "unexpected key: zeta",
    "unexpected key: alpha",
  ]);
});

test("specVersion accepts only the number 1", () => {
  assert.equal(checkBuildSpec({ ...good(), specVersion: 1 }).ok, true);
  for (const v of [0, 2, "1", null, [1]]) {
    assert.deepEqual(errorsOf({ ...good(), specVersion: v }), ["specVersion must be 1"]);
  }
});

test("jobId length boundaries are 3 and 64 characters", () => {
  assert.deepEqual(errorsOf({ ...good(), jobId: "ab" }), [
    "jobId must be 3 to 64 lower-case letters, digits or dashes",
  ]);
  assert.equal(checkBuildSpec({ ...good(), jobId: "abc" }).ok, true);
  assert.equal(checkBuildSpec({ ...good(), jobId: "a".repeat(64) }).ok, true);
  assert.deepEqual(errorsOf({ ...good(), jobId: "a".repeat(65) }), [
    "jobId must be 3 to 64 lower-case letters, digits or dashes",
  ]);
});

test("jobId rejects upper case, underscores, spaces, dots and non-English letters", () => {
  for (const id of ["Job-123", "job_123", "job 123", "job.123", "задача-1"]) {
    assert.deepEqual(errorsOf({ ...good(), jobId: id }), [
      "jobId must be 3 to 64 lower-case letters, digits or dashes",
    ]);
  }
});

test("wrong types for jobId, title and goal are refused as text errors", () => {
  assert.deepEqual(errorsOf({ ...good(), jobId: 123 }), ["jobId must be text"]);
  assert.deepEqual(errorsOf({ ...good(), title: null }), ["title must be text"]);
  assert.deepEqual(errorsOf({ ...good(), goal: ["text"] }), ["goal must be text"]);
});

test("title length boundaries are 1 and 120 characters", () => {
  assert.deepEqual(errorsOf({ ...good(), title: "" }), ["title must be 1 to 120 characters"]);
  assert.equal(checkBuildSpec({ ...good(), title: "a" }).ok, true);
  assert.equal(checkBuildSpec({ ...good(), title: "a".repeat(120) }).ok, true);
  assert.deepEqual(errorsOf({ ...good(), title: "a".repeat(121) }), [
    "title must be 1 to 120 characters",
  ]);
});

test("title counts UTF-16 units so 60 emoji fit and 61 do not", () => {
  assert.equal(checkBuildSpec({ ...good(), title: "😀".repeat(60) }).ok, true);
  assert.deepEqual(errorsOf({ ...good(), title: "😀".repeat(61) }), [
    "title must be 1 to 120 characters",
  ]);
});

test("goal length boundaries are 1 and 4000 characters", () => {
  assert.deepEqual(errorsOf({ ...good(), goal: "" }), ["goal must be 1 to 4000 characters"]);
  assert.equal(checkBuildSpec({ ...good(), goal: "a" }).ok, true);
  assert.equal(checkBuildSpec({ ...good(), goal: "a".repeat(4000) }).ok, true);
  assert.deepEqual(errorsOf({ ...good(), goal: "a".repeat(4001) }), [
    "goal must be 1 to 4000 characters",
  ]);
});

test("text with spaces, quotes, emoji and non-English letters is accepted", () => {
  const result = checkBuildSpec({
    ...good(),
    title: `Fix "quoted" café 😀`,
    goal: "Mettre à jour « le fichier » — 文件 😀",
    mayTouch: ["docs/café notes.md", "src/文件.ts", "emoji/😀.txt"],
    frozenTests: [],
    doneWhen: [`node --test "packages/shared/test/café.test.ts"`],
  });
  assert.equal(result.ok, true);
});

test("mayTouch accepts 1 to 50 paths and refuses 0 or 51", () => {
  assert.deepEqual(errorsOf({ ...good(), mayTouch: [], frozenTests: [] }), [
    "mayTouch must have between 1 and 50 paths",
  ]);
  const fifty = Array.from({ length: 50 }, (_, i) => `src/file-${i}.ts`);
  assert.equal(checkBuildSpec({ ...good(), mayTouch: fifty }).ok, true);
  const fiftyOne = [...fifty, "src/file-50.ts"];
  assert.deepEqual(errorsOf({ ...good(), mayTouch: fiftyOne }), [
    "mayTouch must have between 1 and 50 paths",
  ]);
});

test("frozenTests accepts 0 to 50 paths and refuses 51", () => {
  assert.equal(checkBuildSpec({ ...good(), frozenTests: [] }).ok, true);
  const fifty = Array.from({ length: 50 }, (_, i) => `packages/shared/test/t-${i}.test.ts`);
  assert.equal(checkBuildSpec({ ...good(), frozenTests: fifty }).ok, true);
  const fiftyOne = [...fifty, "packages/shared/test/t-50.test.ts"];
  assert.deepEqual(errorsOf({ ...good(), frozenTests: fiftyOne }), [
    "frozenTests must have between 0 and 50 paths",
  ]);
});

test("path lists refuse null and objects instead of arrays", () => {
  assert.deepEqual(errorsOf({ ...good(), mayTouch: null }), [
    "mayTouch must be a list of paths",
  ]);
  assert.deepEqual(errorsOf({ ...good(), frozenTests: { a: 1 } }), [
    "frozenTests must be a list of paths",
  ]);
});

test("a non-text path is refused and omitted from overlap checks", () => {
  assert.deepEqual(errorsOf({ ...good(), mayTouch: [42] }), ["mayTouch[0] must be text"]);
});

test("a path of exactly 200 characters is accepted and 201 is refused", () => {
  assert.equal(checkBuildSpec({ ...good(), mayTouch: ["a".repeat(200)] }).ok, true);
  assert.deepEqual(errorsOf({ ...good(), mayTouch: ["a".repeat(201)] }), [
    "mayTouch[0] is longer than 200 characters",
  ]);
});

test("paths reject empty, leading slash, backslash, star and .. parts", () => {
  const cases: Array<[string, string]> = [
    ["", "mayTouch[0] is empty"],
    ["/etc/x", "mayTouch[0] must be relative, not start with /"],
    ["src\\file.ts", "mayTouch[0] must use / and contain no \\"],
    ["src/*.ts", "mayTouch[0] must not contain *"],
    ["src/../x.ts", "mayTouch[0] must not contain a .. part"],
  ];
  for (const [p, message] of cases) {
    assert.deepEqual(errorsOf({ ...good(), mayTouch: [p] }), [message]);
  }
});

test("a name containing two dots is not a .. path part", () => {
  assert.equal(checkBuildSpec({ ...good(), mayTouch: ["src/a..b.ts"] }).ok, true);
});

test("overlap between mayTouch and frozenTests is reported once per path", () => {
  const path = "packages/shared/test/shared.test.ts";
  const errors = errorsOf({
    ...good(),
    mayTouch: [path, path, "src/a.ts"],
    frozenTests: [path, path],
  });
  assert.deepEqual(errors, [`a frozen test cannot also be in May touch: ${path}`]);
});

test("doneWhen refuses a non-list and non-text command entries", () => {
  assert.deepEqual(errorsOf({ ...good(), doneWhen: "npm test" }), [
    "doneWhen must be a list of commands",
  ]);
  assert.deepEqual(errorsOf({ ...good(), doneWhen: [42] }), ["doneWhen[0] must be text"]);
});

test("doneWhen accepts 1 to 20 commands and refuses 0 or 21", () => {
  assert.deepEqual(errorsOf({ ...good(), doneWhen: [] }), [
    "doneWhen must have between 1 and 20 commands",
  ]);
  const twenty = Array.from({ length: 20 }, (_, i) => `node --test test-${i}.ts`);
  assert.equal(checkBuildSpec({ ...good(), doneWhen: twenty }).ok, true);
  const twentyOne = [...twenty, "node --test test-20.ts"];
  assert.deepEqual(errorsOf({ ...good(), doneWhen: twentyOne }), [
    "doneWhen must have between 1 and 20 commands",
  ]);
});

test("doneWhen command length boundaries are 1 and 500 characters", () => {
  assert.deepEqual(errorsOf({ ...good(), doneWhen: [""] }), [
    "doneWhen[0] must be 1 to 500 characters",
  ]);
  assert.equal(checkBuildSpec({ ...good(), doneWhen: ["x"] }).ok, true);
  assert.equal(checkBuildSpec({ ...good(), doneWhen: ["x".repeat(500)] }).ok, true);
  assert.deepEqual(errorsOf({ ...good(), doneWhen: ["x".repeat(501)] }), [
    "doneWhen[0] must be 1 to 500 characters",
  ]);
});

test("doneWhen commands refuse carriage return or line feed", () => {
  assert.deepEqual(errorsOf({ ...good(), doneWhen: ["npm test\n"] }), [
    "doneWhen[0] must not contain a newline",
  ]);
  assert.deepEqual(errorsOf({ ...good(), doneWhen: ["npm test\r"] }), [
    "doneWhen[0] must not contain a newline",
  ]);
});

test("timeLimitSeconds accepts 60 and 7200 and refuses 59 and 7201", () => {
  assert.equal(checkBuildSpec({ ...good(), timeLimitSeconds: 60 }).ok, true);
  assert.equal(checkBuildSpec({ ...good(), timeLimitSeconds: 7200 }).ok, true);
  for (const v of [59, 7201]) {
    assert.deepEqual(errorsOf({ ...good(), timeLimitSeconds: v }), [
      "timeLimitSeconds must be a whole number from 60 to 7200",
    ]);
  }
});

test("timeLimitSeconds refuses fractions, NaN, Infinity and text", () => {
  for (const v of [60.5, NaN, Infinity, "60", null]) {
    assert.deepEqual(errorsOf({ ...good(), timeLimitSeconds: v }), [
      "timeLimitSeconds must be a whole number from 60 to 7200",
    ]);
  }
});

test("budgetMinor accepts 0 and 100000 and refuses -1 and 100001", () => {
  assert.equal(checkBuildSpec({ ...good(), budgetMinor: 0 }).ok, true);
  assert.equal(checkBuildSpec({ ...good(), budgetMinor: 100000 }).ok, true);
  for (const v of [-1, 100001]) {
    assert.deepEqual(errorsOf({ ...good(), budgetMinor: v }), [
      "budgetMinor must be a whole number from 0 to 100000",
    ]);
  }
});

test("budgetMinor refuses fractions, NaN, Infinity and text", () => {
  for (const v of [0.5, NaN, Infinity, "500", null]) {
    assert.deepEqual(errorsOf({ ...good(), budgetMinor: v }), [
      "budgetMinor must be a whole number from 0 to 100000",
    ]);
  }
});

test("a valid spec is returned unchanged", () => {
  const input = good();
  assert.deepEqual(checkBuildSpec(input), { ok: true, spec: input });
});

test("calling twice with the same input gives the same answer", () => {
  const input = good();
  const first = checkBuildSpec(input);
  const second = checkBuildSpec(input);
  assert.deepEqual(second, first);
});

test("checking a spec does not change the input object", () => {
  const input = { ...good(), jobId: "AB" };
  const before = JSON.parse(JSON.stringify(input));
  errorsOf(input);
  assert.deepEqual(input, before);
});
