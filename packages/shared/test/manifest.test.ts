import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkManifest, validate, canMove, STAGES, NEXT } from "../src/index.ts";

const example = () => JSON.parse(readFileSync(new URL("../examples/manifest.example.json", import.meta.url), "utf8"));

test("the example manifest is valid", () => {
  const r = checkManifest(example());
  assert.equal(r.ok, true, JSON.stringify(r));
});

test("anything not declared is denied, at every level", () => {
  const top = { ...example(), shell: true };
  const r1 = checkManifest(top);
  assert.equal(r1.ok, false);
  if (!r1.ok) assert.match(r1.problems[0].message, /not allowed/);

  const deep = example();
  deep.environment.internet = "open";
  assert.equal(checkManifest(deep).ok, false);
});

test("the open internet cannot be asked for", () => {
  const m = example();
  m.environment.network = "internet";
  assert.equal(checkManifest(m).ok, false);
});

test("writing outside the job folder is refused", () => {
  for (const bad of ["../home", "/etc", "context", "workspace/../../x", "output/..", "workspace/./x"]) {
    const m = example();
    m.authority.write = [bad];
    assert.equal(checkManifest(m).ok, false, bad);
  }
});

test("a missing budget or deadline is refused", () => {
  for (const key of ["budget", "deadline", "authority", "engine"]) {
    const m = example();
    delete m[key];
    assert.equal(checkManifest(m).ok, false, key);
  }
});

test("budget must be a whole number within the cap", () => {
  for (const v of [-1, 1.5, 100001, "100"]) {
    const m = example();
    m.budget.limitMinor = v;
    assert.equal(checkManifest(m).ok, false, String(v));
  }
});

test("a deadline without a time zone is refused", () => {
  const m = example();
  m.deadline = "2026-12-16 06:00";
  assert.equal(checkManifest(m).ok, false);
});

test("the validator refuses a schema keyword it does not enforce", () => {
  assert.throws(() => validate({ oneOf: [] }, 1), /not supported/);
});

test("stages: finished jobs cannot move, and running must be verified before done", () => {
  for (const s of STAGES) for (const t of NEXT[s]) assert.ok(STAGES.includes(t));
  assert.equal(canMove("running", "done"), false);
  assert.equal(canMove("running", "verifying"), true);
  assert.equal(canMove("done", "running"), false);
  assert.equal(canMove("cancelled", "running"), false);
});

test("ordinary paths inside the job folder are allowed", () => {
  const m = example();
  m.authority.write = ["workspace/src", "output/report.md", "workspace/.hidden"];
  m.authority.read = ["context/AGENTS.md"];
  assert.equal(checkManifest(m).ok, true);
});
