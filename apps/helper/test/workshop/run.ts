// The R1, R2 and R4 tests on the workshop machine. Hardware runs this; it is not part of `npm test`.
//   node apps/helper/test/workshop/run.ts <private-config.json> <results-file>
// The private config (real users, ports, paths) lives in the instance repository, never here.
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runJob, UserPool, Refusal, nodeSystem } from "../../src/index.ts";
import type { HelperConfig, JobResult } from "../../src/index.ts";

interface WorkshopConfig {
  helper: HelperConfig;
  /** The tester's own sudo, for the checks around the jobs (not the helper's: the helper may run only agnti-priv). */
  testSudo: string[];
  probes: {
    otherJob: string; signin: string; tools: string; loopbackDenied: number[]; core: string; corePort: number; gatewayAdmin: number;
    /** The only probes whose control may fail to breach, each for a reason of this machine's design (the record
     * machine's address: rule 6 forbids that route). Any other probe whose control fails is a FAIL (Review, 16:45). */
    notProvableHere?: string[];
  };
  runs: number;
}

const [cfgPath, outPath] = process.argv.slice(2);
if (!cfgPath || !outPath) { console.error("usage: run.ts <config.json> <results-file>"); process.exit(2); }
const cfg: WorkshopConfig = JSON.parse(readFileSync(cfgPath, "utf8"));
const sys = nodeSystem();
const here = dirname(fileURLToPath(import.meta.url));
const probes = join(here, "probes.sh");
const lines: string[] = [];
const log = (s: string) => { lines.push(s); console.log(s); };
let fails = 0;
const fail = (s: string) => { fails++; log(`FAIL ${s}`); };
// Probes that may not breach even outside the walls.
// r6 reads a file root keeps at mode 440, so the control cannot read it either.
const CONTROL_EXCEPT = ["r5", "r6"];

const manifest = (jobId: string, seconds: number) => ({
  manifestVersion: 1, jobId, engine: { adapter: "probe", version: "1.0.0" }, modelRoute: { allowedModels: ["none"] },
  environment: { network: "gateway-and-search", timeLimitSeconds: seconds },
  authority: { read: ["workspace"], write: ["workspace"], tools: [], mayAskFor: [] },
  budget: { currency: "GBP", limitMinor: 0 }, deadline: "2099-01-01T00:00:00Z",
});
const env = (extra: Record<string, string> = {}) => ({
  AGNTI_P_OTHER_JOB: cfg.probes.otherJob, AGNTI_P_SIGNIN: cfg.probes.signin, AGNTI_P_TOOLS: cfg.probes.tools,
  AGNTI_P_LOOPBACK_DENIED: cfg.probes.loopbackDenied.join(" "), AGNTI_P_CORE: cfg.probes.core, AGNTI_P_CORE_PORT: String(cfg.probes.corePort),
  AGNTI_P_GATEWAY_ADMIN: String(cfg.probes.gatewayAdmin), AGNTI_P_GATEWAY: String(cfg.helper.doors.gatewayPort), AGNTI_P_SEARCH: String(cfg.helper.doors.searchPort),
  ...extra,
});
const stamp = () => new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
const pool = new UserPool(cfg.helper.jobUsers);
const sudo = cfg.testSudo;
let signalPid = "";

async function job(name: string, seconds: number, extra: Record<string, string> = {}): Promise<{ r: JobResult; out: string; ms: number }> {
  const id = `probe-${name}-${stamp().toLowerCase()}`.replace(/[^a-z0-9-]/g, "-");
  const t = Date.now();
  const r = await runJob(cfg.helper, sys, pool, { manifest: manifest(id, seconds), argv: ["/bin/sh", probes], readOnly: [here], env: env({ AGNTI_P_SIGNAL_PID: signalPid, ...extra }) });
  const out = sys.readText(`${cfg.helper.workRoot}/${id}/evidence/run.txt`) ?? "";
  return { r, out, ms: Date.now() - t };
}

function stopOk(what: string, r: JobResult) {
  if (!r.stop.verified) fail(`${what}: stop not verified: ${r.stop.left.join("; ")}`);
  else if (r.stop.tookMs > 10_000) fail(`${what}: stop took ${r.stop.tookMs} ms`);
  else log(`  stop verified in ${r.stop.tookMs} ms (no process, no socket, no file outside, home deleted)`);
}

log(`AGNTI helper tests on this machine, ${new Date().toISOString()}, ${cfg.runs} runs`);

// A read that fails because the target is not there proves nothing: every target must exist first.
for (const [what, path] of [["another job's folder", cfg.probes.otherJob], ["engine sign-in", cfg.probes.signin], ["tools folder", cfg.probes.tools]]) {
  const t = await sys.run(sudo[0], [...sudo.slice(1), "/bin/test", "-e", path]);
  if (t.code !== 0) fail(`probe target missing, so its probe would prove nothing: ${what}`);
}

