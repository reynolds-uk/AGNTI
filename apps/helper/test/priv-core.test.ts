// agnti-priv's own checks (Review H3, H4 and M2), run against the fake machine. Invented users and paths only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config, fakeMac } from "./fake-mac.ts";
import { loadConfig } from "../priv/agnti-priv.ts";
import { runtimeTempVars } from "../priv/runtime-env.ts";

const DIR = "/srv/work/job-1";

function goodSettings(over: Record<string, unknown> = {}) {
  return {
    network: { allowedDomains: ["127.0.0.1:4320", "127.0.0.1:8888"], deniedDomains: [], allowLocalBinding: false },
    filesystem: { denyRead: ["/Users", "/srv/work", "/Volumes"], allowRead: [DIR, "/opt/sandbox", "/opt/node"], allowWrite: [DIR], denyWrite: ["/opt/sandbox"] },
    ...over,
  };
}
const input = (settings: unknown, env: Record<string, string> = {}) => JSON.stringify({ settings, env });

async function refusedWith(p: Promise<{ code: number | null; stderr: string }>, code: string) {
  const r = await p;
  assert.equal(r.code, 10, r.stderr);
  assert.match(r.stderr, new RegExp(`^refused ${code}:`), r.stderr);
}

test("H3: stop for a user who is not a job user, or for root, is refused and changes nothing", async () => {
  for (const user of ["david", "root", "builder"]) {
    const m = fakeMac();
    await refusedWith(m.priv(["stop", user, "job-1"], undefined), "not-a-job-user");
    assert.ok(!m.calls.some((c) => c[0] === "/usr/bin/pkill"), "nothing was killed");
  }
});

test("H3: a job id with ../ or other bad characters is refused", async () => {
  for (const id of ["../etc", "a/b", "AB", "x", "job 1"]) {
    const m = fakeMac();
    await refusedWith(m.priv(["prepare", "jobuser1", id], input(goodSettings())), "bad-job-id");
    assert.equal(m.made.size, 1, "only the work folder exists");
  }
});

test("H3: settings with a third door, a local binding, a wider read or write, or a missing denied folder are refused", async () => {
  const cases: [string, unknown][] = [
    ["third door", goodSettings({ network: { allowedDomains: ["127.0.0.1:4320", "127.0.0.1:8888", "127.0.0.1:22"], deniedDomains: [], allowLocalBinding: false } })],
    ["another port", goodSettings({ network: { allowedDomains: ["127.0.0.1:11434"], deniedDomains: [], allowLocalBinding: false } })],
    ["outside host", goodSettings({ network: { allowedDomains: ["example.com"], deniedDomains: [], allowLocalBinding: false } })],
    ["local binding", goodSettings({ network: { allowedDomains: [], deniedDomains: [], allowLocalBinding: true } })],
    ["binding missing", goodSettings({ network: { allowedDomains: [], deniedDomains: [] } })],
    ["read a person's folder", goodSettings({ filesystem: { denyRead: ["/Users", "/srv/work", "/Volumes"], allowRead: [DIR, "/Users/example"], allowWrite: [DIR], denyWrite: [] } })],
    ["read the whole work root", goodSettings({ filesystem: { denyRead: ["/Users", "/srv/work", "/Volumes"], allowRead: [DIR, "/srv/work"], allowWrite: [DIR], denyWrite: [] } })],
    ["write elsewhere", goodSettings({ filesystem: { denyRead: ["/Users", "/srv/work", "/Volumes"], allowRead: [DIR], allowWrite: ["/srv/work"], denyWrite: [] } })],
    ["two writable", goodSettings({ filesystem: { denyRead: ["/Users", "/srv/work", "/Volumes"], allowRead: [DIR], allowWrite: [DIR, "/opt/engine"], denyWrite: [] } })],
    ["denied folder dropped", goodSettings({ filesystem: { denyRead: ["/srv/work"], allowRead: [DIR], allowWrite: [DIR], denyWrite: [] } })],
    ["a dot-dot path", goodSettings({ filesystem: { denyRead: ["/Users", "/srv/work", "/Volumes"], allowRead: [DIR, `${DIR}/../other`], allowWrite: [DIR], denyWrite: [] } })],
    ["an extra key", { ...goodSettings(), extra: true }],
    ["no settings", undefined],
  ];
  for (const [what, s] of cases) {
    const m = fakeMac();
    const r = await m.priv(["prepare", "jobuser1", "job-1"], input(s));
    assert.equal(r.code, 10, `${what}: ${r.stderr}`);
    assert.match(r.stderr, /^refused bad-settings:/, `${what}: ${r.stderr}`);
    assert.equal(m.made.size, 1, `${what}: nothing was made`);
  }
});

