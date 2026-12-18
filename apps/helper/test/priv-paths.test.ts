import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig, checkUser, checkJobId, jobPaths, PrivError } from "../priv/paths.ts";
import type { PrivConfig } from "../priv/paths.ts";

function good(): Record<string, unknown> {
  return {
    workRoot: "/opt/agnti-jobs",
    jobUsers: ["jobuser1", "jobuser2"],
    runtimeDir: "/opt/agnti-runtime",
    runtimeCli: "/opt/agnti-runtime/dist/cli.js",
    runtimeTreeSha256: "a".repeat(64),
    node: "/opt/agnti-node/bin/node",
    firewallAnchor: "agnti.jobs",
    firewallRulesSha256: "b".repeat(64),
    doors: { gatewayPort: 4320, searchPort: 8888 },
    deny: ["/Users", "/opt/agnti-jobs"],
    readOnly: ["/opt/agnti-engines"],
    sweepRoots: ["/Users", "/private/tmp"],
    sweepPrune: [],
    stopWithinMs: 10000,
  };
}

function parses(value: Record<string, unknown>): PrivConfig {
  return parseConfig(JSON.stringify(value));
}

function badConfig(value: Record<string, unknown>) {
  assert.throws(() => parses(value), (e: unknown) => e instanceof PrivError && e.code === "bad-config");
}

test("a good config parses", () => {
  const c = parseConfig(JSON.stringify(good()));
  assert.equal(c.workRoot, "/opt/agnti-jobs");
  assert.deepEqual(c.jobUsers, ["jobuser1", "jobuser2"]);
  assert.equal(c.runtimeDir, "/opt/agnti-runtime");
  assert.equal(c.runtimeTreeSha256, "a".repeat(64));
  assert.equal(c.node, "/opt/agnti-node/bin/node");
  assert.equal(c.firewallAnchor, "agnti.jobs");
  assert.equal(c.firewallRulesSha256, "b".repeat(64));
});

test("bad config text is refused", () => {
  for (const text of ["", "{", "[]", "null", "\"x\""]) {
    assert.throws(() => parseConfig(text), (e: unknown) => e instanceof PrivError && e.code === "bad-config");
  }
});

test("relative paths and paths with .. are refused", () => {
  badConfig({ ...good(), workRoot: "opt/agnti-jobs" });
  badConfig({ ...good(), runtimeDir: "runtime" });
  badConfig({ ...good(), node: "bin/node" });
  badConfig({ ...good(), workRoot: "/opt/../etc" });
  badConfig({ ...good(), runtimeDir: "/opt/agnti/../runtime" });
  badConfig({ ...good(), node: "/opt/node/.." });
});

test("the user list must be non-empty, well-formed, without root or repeats", () => {
  badConfig({ ...good(), jobUsers: [] });
  badConfig({ ...good(), jobUsers: ["JobUser"] });
  badConfig({ ...good(), jobUsers: ["user/name"] });
  badConfig({ ...good(), jobUsers: ["root"] });
  badConfig({ ...good(), jobUsers: ["jobuser1", "jobuser1"] });
  badConfig({ ...good(), jobUsers: "jobuser1" });
});

test("hashes must be 64 lower-case hex characters", () => {
  badConfig({ ...good(), runtimeTreeSha256: "a".repeat(63) });
  badConfig({ ...good(), runtimeTreeSha256: "A".repeat(64) });
  badConfig({ ...good(), runtimeTreeSha256: "g".repeat(64) });
  badConfig({ ...good(), firewallRulesSha256: "b".repeat(65) });
  badConfig({ ...good(), firewallRulesSha256: "B".repeat(64) });
  badConfig({ ...good(), firewallRulesSha256: "z".repeat(64) });
});

test("unknown and missing keys are refused", () => {
  badConfig({ ...good(), extra: "no" });
  const missing = good();
  delete missing.node;
  badConfig(missing);
});

test("checkUser refuses root, an unknown user and a user with /", () => {
  const c = parses(good());
  assert.equal(checkUser(c, "jobuser1"), "jobuser1");
  for (const user of ["root", "nobody", "jobuser1/x"]) {
    assert.throws(() => checkUser(c, user), (e: unknown) => e instanceof PrivError && e.code === "not-a-job-user");
  }
});

test("checkJobId refuses ../x, A1 and ab", () => {
  assert.equal(checkJobId("research-0001"), "research-0001");
  for (const id of ["../x", "A1", "ab", ""]) {
    assert.throws(() => checkJobId(id), (e: unknown) => e instanceof PrivError && e.code === "bad-job-id");
  }
});

test("jobPaths gives the seven paths for research-0001", () => {
  const c = parses(good());
  assert.deepEqual(jobPaths(c, "research-0001"), {
    dir: "/opt/agnti-jobs/research-0001",
    home: "/opt/agnti-jobs/research-0001/home",
    work: "/opt/agnti-jobs/research-0001/work",
    evidence: "/opt/agnti-jobs/research-0001/evidence",
    settings: "/opt/agnti-jobs/research-0001/sandbox.json",
    env: "/opt/agnti-jobs/research-0001/job.env",
    keyId: "/opt/agnti-jobs/research-0001/gateway-key-id",
  });
  assert.throws(() => jobPaths(c, "../x"), (e: unknown) => e instanceof PrivError && e.code === "bad-job-id");
});

test("sweepPrune: required, and each entry one named folder strictly inside a sweep root, away from the jobs folder", () => {
  const missing = good();
  delete missing.sweepPrune;
  badConfig(missing);
  const deep = "/Users/example/jobuser1/Library/Protected";
  assert.deepEqual(parses({ ...good(), sweepPrune: [deep, "/private/tmp/held/inner/"] }).sweepPrune, [deep, "/private/tmp/held/inner"]);
  for (const prune of [
    ["/private/tmp"],                     // a sweep root itself
    ["/private"],                         // holds a sweep root
    ["/opt/elsewhere/x"],                 // not inside any sweep root
    ["/Users/example/x", "/Users/example/x"],             // repeated
    ["/Users/example/*/Library"],                 // a pattern, not a folder
    ["/Users/example/a[b]"],
    ["/Users/example/a?"],
    ["/Users/example/a\\b"],
    ["/Users/example/a\nb"],
    ["/Users/example/../private/x"],
    ["Users/x"],
    "/Users/example/x",
  ]) badConfig({ ...good(), sweepPrune: prune });
  // nowhere near the jobs folder: with /opt as a sweep root, the jobs folder and anything in or around it is refused
  const wide = { ...good(), sweepRoots: ["/Users", "/opt"] };
  for (const prune of [["/opt/agnti-jobs"], ["/opt/agnti-jobs/job-1"]]) badConfig({ ...wide, sweepPrune: prune });
  assert.deepEqual(parses({ ...wide, sweepPrune: ["/opt/agnti-runtime/x"] }).sweepPrune, ["/opt/agnti-runtime/x"]);
});