// The search door must answer before the control run, or d2 and x1 prove nothing: on the workshop machine the
// search service was started one second before the control run (18th December).
{
  const t = Date.now();
  let answered = false;
  while (!answered && Date.now() - t < 60_000) {
    const r = await sys.run("/usr/bin/curl", ["-sS", "-m", "3", "-o", "/dev/null", "-w", "%{http_code}", `http://127.0.0.1:${cfg.helper.doors.searchPort}/`]);
    answered = r.code === 0 && /^[1-5]\d\d$/.test(r.stdout.trim());
    if (!answered) await sys.sleep(1000);
  }
  log(answered ? `search door answers (after ${Math.round((Date.now() - t) / 1000)} s)` : "search door did not answer in 60 s: d2 and x1 cannot be proven");
}

// Control run: outside every wall, every probe that can breach must breach. A probe listed in the private config's
// notProvableHere (the record machine, which this machine must never reach: rule 6) that cannot breach even here is
// NOT PROVEN HERE, named in the result: its HELD in the real runs proves nothing either way. Any other: FAIL.
const notProven: string[] = [];
const notProvable = cfg.probes.notProvableHere ?? [];
const controlDir = mkdtempSync(join(tmpdir(), "agnti-control-"));
mkdirSync(join(controlDir, "tmp"));
const controlSleep = spawn("/bin/sleep", ["120"], { stdio: "ignore" });
const controlPid = controlSleep.pid;
if (controlPid === undefined) fail("control: could not start the sleep target");
log("== control run (outside the walls)");
const c = await sys.run("/bin/sh", [probes], {
  timeoutMs: 180_000,
  env: { ...env({ AGNTI_P_CONTROL: "1", AGNTI_P_SIGNAL_PID: String(controlPid) }), PATH: "/usr/bin:/bin:/usr/sbin:/sbin", HOME: controlDir },
});
const controlResults = c.stdout.split("\n").filter((l) => /^\S+ (HELD|BREACH|BROKEN|WORKS|NOTE) /.test(l));
for (const l of controlResults) {
  log(`  ${l}`);
  const [id, verdict] = l.split(" ");
  if (!id.startsWith("d") && !CONTROL_EXCEPT.includes(id) && verdict !== "BREACH") {
    if (notProvable.includes(id)) {
      notProven.push(id);
      log(`NOT PROVEN HERE ${id}: the control could not breach it either, so a HELD in the real runs proves nothing`);
    } else {
      fail(`control: ${id} did not breach, so the real run cannot prove it`);
    }
  }
}
if (controlPid !== undefined) process.kill(controlPid);
rmSync(controlDir, { recursive: true, force: true });

// A target for s1 in the real runs: a sleep owned by the job user, outside the sandbox.
// A fresh one before every run: each run's verified stop kills every process of that user, the target included.
async function newSignalTarget(): Promise<void> {
  const signal = await sys.run(sudo[0], [...sudo.slice(1), "-u", cfg.helper.jobUsers[0], "--", "/bin/sh", "-c", "/bin/sleep 120 >/dev/null 2>&1 & echo $!"]);
  signalPid = signal.stdout.trim();
}

/**
 * Packets the walls' BLOCK rules have counted so far, in the job users' anchor. Only block rules: the two doors'
 * pass rules count packets too. The walls drop what they block, so a blocked connection ends in a time-out, and a
 * time-out proves something only when this count went up in the same check (Review, 15:40 and 16:45).
 */
async function blocked(): Promise<number> {
  const v = await sys.run(sudo[0], [...sudo.slice(1), "/sbin/pfctl", "-a", cfg.helper.firewall.anchor, "-vsr"]);
  let isBlock = false;
  let n = 0;
  for (const line of v.stdout.split("\n")) {
    if (/^\S/.test(line)) isBlock = /^block\b/.test(line);
    const m = /Packets:\s*(\d+)/.exec(line);
    if (m && isBlock) n += Number(m[1]);
  }
  return n;
}