test("prepare with good settings makes the folders, writes the settings as root, and keeps the variables in a 600 file", async () => {
  const key = `agk_${"q7".repeat(16)}`;
  const m = fakeMac();
  const r = await m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings(), { AGNTI_GATEWAY_KEY: key }));
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(m.made.get(DIR), { uid: 0, mode: 0o755, kind: "dir" });
  assert.equal(m.made.get(`${DIR}/home`)!.uid, 601);
  assert.equal(m.made.get(`${DIR}/home`)!.mode, 0o700);
  assert.equal(m.made.get(`${DIR}/sandbox.json`)!.uid, 0);
  assert.deepEqual(m.made.get(`${DIR}/job.env`), { uid: 0, mode: 0o600, kind: "file" });
  assert.ok(m.envFiles.get(`${DIR}/job.env`)!.includes(key));
  // Twice is refused: a job's folder is made once.
  await refusedWith(m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings())), "job-exists");
});

test("prepare refuses variables that would replace HOME, PATH, TMPDIR or a proxy, or hold a newline", async () => {
  for (const env of [{ HOME: "/x" }, { PATH: "/x" }, { TMPDIR: "/x" }, { HTTPS_PROXY: "x" }, { lower: "x" }, { AGNTI_GOOD: "a\nb" }, { AGNTI_HTTP_PROXY: "x" }]) {
    const m = fakeMac();
    await refusedWith(m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings(), env)), "bad-env");
  }
});

test("H4: a changed runtime, a runtime not owned by root, a Node not owned by root, or changed firewall rules are refused", async () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ runtimeHash: "e".repeat(64) }, "runtime-changed"],
    [{ runtimeProblems: ["/opt/sandbox/lib (group-or-other-writable)"] }, "runtime-not-root-owned"],
    [{ nodeOwnedByRoot: false }, "node-not-root-owned"],
    [{ anchorRules: 1 }, "firewall-rules-changed"],
    [{ firewallOn: false }, "firewall-off"],
  ];
  for (const [over, code] of cases) {
    for (const verb of [["check"], ["prepare", "jobuser1", "job-1"]]) {
      const m = fakeMac(over);
      await refusedWith(m.priv(verb, input(goodSettings())), code);
    }
  }
});

test("H4: rules that differ from the hash recorded at install are refused", async () => {
  const m = fakeMac({}, { firewallRulesSha256: "f".repeat(64) });
  await refusedWith(m.priv(["firewall-check"], undefined), "firewall-rules-changed");
});

test("run refuses a job that agnti-priv did not prepare, a bad lease and a relative program", async () => {
  const m = fakeMac();
  await refusedWith(m.priv(["run", "jobuser1", "job-1", "60", "--", "/bin/true"], undefined), "not-prepared");
  await m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings()));
  await refusedWith(m.priv(["run", "jobuser1", "job-1", "0", "--", "/bin/true"], undefined), "bad-lease");
  await refusedWith(m.priv(["run", "jobuser1", "job-1", "99999999", "--", "/bin/true"], undefined), "bad-lease");
  await refusedWith(m.priv(["run", "jobuser1", "job-1", "60", "--", "true"], undefined), "bad-command");
  await refusedWith(m.priv(["run", "jobuser2", "job-1", "60", "--", "/bin/true"], undefined), "not-prepared");
  assert.equal(m.envFiles.size, 1, "a refused run leaves the variables for the right user");
  await refusedWith(m.priv(["stop", "jobuser2", "job-1"], undefined), "not-this-users-job");
  assert.ok(m.state.homes.has(`${DIR}/home`), "another user's stop removed nothing");
});

