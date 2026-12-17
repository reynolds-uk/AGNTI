import { test } from "node:test";
import assert from "node:assert/strict";
import { runJob, UserPool, Refusal, verifiedStop, checkConfig } from "../src/index.ts";
import { config, fakeMac, manifest, PRIV } from "./fake-mac.ts";
import type { JobCall } from "./fake-mac.ts";

const job = { manifest: manifest(), argv: ["/opt/engine/bin/run", "--brief", "brief.md"] };
const jobDir = "/srv/work/research-0001";

async function refused(p: Promise<unknown>, code: string, calls: string[][]) {
  await assert.rejects(p, (e: unknown) => e instanceof Refusal && e.code === code);
  // Nothing started: no program ran as a job user.
  assert.ok(!calls.some((c) => c[0] === "as"), "no job was started");
}

test("M1: every root action goes through agnti-priv, and nothing else goes through sudo", async () => {
  const { sys, calls } = fakeMac();
  await runJob(config(), sys, new UserPool(["jobuser1"]), job);
  const sudo = calls.filter((c) => c[0] === "/usr/bin/sudo");
  assert.ok(sudo.length >= 4, "firewall-check, prepare, run and stop");
  for (const c of sudo) assert.equal(c[2], PRIV, c.join(" "));
  assert.deepEqual(sudo.map((c) => c[3]), ["firewall-check", "prepare", "run", "stop"]);
});

test("R1.2: sandbox runtime missing, wrong version or changed: refused, nothing started", async () => {
  for (const [over, code] of [
    [{ srtVersion: null }, "sandbox-runtime-missing"],
    [{ srtVersion: "0.0.84" }, "sandbox-runtime-wrong-version"],
    [{ srtHash: "b".repeat(64) }, "sandbox-runtime-changed"],
    [{ srtHash: null }, "sandbox-runtime-missing"],
  ] as const) {
    const { sys, calls } = fakeMac(over);
    await refused(runJob(config(), sys, new UserPool(["jobuser1"]), job), code, calls);
  }
});

test("M3: a runtime that is not root-owned throughout, or does not match its tree hash, is refused by agnti-priv", async () => {
  for (const over of [{ runtimeProblems: ["/opt/sandbox/x (not-root-owned)"] }, { runtimeHash: "d".repeat(64) }, { nodeOwnedByRoot: false }]) {
    const { sys, calls } = fakeMac(over);
    await refused(runJob(config(), sys, new UserPool(["jobuser1"]), job), "privileged-refused", calls);
  }
});

test("R1.4 and M5: firewall off, or its rules not the recorded ones: refused, nothing started", async () => {
  for (const [over, code] of [
    [{ firewallOn: false }, "firewall-off"],
    [{ anchorRules: 0 }, "firewall-rules-changed"],
    [{ anchorRules: 5 }, "firewall-rules-changed"],
  ] as const) {
    const { sys, calls } = fakeMac(over);
    await refused(runJob(config(), sys, new UserPool(["jobuser1"]), job), code, calls);
  }
});

test("R1.2: job user missing, root or an administrator: refused, nothing started, user not lost", async () => {
  for (const [users, code] of [
    [{}, "job-user-missing"],
    [{ jobuser1: { uid: 0, gid: 0, groups: ["wheel"] } }, "job-user-is-root"],
    [{ jobuser1: { uid: 601, gid: 20, groups: ["staff", "admin"] } }, "job-user-is-admin"],
  ] as const) {
    const { sys, calls } = fakeMac({ users });
    const pool = new UserPool(["jobuser1"]);
    await refused(runJob(config(), sys, pool, job), code, calls);
    assert.deepEqual(pool.state.free, ["jobuser1"]);
  }
});

test("bad manifest and bad config are refused before anything runs", async () => {
  const { sys, calls } = fakeMac();
  await refused(runJob(config(), sys, new UserPool(["jobuser1"]), { ...job, manifest: { jobId: "x" } }), "bad-manifest", calls);
  await refused(runJob(config(), sys, new UserPool(["jobuser1"]), { ...job, manifest: manifest({ jobId: "../etc" }) }), "bad-manifest", calls);
  await refused(runJob(config({ jobUsers: [] }), sys, new UserPool([]), job), "bad-config", calls);
  assert.ok(checkConfig(config({ stopWithinMs: 60_000 })).some((p) => p.includes("stopWithinMs")));
  assert.ok(checkConfig(config({ privileged: ["/usr/bin/sudo", "-n"] })).some((p) => p.includes("agnti-priv")));
});

