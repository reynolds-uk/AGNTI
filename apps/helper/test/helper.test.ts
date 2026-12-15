import { test } from "node:test";
import assert from "node:assert/strict";
import { runJob, UserPool, Refusal, verifiedStop, checkConfig } from "../src/index.ts";
import { config, fakeMac, manifest } from "./fake-mac.ts";
import { SANDBOX_RUNTIME_CLI } from "../../../packages/isolation/src/index.ts";

const job = { manifest: manifest(), argv: ["/opt/engine/bin/run", "--brief", "brief.md"] };

async function refused(p: Promise<unknown>, code: string, calls: string[][]) {
  await assert.rejects(p, (e: unknown) => e instanceof Refusal && e.code === code);
  // Nothing started: no command ran as a job user.
  assert.ok(!calls.some((c) => c[0] === "/usr/bin/sudo" && c.includes("/usr/bin/env")), "no job was started");
}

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

test("R1.4: firewall off, or its rules not loaded: refused, nothing started", async () => {
  for (const [over, code] of [[{ firewallOn: false }, "firewall-off"], [{ anchorRules: 0 }, "firewall-rules-missing"]] as const) {
    const { sys, calls } = fakeMac(over);
    await refused(runJob(config(), sys, new UserPool(["jobuser1"]), job), code, calls);
  }
});

test("R1.2: job user missing, root or an administrator: refused, nothing started, user not lost", async () => {
  for (const [users, code] of [
    [{}, "job-user-missing"],
    [{ jobuser1: { uid: 0, groups: ["wheel"] } }, "job-user-is-root"],
    [{ jobuser1: { uid: 601, groups: ["staff", "admin"] } }, "job-user-is-admin"],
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
});

test("R1.2: every job runs as its job user AND inside the pinned sandbox runtime, with NO_PROXY cleared", async () => {
  let seen: string[] = [];
  const { sys, files } = fakeMac({ jobRun: (argv) => { seen = argv; return { code: 0, stdout: "ok\n", stderr: "", timedOut: false }; } });
  const r = await runJob(config(), sys, new UserPool(["jobuser1"]), job);
  assert.equal(r.exitCode, 0);
  assert.deepEqual(seen.slice(0, 5), ["-u", "jobuser1", "--", "/usr/bin/env", "-i"]);
  assert.ok(seen.includes(`/opt/sandbox/${SANDBOX_RUNTIME_CLI}`), "runs the pinned program");
  assert.equal(seen[seen.indexOf("--settings") + 1], "/srv/work/.research-0001.sandbox.json");
  assert.ok(seen[seen.indexOf("-c") + 1].startsWith("NO_PROXY= no_proxy= exec '/opt/engine/bin/run'"));
  assert.ok(seen.includes("HOME=/srv/work/research-0001/home"));
  const settings = JSON.parse(files.get("/srv/work/.research-0001.sandbox.json")!);
  assert.equal(settings.network.allowLocalBinding, false);
  assert.deepEqual(settings.network.allowedDomains, ["127.0.0.1:4320", "127.0.0.1:8888"]);
  assert.deepEqual(settings.filesystem.allowWrite, ["/srv/work/research-0001"]);
});

test("R2.3: the job's output is masked before it is written to evidence", async () => {
  const key = `agk_${"Zx9".repeat(12)}`;
  const { sys, files } = fakeMac({ jobRun: () => ({ code: 0, stdout: `HTTP_PROXY=${"http"}://${"u-1f2e"}:${"p-9d8c7b"}@localhost:6001\nmy key ${key}\n`, stderr: "", timedOut: false }) });
  await runJob(config(), sys, new UserPool(["jobuser1"]), { ...job, gatewayKey: key });
  const ev = files.get("/srv/work/research-0001/evidence/run.txt")!;
  assert.ok(ev.includes("localhost:6001"));
  for (const secret of ["u-1f2e", "p-9d8c7b", key]) assert.ok(!ev.includes(secret), `left in: ${secret}`);
  for (const [path, text] of files) assert.ok(!text.includes(key), `key written to ${path}`);
});

test("R4: stop kills every process of the user, ends its launchd session, sweeps as root, deletes home", async () => {
  const { sys, state, calls } = fakeMac();
  state.procs[601] = ["412 engine", "413 nohup child"];
  state.launchd[601] = ["98 distnoted", "99 contactsd"];
  state.sockets[601] = ["engine 412 jobuser1 TCP 127.0.0.1:50000 (LISTEN)"];
  state.homes.add("/srv/work/research-0001/home");
  const r = await verifiedStop(config(), sys, "jobuser1", 601, "/srv/work/research-0001");
  assert.equal(r.verified, true, r.left.join("; "));
  assert.deepEqual(r.points, { processes: true, sockets: true, filesOutside: true, homeDeleted: true });
  assert.ok(calls.some((c) => c.join(" ") === "/usr/bin/sudo -n /bin/launchctl bootout user/601"));
  assert.ok(calls.some((c) => c[2] === "/usr/bin/find" && c[0] === "/usr/bin/sudo"), "the sweep runs privileged");
  assert.ok(r.tookMs <= 10_000);
});

test("R4: a file left outside the job folder, or a process that will not die, fails the stop within 10 s", async () => {
  const one = fakeMac();
  one.state.filesOutside[601] = ["/private/tmp/left-behind.txt"];
  const a = await verifiedStop(config(), one.sys, "jobuser1", 601, "/srv/work/j");
  assert.equal(a.verified, false);
  assert.equal(a.points.filesOutside, false);
  assert.ok(a.left.some((l) => l.includes("left-behind")));
  assert.ok(a.tookMs >= 10_000 && a.tookMs < 11_000);

  const two = fakeMac();
  two.state.procs[601] = ["500 stubborn"];
  two.state.stubborn[601] = 1000;
  const b = await verifiedStop(config(), two.sys, "jobuser1", 601, "/srv/work/j");
  assert.equal(b.verified, false);
  assert.equal(b.points.processes, false);
});

test("R4: a process that dies on the second kill still stops in time", async () => {
  const { sys, state } = fakeMac();
  state.procs[601] = ["500 slow"];
  state.stubborn[601] = 1;
  const r = await verifiedStop(config(), sys, "jobuser1", 601, "/srv/work/j");
  assert.equal(r.verified, true);
});

test("R4: a broken check is not a clean one", async () => {
  const { sys } = fakeMac();
  const broken = { ...sys, run: async (cmd: string, args: string[]) => (args.includes("/usr/sbin/lsof") ? { code: 2, stdout: "", stderr: "lsof: failed", timedOut: false } : sys.run(cmd, args)) };
  const r = await verifiedStop(config({ stopWithinMs: 500 }), broken, "jobuser1", 601, "/srv/work/j");
  assert.equal(r.verified, false);
  assert.equal(r.points.sockets, false);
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
  const a = fakeMac();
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

test("extra job variables cannot replace HOME, PATH or a proxy variable", async () => {
  for (const k of ["HOME", "PATH", "NO_PROXY", "https_proxy", "lower"]) {
    const { sys } = fakeMac();
    await assert.rejects(runJob(config(), sys, new UserPool(["jobuser1"]), { ...job, env: { [k]: "x" } }), (e: unknown) => e instanceof Refusal);
  }
  let seen: string[] = [];
  const { sys } = fakeMac({ jobRun: (argv) => { seen = argv; return { code: 0, stdout: "", stderr: "", timedOut: false }; } });
  await runJob(config(), sys, new UserPool(["jobuser1"]), { ...job, env: { P_SEARCH: "8888" } });
  assert.ok(seen.includes("P_SEARCH=8888"));
});