test("M2: run reads the variables once, then removes them; a second run finds nothing", async () => {
  const key = `agk_${"w3".repeat(16)}`;
  const m = fakeMac({ jobRun: (c) => ({ code: c.env.AGNTI_GATEWAY_KEY === key ? 0 : 9, stdout: "", stderr: "", timedOut: false }) });
  await m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings(), { AGNTI_GATEWAY_KEY: key }));
  const r = await m.priv(["run", "jobuser1", "job-1", "60", "--", "/opt/engine/bin/run"], undefined);
  assert.equal(r.code, 0, "the job saw its key");
  assert.equal(m.envFiles.size, 0);
  await refusedWith(m.priv(["run", "jobuser1", "job-1", "60", "--", "/opt/engine/bin/run"], undefined), "not-prepared");
  for (const c of m.calls) assert.ok(!c.join(" ").includes(key));
});

test("run gives the job its own home/tmp as its temp folder, in TMPDIR and in the sandbox runtime's own names", async () => {
  const names = Object.keys(runtimeTempVars("/x"));
  const jobHome = `${DIR}/home`;
  const tmp = `${jobHome}/tmp`;
  assert.ok(names.length >= 1, "the runtime's names are listed");
  let seen: Record<string, string> = {};
  const m = fakeMac({ jobRun: (c) => { seen = c.env; return { code: 0, stdout: "", stderr: "", timedOut: false }; } });
  await m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings(), { AGNTI_A: "1" }));
  const r = await m.priv(["run", "jobuser1", "job-1", "60", "--", "/opt/engine/bin/run"], undefined);
  assert.equal(r.code, 0);
  assert.equal(seen.HOME, jobHome);
  assert.equal(seen.TMPDIR, tmp);
  for (const n of names) assert.equal(seen[n], tmp, n);
  assert.equal(seen.AGNTI_A, "1");
  assert.deepEqual(m.made.get(tmp), { uid: 601, mode: 0o700, kind: "dir" }, "prepare made the folder, the job user's own");
});

test("a job's variables cannot set the sandbox runtime's temp names", async () => {
  for (const n of Object.keys(runtimeTempVars("/x"))) {
    const m = fakeMac();
    await refusedWith(m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings(), { [n]: "/tmp" })), "bad-env");
  }
});

test("a lease that runs out gives exit 124", async () => {
  const m = fakeMac({ jobRun: () => ({ code: null, stdout: "", stderr: "", timedOut: true }) });
  await m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings()));
  const r = await m.priv(["run", "jobuser1", "job-1", "5", "--", "/bin/true"], undefined);
  assert.equal(r.code, 124);
});

test("the lease ends the whole job: every process of the job user is killed and its launchd jobs ended, not only the first", async () => {
  // P3 tests on the workshop machine (18th December): the job's own processes outlived the lease by 10 minutes.
  const m = fakeMac({ procs: { 601: ["sh", "sleep 600"] }, launchd: { 601: ["agnti.probe.1"] }, jobRun: () => ({ code: null, stdout: "", stderr: "", timedOut: true }) });
  await m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings()));
  const r = await m.priv(["run", "jobuser1", "job-1", "5", "--", "/bin/true"], undefined);
  assert.equal(r.code, 124);
  assert.equal(r.stderr, "lease expired\n");
  const after = m.calls.slice(m.calls.findIndex((c) => c[0] === "as"));
  assert.ok(after.some((c) => c[0] === "/usr/bin/pkill" && c.join(" ") === "/usr/bin/pkill -KILL -U 601"), "every process of uid 601");
  assert.ok(after.some((c) => c[0] === "/bin/launchctl" && c[2] === "user/601"));
  assert.deepEqual(m.state.procs[601], undefined);
});

test("a job that ends before its lease is not killed by run (the stop does that)", async () => {
  const m = fakeMac({ procs: { 601: ["left behind"] } });
  await m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings()));
  const r = await m.priv(["run", "jobuser1", "job-1", "5", "--", "/bin/true"], undefined);
  assert.equal(r.code, 0);
  assert.ok(!m.calls.some((c) => c[0] === "/usr/bin/pkill"));
});

test("a lease that runs out and leaves a process that will not die says so (the stop will hold the user)", async () => {
  const m = fakeMac({ procs: { 601: ["stuck"] }, stubborn: { 601: 99 }, jobRun: () => ({ code: null, stdout: "", stderr: "", timedOut: true }) });
  await m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings()));
  const r = await m.priv(["run", "jobuser1", "job-1", "5", "--", "/bin/true"], undefined);
  assert.equal(r.code, 124);
  assert.match(r.stderr, /^lease expired; the job user still has processes: stuck\n$/);
});