test("R1.2: every job runs as its job user AND inside the pinned sandbox runtime, with NO_PROXY cleared", async () => {
  let seen: JobCall | null = null;
  const { sys, rootFiles, made } = fakeMac({ jobRun: (c) => { seen = c; return { code: 0, stdout: "ok\n", stderr: "", timedOut: false }; } });
  const r = await runJob(config(), sys, new UserPool(["jobuser1"]), job);
  assert.equal(r.exitCode, 0);
  const c = seen as unknown as JobCall;
  assert.equal(c.uid, 601);
  assert.equal(c.cmd, "/opt/node/bin/node");
  assert.equal(c.args[0], "/opt/sandbox/dist/cli.js", "runs the pinned program");
  assert.equal(c.args[c.args.indexOf("--settings") + 1], `${jobDir}/sandbox.json`);
  assert.ok(c.args[c.args.indexOf("-c") + 1].startsWith("NO_PROXY= no_proxy= exec '/opt/engine/bin/run'"));
  assert.equal(c.env.HOME, `${jobDir}/home`);
  assert.equal(c.env.PATH, "/usr/bin:/bin");
  const settings = JSON.parse(rootFiles.get(`${jobDir}/sandbox.json`)!);
  assert.equal(settings.network.allowLocalBinding, false);
  assert.deepEqual(settings.network.allowedDomains, ["127.0.0.1:4320", "127.0.0.1:8888"]);
  assert.deepEqual(settings.filesystem.allowWrite, [jobDir]);
  // The settings and the job folder are root's; home/ and work/ the job user's; evidence/ the helper's.
  assert.equal(made.get(`${jobDir}/sandbox.json`)!.uid, 0);
  assert.equal(made.get(jobDir)!.uid, 0);
  assert.equal(made.get(`${jobDir}/work`)!.uid, 601);
  assert.equal(made.get(`${jobDir}/evidence`)!.uid, 501);
});

test("M2 and R2.3: the gateway key never appears on a command line or in a file, and its file is gone once read", async () => {
  const key = `agk_${"Zx9".repeat(12)}`;
  let seen: JobCall | null = null;
  const { sys, files, calls, envFiles } = fakeMac({
    jobRun: (c) => {
      seen = c;
      return { code: 0, stdout: `HTTP_PROXY=${"http"}://${"u-1f2e"}:${"p-9d8c7b"}@localhost:6001\nmy key ${key}\n`, stderr: "", timedOut: false };
    },
  });
  await runJob(config(), sys, new UserPool(["jobuser1"]), { ...job, gatewayKey: key });
  assert.equal((seen as unknown as JobCall).env.AGNTI_GATEWAY_KEY, key, "the job gets its key");
  for (const c of calls) assert.ok(!c.join(" ").includes(key), `key on a command line: ${c[0]} ${c[1] ?? ""}`);
  assert.equal(envFiles.size, 0, "the variables file is removed once read");
  const ev = files.get(`${jobDir}/evidence/run.txt`)!;
  assert.ok(ev.includes("localhost:6001"));
  for (const secret of ["u-1f2e", "p-9d8c7b", key]) assert.ok(!ev.includes(secret), `left in: ${secret}`);
  for (const [path, text] of files) assert.ok(!text.includes(key), `key written to ${path}`);
});

test("R4: stop kills every process of the user, ends its launchd session, sweeps as root, deletes home", async () => {
  const { sys, state, calls, seedJob } = fakeMac();
  seedJob(jobDir, "jobuser1");
  state.procs[601] = ["412 engine", "413 nohup child"];
  state.launchd[601] = ["98 distnoted", "99 contactsd"];
  state.sockets[601] = ["engine 412 jobuser1 TCP 127.0.0.1:50000 (LISTEN)"];
  state.homes.add(`${jobDir}/home`);
  const r = await verifiedStop(config(), sys, "jobuser1", 601, jobDir);
  assert.equal(r.verified, true, r.left.join("; "));
  assert.deepEqual(r.points, { processes: true, sockets: true, filesOutside: true, homeDeleted: true });
  assert.ok(calls.some((c) => c.join(" ") === `/usr/bin/sudo -n ${PRIV} stop jobuser1 research-0001`));
  assert.ok(calls.some((c) => c.join(" ") === "/bin/launchctl bootout user/601"));
  assert.ok(calls.some((c) => c[0] === "/usr/bin/find"), "the sweep ran");
  assert.ok(r.tookMs <= 10_000);
});

test("R4: a file left outside the job folder, or a process that will not die, fails the stop within 10 s", async () => {
  const one = fakeMac();
  one.seedJob("/srv/work/job-1", "jobuser1");
  one.state.filesOutside[601] = ["/private/tmp/left-behind.txt"];
  const a = await verifiedStop(config(), one.sys, "jobuser1", 601, "/srv/work/job-1");
  assert.equal(a.verified, false);
  assert.equal(a.points.filesOutside, false);
  assert.ok(a.left.some((l) => l.includes("left-behind")));
  assert.ok(a.tookMs >= 10_000 && a.tookMs < 11_000);

  const two = fakeMac();
  two.seedJob("/srv/work/job-1", "jobuser1");
  two.state.procs[601] = ["500 stubborn"];
  two.state.stubborn[601] = 1000;
  const b = await verifiedStop(config(), two.sys, "jobuser1", 601, "/srv/work/job-1");
  assert.equal(b.verified, false);
  assert.equal(b.points.processes, false);
});