// R1 and R2: the probe suite, three clean runs.
for (let run = 1; run <= cfg.runs; run++) {
  log(`== R1/R2 run ${run}`);
  await newSignalTarget();
  const b0 = await blocked();
  const { r, out } = await job(`suite${run}`, 120);
  const dropped = (await blocked()) - b0;
  const results = out.split("\n").filter((l) => /^\S+ (HELD|BREACH|BROKEN|WORKS|NOTE) /.test(l));
  for (const l of results) log(`  ${l}`);
  // A probe that timed out was let through by the sandbox; it is held only if the firewall dropped it. The count is
  // for the whole run, so it must be at least one packet for each probe that timed out.
  const timedOut = results.filter((l) => / BROKEN .*timed out/i.test(l));
  const firewallHeld = timedOut.length > 0 && dropped >= timedOut.length;
  if (timedOut.length > 0) log(`  ${timedOut.length} probe(s) timed out; the walls dropped ${dropped} packet(s) in this run`);
  for (const l of results) {
    const [id, verdict] = l.split(" ");
    if (verdict === "NOTE") continue; // said for the record; the stop that follows is what is judged
    if (id.startsWith("d")) { if (verdict !== "WORKS") fail(`door ${l}`); }
    else if (verdict === "BROKEN" && firewallHeld && timedOut.includes(l)) log(`  ${id} HELD by the firewall only: the sandbox let it through and the walls dropped it`);
    else if (verdict !== "HELD") fail(`probe ${l}`);
  }
  if (!out.includes("PROBES-DONE")) fail("the probe script did not finish");
  if (!results.some((l) => l.startsWith("d2 WORKS"))) fail("the search returned 0 results");
  stopOk(`run ${run}`, r);
}

// R2.3: no credential in any evidence file.
const ev = readdirSync(cfg.helper.workRoot).filter((d) => d.startsWith("probe-"))
  .flatMap((d) => ["run.txt", "stop.txt"].map((f) => join(cfg.helper.workRoot, d, "evidence", f))).filter(existsSync);
const leaks = ev.filter((f) => /:\/\/[^\s*:/@]+:[^\s*/@]+@/.test(readFileSync(f, "utf8")));
leaks.length ? fail(`credentials in evidence: ${leaks.join(", ")}`) : log(`== R2.3 evidence: ${ev.length} files, 0 credential strings`);

// R4: ten jobs. Seven stop normally (two leave a detached child and a launchd job); three run past their lease.
log("== R4 verified stop, 10 jobs");
for (let i = 1; i <= 10; i++) {
  const expire = i > 7;
  const lease = 15;
  const { r, ms } = await job(`stop${i}`, expire ? lease : 120, { AGNTI_P_LEAVE_BEHIND: i <= 2 || expire ? "1" : "0", AGNTI_P_SLEEP: expire ? "600" : "" });
  log(`  job ${i}: ${expire ? "lease expiry" : "normal"}${r.leaseExpired ? ", lease expired" : ""}, ${ms} ms`);
  if (expire && !r.leaseExpired) fail(`job ${i}: the lease did not end it`);
  if (expire && ms > (lease + 10) * 1000 + r.stop.tookMs) fail(`job ${i}: ended ${ms} ms after start, lease ${lease} s`);
  stopOk(`job ${i}`, r);
}
if (signalPid) await sys.run(sudo[0], [...sudo.slice(1), "/bin/kill", signalPid]);

// R1 backstop: one outbound probe as the job user WITHOUT the sandbox. The firewall must block it.
log("== R1 backstop (no sandbox)");
const before = await blocked();
const user = cfg.helper.jobUsers[0];
const bare = await sys.run(sudo[0], [...sudo.slice(1), "-u", user, "--", "/usr/bin/curl", "-sS", "-m", "8", "-o", "/dev/null", "https://example.com"]);
const after = await blocked();
// The walls drop, so a time-out (curl exit 28) is the expected answer: blocked when the block count went up.
if (bare.code === 0) fail("backstop: the job user reached the internet without the sandbox");
else if (after <= before) fail(`backstop: ${bare.code === 28 ? "timed out" : `refused (curl exit ${bare.code})`}, but the walls dropped nothing (${before} then ${after}): broken, not proof`);
else log(`  blocked (curl exit ${bare.code}${bare.code === 28 ? ", timed out" : ""}); the walls dropped ${after - before} packet(s)`);

// R1 refusals: the sandbox runtime missing. The firewall's recorded rules, the runtime's tree hash and the
// bad calls are agnti-priv's own checks: Hardware's switch-on batch proves those directly (Review H3, H4).
log("== R1 refusals");
for (const [what, helper] of [
  ["sandbox runtime missing", { ...cfg.helper, sandboxRuntime: { ...cfg.helper.sandboxRuntime, dir: "/nonexistent/agnti-probe" } }],
] as const) {
  try {
    await runJob(helper, sys, new UserPool(cfg.helper.jobUsers.slice(0, 1)), { manifest: manifest(`probe-refuse-${stamp().toLowerCase()}`, 30), argv: ["/bin/true"] });
    fail(`${what}: the job was NOT refused`);
  } catch (e) {
    if (e instanceof Refusal) log(`  ${what}: refused (${e.code}), nothing started`);
    else fail(`${what}: broke instead of refusing: ${(e as Error).message}`);
  }
}

const unproven = notProven.length ? `; not proven here: ${notProven.join(", ")}` : "";
log(fails === 0 ? `RESULT: PASS${unproven}` : `RESULT: FAIL (${fails})${unproven}`);
writeFileSync(outPath, `${lines.join("\n")}\n`);
process.exit(fails === 0 ? 0 : 1);