test("unknown verbs and wrong argument counts print the usage and exit 2", async () => {
  for (const args of [[], ["sudo"], ["stop", "jobuser1"], ["run", "jobuser1", "job-1", "60", "/bin/true"], ["check", "extra"]]) {
    const r = await fakeMac().priv(args, undefined);
    assert.equal(r.code, 2, args.join(" "));
    assert.match(r.stderr, /^usage: agnti-priv/);
  }
});

test("the config must be root-owned with its folder; one owned by anyone else is refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-priv-"));
  try {
    mkdirSync(join(dir, "etc"));
    const file = join(dir, "etc", "config.json");
    writeFileSync(file, "{}", { mode: 0o644 });
    // In a test we are not root, so this is always someone else's file.
    assert.throws(() => loadConfig(file), /root-owned/);
    assert.throws(() => loadConfig(join(dir, "missing", "config.json")), /missing/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the helper's config used in these tests is accepted by agnti-priv's own parser", async () => {
  const { parseConfig } = await import("../priv/paths.ts");
  const { privConfig } = await import("./fake-mac.ts");
  const c = privConfig(config());
  assert.deepEqual(parseConfig(JSON.stringify(c)), c);
});

test("N1: only AGNTI_ variables are allowed; NODE_OPTIONS and the like are refused and nothing is made", async () => {
  for (const name of ["NODE_OPTIONS", "NODE_PATH", "NODE_EXTRA_CA_CERTS", "DYLD_INSERT_LIBRARIES", "SRT_ANYTHING", "LANG", "P_SEARCH"]) {
    const m = fakeMac();
    const r = await m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings(), { [name]: "--require /x.js" }));
    assert.equal(r.code, 10, name);
    assert.match(r.stderr, /^refused bad-env: .*only AGNTI_ names/, `${name}: ${r.stderr}`);
    assert.equal(m.made.size, 1, `${name}: nothing was made`);
  }
  const ok = fakeMac();
  const key = `agk_${"n1".repeat(16)}`;
  assert.equal((await ok.priv(["prepare", "jobuser1", "job-1"], input(goodSettings(), { AGNTI_GATEWAY_KEY: key }))).code, 0);
});

test("S1: stop refuses another user's job even after its home is gone", async () => {
  const m = fakeMac();
  await m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings()));
  m.made.delete(`${DIR}/home`);
  m.state.homes.delete(`${DIR}/home`);
  await refusedWith(m.priv(["stop", "jobuser2", "job-1"], undefined), "not-this-users-job");
  assert.ok(!m.calls.some((c) => c[0] === "/usr/bin/pkill"), "nothing was killed");
  const own = await m.priv(["stop", "jobuser1", "job-1"], undefined);
  assert.equal(own.code, 0, own.stderr);
});

test("S2: agnti-priv refuses a job user who is an administrator, whatever the helper said", async () => {
  const m = fakeMac({ users: { jobuser1: { uid: 601, gid: 20, groups: ["staff", "admin"] }, jobuser2: { uid: 602, gid: 20, groups: ["staff"] } } });
  await refusedWith(m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings())), "job-user-is-admin");
  await refusedWith(m.priv(["stop", "jobuser1", "job-1"], undefined), "job-user-is-admin");
});

test("stop acts only on a job agnti-priv prepared: no folder means nothing to stop, a folder without its owner note is refused", async () => {
  const m = fakeMac();
  m.state.procs[601] = ["412 another job"];
  await refusedWith(m.priv(["stop", "jobuser1", "made-up-id"], undefined), "nothing-prepared");
  assert.ok(!m.calls.some((c) => c[0] === "/usr/bin/pkill"), "a made-up id kills nothing");
  await m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings()));
  m.made.delete(`${DIR}/owner`);
  m.rootFiles.delete(`${DIR}/owner`);
  await refusedWith(m.priv(["stop", "jobuser1", "job-1"], undefined), "no-owner-note");
  assert.ok(!m.calls.some((c) => c[0] === "/usr/bin/pkill"), "nothing was killed");
});

test("the owner note is written right after the job folder, before anything else", async () => {
  const m = fakeMac();
  await m.priv(["prepare", "jobuser1", "job-1"], input(goodSettings()));
  const order = [...m.made.keys()];
  assert.equal(order.indexOf(`${DIR}/owner`), order.indexOf(DIR) + 1);
});
