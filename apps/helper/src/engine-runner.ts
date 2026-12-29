// The real runner (order R1): a research job from supplied files, end to end on the workshop machine.
//   1. Refuse anything this runner does not do, before anything is made, minted or started; the engine program
//      must be root-owned and match its recorded sha256 (Review's J2).
//   2. The checks every job gets (sandbox runtime, firewall, a free job user that is not an administrator).
//   3. agnti-priv prepares the job (folders, the sandbox settings it checks itself).
//   4. agnti-priv mints a gateway key for this job alone, under root's caps, into the job's root-only variables
//      file (Review's J5, option A): the helper never holds the gateway's admin token, nor the job's key.
//   5. agnti-priv runs the engine over ACP inside the sandbox as the job user; ACP flows over its input and output.
//   6. Steps are streamed back; the engine's messages are untrusted and limited, and every permission it asks for
//      is denied unless the manifest grants it (J4); the Record side must keep renewing the lease (J7); the owner can stop it.
//   7. Always, whatever happened: agnti-priv's verified stop, which closes the key first.
//   8. Plain software judges the answer; the result and what the key spent go back.
// Everything done as root still goes through agnti-priv (Review M1).
//
// A web job is the same job with one stage in front. The engine, which has read nothing but the question, gives search
// phrases; this helper searches and reads the pages itself (web.ts), outside the sandbox; the parts that bear on the
// question are frozen as files, and the job goes on from there. The sandbox opens the gateway door and nothing else
// either way: no engine ever reaches the web or the search.
import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { buildSettings, maskCredentials } from "../../../packages/isolation/src/index.ts";
import type { Manifest } from "../../../packages/shared/src/manifest.ts";
import { AcpSession } from "../../../packages/engines/src/acp/client.ts";
import type { RunOutcome } from "../../../packages/engines/src/acp/client.ts";
import { acpLaunchArgv } from "../../../packages/engines/src/launch.ts";
import { checkInputFiles, correctionPrompt, dayWords, filesAnswerText, filesResearchPrompt, judgeFilesAnswer, keepWhatHolds, noLinks } from "../../../packages/engines/src/files-research.ts";
import type { InputFile } from "../../../packages/engines/src/files-research.ts";
import { PAGES_NOTE, READ_PAGES, searchPhrases, searchPhrasesPrompt, webSources } from "../../../packages/engines/src/web-research.ts";
import type { WebSources } from "../../../packages/engines/src/web-research.ts";
import type { HelperConfig } from "./config.ts";
import { checkConfig } from "./config.ts";
import type { EngineConfig } from "./engine-config.ts";
import { checkEngineConfig } from "./engine-config.ts";
import { Refusal, checkFirewall, checkJobUser, checkSandboxRuntime, priv, refusalOf } from "./preflight.ts";
import type { UserPool } from "./pool.ts";
import type { System } from "./system.ts";
import { verifiedStop } from "./stop.ts";
import type { StopReport } from "./stop.ts";
import { Web } from "./web.ts";

export interface RunnerResult {
  verdict: "passed" | "failed";
  reasons: string[];
  output: string;
  /** What the job's key spent, read back from the gateway. Unknown counts as the whole budget. */
  pence: number;
  usage: { requests: number; overshoots: number; known: boolean };
}

export interface EngineRunnerDeps {
  config: HelperConfig;
  engine: EngineConfig;
  sys: System;
  pool: UserPool;
  /** Starts agnti-priv's run (through sudo) with its input and output piped: they carry ACP. */
  startEngine(cmd: string, args: string[]): ChildProcess;
  /** How long to wait for the engine to end on its own after its input is closed. Default 10 s. */
  graceMs?: number;
  /** For tests: the clock the lease renewal is measured on, and how often it is checked. Defaults: Date.now, 1 s. */
  clock?: () => number;
  watchdogMs?: number;
  /** The way to the web for a web job. Default: the private search on this machine. For tests. */
  web?: Pick<Web, "gather">;
  /** Owner and mode of a file, without following a link; null if missing. Default: lstat. */
  fileInfo?: (path: string) => { uid: number; mode: number; isFile: boolean } | null;
}