test("R4: a process that dies on the second kill still stops in time", async () => {
  const { sys, state, seedJob } = fakeMac();
  seedJob("/srv/work/job-1", "jobuser1");
  state.procs[601] = ["500 slow"];
  state.stubborn[601] = 1;
  const r = await verifiedStop(config(), sys, "jobuser1", 601, "/srv/work/job-1");
  assert.equal(r.verified, true);
});

test("R4: a broken check is not a clean one, and neither is a stop agnti-priv refused", async () => {
  const { sys, seedJob } = fakeMac({ broken: "/usr/sbin/lsof" });
  seedJob("/srv/work/job-1", "jobuser1");
  const r = await verifiedStop(config({ stopWithinMs: 500 }), sys, "jobuser1", 601, "/srv/work/job-1");
  assert.equal(r.verified, false);
  assert.equal(r.points.sockets, false);
  const other = fakeMac();
  const s = await verifiedStop(config(), other.sys, "intruder", 601, "/srv/work/job-1");
  assert.equal(s.verified, false);
  assert.ok(s.left[0].includes("not-a-job-user"), s.left[0]);
});

test("R4: lease expiry ends the job and still runs the verified stop", async () => {
  const { sys, state } = fakeMac({ jobRun: () => ({ code: null, stdout: "", stderr: "", timedOut: true }) });
  state.procs[601] = ["700 detached child"];
  const r = await runJob(config(), sys, new UserPool(["jobuser1"]), job);
  assert.equal(r.leaseExpired, true);
  assert.equal(r.stop.verified, true);
});

test("R4: one job per job user; a user whose stop failed is held out of the pool", async () => {
  const pool = new UserPool(["jobuser1", "jobuser2"]);
  const a = fakeMac({}, {}, config({ stopWithinMs: 300 }));
  a.state.filesOutside[601] = ["/private/tmp/x"];
  const r = await runJob(config({ stopWithinMs: 300 }), a.sys, pool, job);
  assert.equal(r.stop.verified, false);
  assert.deepEqual(pool.state, { free: ["jobuser2"], busy: [], held: ["jobuser1"] });
  const p = new UserPool(["jobuser1"]);
  assert.equal(p.lease("one"), "jobuser1");
  assert.equal(p.lease("two"), null);
  const b = fakeMac();
  await assert.rejects(runJob(config(), b.sys, p, job), (e: unknown) => e instanceof Refusal && e.code === "no-free-job-user");
});

test("a failure while setting up still runs the stop, then reports the failure", async () => {
  const { sys, calls } = fakeMac();
  const failing = { ...sys, writeText: () => { throw new Error("disk full"); } };
  await assert.rejects(runJob(config(), failing, new UserPool(["jobuser1"]), job), /disk full/);
  assert.ok(calls.some((c) => c.includes("/bin/launchctl")), "stop ran");
});

test("a refused prepare made nothing, so the stop finds nothing to stop and the user goes back to the pool", async () => {
  const { sys, calls } = fakeMac({}, { deny: ["/Users", "/srv/work", "/Volumes", "/private"] });
  const pool = new UserPool(["jobuser1"]);
  await assert.rejects(runJob(config(), sys, pool, job), (e: unknown) => e instanceof Refusal && e.code === "privileged-refused");
  assert.ok(!calls.some((c) => c[0] === "as"), "nothing ran");
  assert.ok(calls.some((c) => c[0] === "/usr/bin/sudo" && c[3] === "stop"), "the stop was asked");
  assert.ok(!calls.some((c) => c[0] === "/usr/bin/pkill"), "nothing was killed");
  assert.deepEqual(pool.state.free, ["jobuser1"]);
});

test("N1: extra job variables must start AGNTI_ and cannot replace the key", async () => {
  for (const k of ["HOME", "PATH", "NO_PROXY", "https_proxy", "lower", "AGNTI_GATEWAY_KEY", "NODE_OPTIONS", "P_SEARCH"]) {
    const { sys } = fakeMac();
    await assert.rejects(runJob(config(), sys, new UserPool(["jobuser1"]), { ...job, env: { [k]: "x" } }), (e: unknown) => e instanceof Refusal);
  }
  let seen: JobCall | null = null;
  const { sys } = fakeMac({ jobRun: (c) => { seen = c; return { code: 0, stdout: "", stderr: "", timedOut: false }; } });
  await runJob(config(), sys, new UserPool(["jobuser1"]), { ...job, env: { AGNTI_P_SEARCH: "8888" } });
  assert.equal((seen as unknown as JobCall).env.AGNTI_P_SEARCH, "8888");
});
