// Review's J8: on start, jobs a previous run left prepared are stopped first; a stop not verified holds the user.
import { test } from "node:test";
import assert from "node:assert/strict";
import { stopLeftJobs } from "../src/recover.ts";
import type { LeftJobsFs } from "../src/recover.ts";
import { UserPool } from "../src/pool.ts";
import { config, fakeMac } from "./fake-mac.ts";

function fsFor(made: Map<string, { uid: number }>, rootFiles: Map<string, string>, extra: Record<string, string | null> = {}): LeftJobsFs {
  return {
    list: (dir) => [...new Set([...made.keys()].filter((p) => p.startsWith(`${dir}/`)).map((p) => p.slice(dir.length + 1).split("/")[0]))],
    exists: (p) => made.has(p),
    rootText: (p) => (Object.hasOwn(extra, p) ? extra[p] : (made.get(p)?.uid === 0 ? (rootFiles.get(p) ?? "").trim() : null)),
  };
}

test("a job left prepared is stopped through agnti-priv before the door opens; its user goes back", async () => {
  const c = config();
  const fake = fakeMac({}, {}, c);
  fake.seedJob("/srv/work/research-0001", "jobuser1");
  fake.state.procs[601] = ["engine"];
  const pool = new UserPool(c.jobUsers);
  const left = await stopLeftJobs(c, fake.sys, pool, fsFor(fake.made, fake.rootFiles));
  assert.deepEqual(left.map((j) => [j.jobId, j.user, j.verified]), [["research-0001", "jobuser1", true]]);
  assert.ok(fake.calls.some((x) => x[0] === "/usr/bin/sudo" && x[3] === "stop" && x[4] === "jobuser1" && x[5] === "research-0001"));
  assert.equal(fake.state.procs[601], undefined, "its process was killed");
  assert.deepEqual(pool.state.held, []);
});

test("a stop that is not verified holds the user; finished jobs are left alone", async () => {
  const c = config();
  const fake = fakeMac({ procs: { 602: ["engine"] }, stubborn: { 602: 99 } }, {}, c);
  fake.seedJob("/srv/work/research-0002", "jobuser2");
  fake.made.set("/srv/work/research-0003", { uid: 0, mode: 0o755, kind: "dir" });
  fake.made.set("/srv/work/research-0003/evidence", { uid: 501, mode: 0o755, kind: "dir" });
  const pool = new UserPool(c.jobUsers);
  const left = await stopLeftJobs(c, fake.sys, pool, fsFor(fake.made, fake.rootFiles));
  assert.deepEqual(left.map((j) => [j.jobId, j.verified]), [["research-0002", false]]);
  assert.deepEqual(pool.state.held, ["jobuser2"]);
  assert.equal(pool.lease("next-0001"), "jobuser1");
  assert.equal(pool.lease("next-0002"), null);
});

test("an owner note that names no job user is reported for a person, not stopped", async () => {
  const c = config();
  const fake = fakeMac({}, {}, c);
  fake.seedJob("/srv/work/research-0004", "jobuser1");
  const left = await stopLeftJobs(c, fake.sys, new UserPool(c.jobUsers), fsFor(fake.made, fake.rootFiles, { "/srv/work/research-0004/owner": "root" }));
  assert.deepEqual(left, [{ jobId: "research-0004", user: null, verified: false, left: ["its owner note does not name one of the job users"] }]);
  assert.equal(fake.calls.length, 0);
});