function realFileInfo(path: string): { uid: number; mode: number; isFile: boolean } | null {
  try {
    const s = lstatSync(path);
    return { uid: s.uid, mode: s.mode, isFile: s.isFile() };
  } catch {
    return null;
  }
}

/** agnti-priv's lease is this many seconds longer than the runner's own time limit: a backstop, not the limit. */
const LEASE_BACKSTOP_S = 15;
/** agnti-priv's own longest lease. */
const MAX_PRIV_LEASE_S = 86_400;
/** The engine's messages are untrusted input (J4): these are their limits. */
const SESSION_LIMITS = { maxLineBytes: 256 * 1024, maxPerSecond: 200, maxMessages: 20_000, maxAnswerChars: 200_000, strict: true };

/** The gateway's own rule for a job id: 8 to 64 characters. */
const JOB_ID = /^[a-z0-9][a-z0-9-]{7,63}$/;
const MAX_ERR = 100_000;
const MAX_OUTPUT = 200_000;
const NO_AUTHORITY = { read: [] as string[], write: [] as string[], tools: [] as { name: string; readOnly: boolean }[] };

/** The web let the job down, not the engine. */
class WebError extends Error {}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function closedWithin(child: ChildProcess, closed: () => boolean, ms: number): Promise<void> {
  if (closed()) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    child.once("close", () => { clearTimeout(t); resolve(); });
  });
}

export function engineRunner(d: EngineRunnerDeps) {
  const bad = [...checkConfig(d.config), ...checkEngineConfig(d.engine, d.config)];
  if (bad.length > 0) throw new Refusal("bad-config", bad.join("; "));
  const c = d.config;
  const sys = d.sys;
  const grace = d.graceMs ?? 10_000;
  const fileInfo = d.fileInfo ?? realFileInfo;
  const clock = d.clock ?? Date.now;
  const web = d.web ?? new Web(c.doors.searchPort);
  const running = new Map<string, { cancel(): void; renew(): void; done: Promise<string | null> }>();

  async function start(manifest: Manifest, question: string, onStep: (line: string) => void, files?: unknown, fromWeb = false): Promise<RunnerResult> {
    // 1. Refusals before anything is made, minted or started.
    if (fromWeb && files !== undefined) throw new Refusal("bad-manifest", "a job reads supplied files or the web, never both");
    if (fromWeb && d.engine.web !== true) throw new Refusal("bad-manifest", "searching the web is not switched on at this workshop");
    const f = fromWeb ? { ok: true as const, files: [] } : checkInputFiles(files);
    if (!f.ok) throw new Refusal("bad-manifest", `this runner does research from supplied files only: ${f.problem}`);
    /** What the engine reads and the judge checks against: the supplied files, or the pages once they are read. */
    let reading: InputFile[] = f.files;
    let places: WebSources["places"] | undefined;
    let labels: WebSources["labels"] | undefined;
    const now = new Date();
    /** What the engine is told beside the files: a figure in its answer may come from here too. */
    const told = () => ({ asked: `${question}\n${dayWords(now)}`, labels });
    const jobId = manifest.jobId;
    if (!JOB_ID.test(jobId)) throw new Refusal("bad-manifest", "jobId: 8 to 64 lower-case letters, digits and dashes");
    if (running.has(jobId)) throw new Refusal("bad-manifest", "this job is already running");
    if (manifest.engine.adapter !== d.engine.engine.adapter || manifest.engine.version !== d.engine.engine.version) {
      throw new Refusal("bad-manifest", `this workshop runs ${d.engine.engine.adapter} ${d.engine.engine.version} only`);
    }
    if (manifest.environment.network !== "gateway") throw new Refusal("bad-manifest", "this runner opens the gateway door and nothing else");
    if (manifest.budget.currency !== "GBP") throw new Refusal("bad-manifest", "budgets are in pence (GBP)");
    const model = manifest.modelRoute.allowedModels.find((m) => d.engine.models.includes(m));
    if (model === undefined) throw new Refusal("bad-manifest", "none of the job's models is offered on this workshop");
    const leaseS = manifest.environment.timeLimitSeconds;
    const perReply = d.engine.maxTokensPerRequest;
    // J2: the pinned engine, root-owned and unchanged, checked before every job.
    const bin = fileInfo(d.engine.engine.bin);
    if (!bin || !bin.isFile || bin.uid !== 0 || (bin.mode & 0o022) !== 0) {
      throw new Refusal("bad-config", "the engine program must be a root-owned file that no one else can write");
    }
    if (sys.sha256(d.engine.engine.bin) !== d.engine.engine.sha256) {
      throw new Refusal("bad-config", "the engine program does not match its recorded sha256");
    }

    // 2. The checks every job gets (R1.2, R1.4). Any failure refuses the job.
    checkSandboxRuntime(c, sys);
    // From here on the job is listed, before anything is waited for: a stop asked for during the checks has to find it. One
    // that found nothing would be told that the job had stopped, and the job would go on.
    let stopRequested = false;
    let onCancel: () => void = () => {};
    let renewedAt = clock();
    /** Resolves when the job is over: null when its stop was verified, else what was left. */
    let finished: (left: string | null) => void = () => {};
    const done = new Promise<string | null>((r) => { finished = r; });
    running.set(jobId, {
      cancel: () => { stopRequested = true; onCancel(); },
      renew: () => { renewedAt = clock(); },
      done,
    });
    let user: string | null = null;
    let uid: number;
    try {
      await checkFirewall(c, sys);
      user = d.pool.lease(jobId);
      if (!user) throw new Refusal("no-free-job-user", "every job user is busy or held");
      uid = await checkJobUser(c, sys, user);
      if (stopRequested) throw new Error("stopped");
    } catch (e) {
      // Nothing has been made, minted or started, so there is nothing to stop.
      if (user) d.pool.release(user, true);
      running.delete(jobId);
      finished(null);
      if (stopRequested) return { verdict: "failed", reasons: ["stopped"], output: "", pence: 0 };
      throw e;
    }

    const jobDir = `${c.workRoot}/${jobId}`;
    const steps: string[] = [];
    // A step can hold the engine's own words (a tool's title or kind), and the engine knows its key: masked and cut
    // before it leaves this machine, as the reasons and the answer are.
    // Cut first as well: masking a line of 250,000 letters takes over a minute, and nothing else runs in that time.
    const step = (raw: string) => { const line = maskCredentials(raw.slice(0, 2000)).slice(0, 300); steps.push(line); try { onStep(line); } catch { /* the caller's problem */ } };
    const reasons: string[] = [];
    let answer = "";
    let minted = false;
    let prepared = false;
    let child: ChildProcess | null = null;
    let childClosed = false;
    let session: AcpSession | null = null;
    let stderr = "";
    let wake: (why: "stopped" | "lapsed") => void = () => {};
    const ownerStop = new Promise<"stopped" | "lapsed">((r) => { wake = r; });
    // J7: the Record side renews the lease each time it asks after the job; with none for renewWithinSeconds, it ends.
    let lapsed = false;
    const watchdog = setInterval(() => {
      if (clock() - renewedAt > d.engine.renewWithinSeconds * 1000) {
        lapsed = true;
        stopRequested = true;
        session?.cancel();
        wake("lapsed");
      }
    }, d.watchdogMs ?? 1000);
    onCancel = () => { session?.cancel(); wake("stopped"); };
    const stoppedWhy = () => (lapsed ? "the Record side stopped renewing the lease" : "stopped");
    // J10: the checks' inputs, frozen before the job starts; the judge uses this copy, never anything the job made.
    const freeze = (list: InputFile[]) => list.map((x) => `${x.name} sha256 ${createHash("sha256").update(x.text).digest("hex")}`);
    let frozen = freeze(reading);
    // Ends a search or a page that is still being read when the job ends.
    const reach = new AbortController();

    let stop: StopReport;
    try {
      // 3. agnti-priv prepares the job. No key goes on its input: only mint makes one.
      const settings = buildSettings("gateway", c.doors, {
        jobDir,
        readOnly: [...d.engine.engine.readOnly, c.sandboxRuntime.dir, c.node.replace(/\/bin\/node$/, "")],
        deny: c.deny,
      });
      const prep = await sys.run(...priv(c, "prepare", [user, jobId]), {
        timeoutMs: 30_000,
        input: JSON.stringify({ settings, env: {} }),
      });
      prepared = prep.code === 0;
      if (!prepared) {
        const why = refusalOf(prep.stderr);
        throw new Refusal("privileged-refused", `agnti-priv prepare: ${why ? `${why.code}: ${why.words}` : prep.stderr.trim() || "no answer"}`);
      }
      step("the sandbox is ready");
      if (stopRequested) throw new Error(stoppedWhy());

      // 4. agnti-priv mints the job's key under root's caps: the job's budget, its one model, the lease plus 2 minutes.
      // The key goes only into the job's root-only variables file; agnti-priv prints "minted" and nothing else.
      const mint = await sys.run(...priv(c, "mint", [user, jobId]), {
        timeoutMs: 15_000,
        input: JSON.stringify({ budgetPence: manifest.budget.limitMinor, model, seconds: leaseS + 120 }),
      });
      minted = mint.code === 0;
      if (!minted) {
        const why = refusalOf(mint.stderr);
        throw new Refusal("privileged-refused", `agnti-priv mint: ${why ? `${why.code}: ${why.words}` : mint.stderr.trim() || "no answer"}`);
      }
      step("a gateway key with this job's budget");
      if (stopRequested) throw new Error(stoppedWhy());

      // 5. The engine over ACP, inside the sandbox, as the job user.
      const argv = acpLaunchArgv(d.engine.engine.adapter, { bin: d.engine.engine.bin, gatewayPort: c.doors.gatewayPort, model, maxTokens: perReply });
      // agnti-priv's lease is the hard backstop, a little after the runner's own (below), so a job past its time
      // limit is cancelled and reported as such by the runner first; agnti-priv then ends anything still running.
      const [cmd, args] = priv(c, "run", [user, jobId, String(Math.min(leaseS + LEASE_BACKSTOP_S, MAX_PRIV_LEASE_S)), "--", ...argv]);
      const started = d.startEngine(cmd, [...args]);
      child = started;
      started.on("error", () => { /* reported when the session fails */ });
      // An engine that has ended, or has shut its input, makes the next write to it fail: without this the helper itself ends.
      started.stdin?.on("error", () => { /* the session reports the engine's end */ });
      started.once("close", () => { childClosed = true; });
      started.stderr?.on("data", (b: Buffer) => { if (stderr.length < MAX_ERR) stderr += b.toString("utf8"); });
      const s = new AcpSession(started, NO_AUTHORITY, {
        ...SESSION_LIMITS,
        timeoutMs: leaseS * 1000 + 30_000,
        onDenied: (title, kind) => step(`refused a tool (${kind ?? "unknown"}): ${title}`),
      });
      session = s;

      // 6. Steps back as they come; the lease; the owner's stop.
      const work = (async (): Promise<RunOutcome> => {
        await s.start(`${jobDir}/work`);
        step("the engine started");
        if (fromWeb) {
          const asked = await s.prompt(searchPhrasesPrompt(question, now), { onStep: (line) => step(line) });
          if (asked.stopReason !== "end_turn") return asked;
          const phrases = searchPhrases(asked.text, question);
          step(`searching for: ${phrases.join(" / ")}`);
          const found = await web.gather(phrases, READ_PAGES, reach.signal).catch((e: unknown) => { throw new WebError(message(e)); });
          if (reach.signal.aborted || stopRequested) throw new Error(stoppedWhy());
          const sources = webSources(found.pages, question, phrases);
          if (sources.files.length === 0) throw new WebError("the search found no page that could be read");
          reading = sources.files;
          places = sources.places;
          labels = sources.labels;
          frozen = freeze(reading);
          step(reading.length < found.pages.length ? `read ${found.pages.length} pages and chose the best ${reading.length}` : `read ${reading.length} of ${found.tried} pages`);
        }
        const write = (words: string, says: string) => {
          let writing = false;
          return s.prompt(words, {
            onStep: (line) => step(line),
            onText: () => { if (!writing) { writing = true; step(says); } },
          });
        };
        const first = await write(filesResearchPrompt(question, reading, now.toISOString(), fromWeb ? PAGES_NOTE : undefined, labels), "writing the answer");
        // One chance to put right what the check finds. The last answer given is the one judged below.
        const found = first.stopReason === "end_turn" && !stopRequested ? judgeFilesAnswer(first.text, reading, told()) : null;
        if (found === null || found.verdict === "passed") return first;
        step(`the check found ${found.reasons.length === 1 ? "something" : `${found.reasons.length} things`} to put right`);
        // When asking again does not work (no budget left, an engine that ends, or one that says so in words and gives no
        // answer of the right shape), the first answer stands, with its reasons.
        const again = await write(correctionPrompt(found.reasons), "writing it again").catch(() => null);
        return again !== null && again.stopReason === "end_turn" && judgeFilesAnswer(again.text, reading, told()).result !== null ? again : first;
      })();
      let leaseTimer: ReturnType<typeof setTimeout> | undefined;
      const lease = new Promise<"lease">((r) => { leaseTimer = setTimeout(() => r("lease"), leaseS * 1000); });
      const first = await Promise.race([
        work.then((o) => ({ kind: "done" as const, o }), (e: unknown) => ({ kind: "error" as const, e })),
        lease,
        ownerStop,
      ]);
      clearTimeout(leaseTimer);
      if (first === "lease") {
        s.cancel();
        reasons.push("the job ran past its time limit");
      } else if (first === "stopped" || first === "lapsed") {
        reasons.push(stoppedWhy());
      } else if (first.kind === "error") {
        reasons.push(stopRequested ? stoppedWhy() : first.e instanceof WebError ? first.e.message : `the engine failed: ${message(first.e)}`);
      } else {
        answer = first.o.text;
        if (first.o.stopReason !== "end_turn") reasons.push(`the engine ended early: ${first.o.stopReason}`);
      }
    } catch (e) {
      reasons.push(stopRequested ? stoppedWhy() : message(e));
    } finally {
      clearInterval(watchdog);
      reach.abort();
      // 7. Always: the engine's input closed, a short wait, then the verified stop, which closes the key first.
      session?.close();
      if (child) await closedWithin(child, () => childClosed, grace);
      stop = await verifiedStop(c, sys, user, uid, jobDir);
      // As in runJob: agnti-priv refuses to stop a job it never prepared, and nothing ran for it.
      if (!prepared && stop.left.length === 1 && stop.left[0].startsWith("stop check failed: nothing-prepared:")) {
        stop = { verified: true, tookMs: stop.tookMs, points: { processes: true, sockets: true, filesOutside: true, homeDeleted: true }, left: [] };
      }
      d.pool.release(user, stop.verified);
      if (child && !childClosed) {
        try { child.kill("SIGKILL"); } catch { /* not ours to signal once it runs as root */ }
        await closedWithin(child, () => childClosed, 2000);
      }
      // The helper never knows the key; the masking's own patterns still cover anything key-like.
      const known: string[] = [];
      if (prepared) {
        try {
          sys.writeText(`${jobDir}/evidence/steps.txt`, maskCredentials(`${steps.join("\n")}\n`, known));
          // Our own hashes of the supplied files (plain names, checked); not masked, so they can be compared.
          sys.writeText(`${jobDir}/evidence/frozen.txt`, `${frozen.join("\n")}\n`);
          if (places) {
            sys.writeText(`${jobDir}/evidence/pages.txt`, reading.map((x) => `## ${x.name} ${places?.get(x.name)?.url ?? ""}\n${x.text}\n`).join("\n"));
          }
          sys.writeText(`${jobDir}/evidence/run.txt`, maskCredentials(`--- engine's error output\n${stderr}\n`, known));
          sys.writeText(`${jobDir}/evidence/stop.txt`, maskCredentials(`${JSON.stringify(stop, null, 2)}\n`, known));
        } catch { /* evidence is best effort; the stop report is in the result */ }
      }
      running.delete(jobId);
      finished(stop.verified ? null : stop.left.slice(0, 5).join(", ") || "no report");
    }

    // 8. The verdict: plain software only.
    if (!stop.verified) reasons.push(`the stop was not verified: ${stop.left.slice(0, 5).join(", ") || "no report"}`);
    // What the key spent comes from agnti-priv's stop, which read it back from the gateway as it closed the key.
    const use = stop.key && stop.key.closed ? stop.key : null;
    const hadKey = minted || stop.key !== undefined;
    if (hadKey && use === null) reasons.push("what the job spent could not be read back");
    if (use !== null && use.overshoots > 0) reasons.push("the job went over its budget");
    const known: string[] = [];
    let output = "";
    /** Said beside a verdict of passed: what is shown holds, and it is not all that was written. */
    let leftOut: string | null = null;
    if (answer.trim().length > 0) {
      let j = judgeFilesAnswer(answer, reading, told());
      // Only an answer the engine finished, and that no stop or limit cut short, is worth keeping a part of.
      let kept: ReturnType<typeof keepWhatHolds> = null;
      try { if (j.verdict !== "passed" && reasons.length === 0) kept = keepWhatHolds(answer, reading, told()); } catch { /* the answer fails, as it would have */ }
      if (kept !== null) {
        j = { verdict: "passed", reasons: [], result: kept.result };
        leftOut = kept.left === 0 ? (kept.summary ? null : "left out the summary, which did not hold") : `left out ${kept.left} of ${kept.of} points that did not hold`;
        if (leftOut !== null) step(leftOut);
      }
      const mask = (t: string) => maskCredentials(t, known);
      // Words that are no answer of the right shape may be shown beside the reason they failed. No address in them is a page
      // this software read, so none may come out as a link, as a source made up by a page would.
      output = j.result && places ? filesAnswerText(j.result, places, mask) : mask(j.result ? filesAnswerText(j.result) : noLinks(answer));
      if (j.verdict === "failed") reasons.push(...j.reasons);
      if (j.verdict === "needs-you") reasons.push(...j.reasons.map((r) => `needs you: ${r}`));
    } else if (reasons.length === 0) {
      reasons.push("the engine gave no answer");
    }
    const verdict = reasons.length === 0 ? "passed" : "failed";
    step(verdict === "passed" ? "checked: passed" : "checked: failed");
    return {
      verdict,
      // Each reason is one reason, and holds none of the job's own words: they may be a note's, and a reason is kept with the job.
      reasons: verdict === "passed" && leftOut !== null ? [leftOut] : reasons.map((r) => maskCredentials(r, known).replace(/;\s/g, ", ")
        .replace(/^((?:needs you: )?claim (?:has no sources|cites number \d+ with no source)): .*$/s, "$1").replace(/^(the answer is not valid JSON): .*$/s, "$1")),
      output: output.slice(0, MAX_OUTPUT),
      pence: use ? use.spent : hadKey ? manifest.budget.limitMinor : 0,
      usage: { requests: use?.requests ?? 0, overshoots: use?.overshoots ?? 0, known: use !== null || !hadKey },
    };
  }

  return {
    start,
    /** The Record side asked after the job: the lease is renewed (J7). */
    renew(jobId: string): void {
      running.get(jobId)?.renew();
    },
    /** The owner's stop: cancels the engine and waits until the verified stop has run. */
    async stop(jobId: string): Promise<void> {
      const r = running.get(jobId);
      if (!r) return;
      r.cancel();
      const left = await r.done;
      if (left !== null) throw new Error(`the stop was not verified: ${left}`);
    },
  };
}
