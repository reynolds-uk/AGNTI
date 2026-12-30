// Moves queued jobs to the workshop, copies progress back and settles finished jobs.

/** One file given to a job: a plain name and its text. */
export interface RunnerFile {
  name: string;
  text: string;
}

export interface RunnerJobs {
  listQueued(): { id: string; title: string; lane: "research" | "build"; budgetPence: number }[];
  start(id: string): void;
  step(id: string, line: string): void;
  spend(id: string, pence: number): void;
  finish(id: string, status: "passed" | "failed" | "stopped", verdict: string | null): void;
  running(): { id: string; status: string }[];
  /**
   * Keeps a passed job's answer in the record and returns the item's number, or null when this
   * job's answer is not one that is kept. Throws when it should have been kept and could not be.
   * Never called for a job that did not pass.
   */
  keep?(id: string, output: string): number | null;
  /** Keeps what a job wrote that did not pass, on the job alone. Never throws. */
  keepUnpassed?(id: string, output: string): void;
}

export interface RunnerDispatch {
  start(manifest: object, prompt: string, files?: RunnerFile[], web?: true): Promise<void>;
  status(id: string): Promise<{ state: "running" | "passed" | "failed" | "stopped"; lastStep: string | null }>;
  result(id: string): Promise<{ verdict: string; reasons: string[]; pence: number; output?: string } | null>;
  stop(id: string): Promise<void>;
}

/** What is sent for one job. files: only for a job that was given some. note: a step kept once it is sent. */
export interface RunnerInput {
  manifest: object;
  prompt: string;
  files?: RunnerFile[];
  /** The job runner finds pages on the web for the job to read, in place of files. */
  web?: true;
  note?: string;
}

/**
 * Thrown while a job's input is being made, to say the job must not be sent at all: for example an
 * item it was given may no longer leave the record. The job finishes as failed with these words and
 * the job runner is never called for it.
 */
export class NotSent extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotSent";
  }
}

/** Words the job runner may have written: one plain line, never long. Kept in the record and in the server's log. */
function plainWords(text: string, most: number): string {
  return [...text.slice(0, most * 4).replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/g, " ").trim()].slice(0, most).join("").trim();
}

function messageOf(e: unknown): string {
  return plainWords(e instanceof Error ? e.message : String(e), 500);
}

/** The job runner answered and said no (the door's own 400 or 409): it was reached, and it refused. */
function wasRejected(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { kind?: unknown }).kind === "rejected";
}

/** No answer came at all: a network that dropped for a moment, or a machine that is busy. Any answer, even a no, is not this. */
function wasSilent(e: unknown): boolean {
  const kind = typeof e === "object" && e !== null ? (e as { kind?: unknown }).kind : undefined;
  return kind === "unreachable" || kind === "timeout";
}

/** How long a running job may go without an answer before it is called failed. The caller keeps `since` between ticks.
 * The job runner has a limit of its own (`renewWithinSeconds`): a job nobody asks after for that long is ended there. */
export interface Patience {
  since: Map<string, number>;
  ms: number;
  now: () => number;
}

/** Longer than the job runner's own limit of 60 seconds, so that a job ended there can still say why. */
export const SILENT_MS = 90_000;
export const SILENT_STEP = "The job runner is not answering. Trying again.";
export const ANSWERS_STEP = "The job runner is answering again.";

/** What the job runner calls a step is its own text: one plain line, never long, or null when nothing is left of it. */
function plainStep(line: string | null): string | null {
  if (typeof line !== "string") return null;
  const plain = plainWords(line, 200);
  return plain === "" ? null : plain;
}

export async function tick(
  jobs: RunnerJobs,
  d: RunnerDispatch,
  make: (job: { id: string; title: string; lane: "research" | "build"; budgetPence: number }) => RunnerInput,
  maxRunning = 1,
  patience?: Patience,
): Promise<string[]> {
  const lines: string[] = [];
  let active = 0;

  const failed = (id: string, e: unknown): void => {
    const reason = wasRejected(e)
      ? `the job runner refused the job: ${messageOf(e)}`
      : `the job runner could not be reached: ${messageOf(e)}`;
    jobs.finish(id, "failed", reason);
    lines.push(`${id}: failed: ${reason}`);
  };

  /** True when a job that got no answer is left running, to be asked after again at the next tick. */
  // Each thing asked has a count of its own: a job that answers after a long silence still has the whole time for its result.
  const waits = (id: string, asked: "status" | "result" | "stop", e: unknown): boolean => {
    if (patience === undefined || !wasSilent(e)) return false;
    const now = patience.now();
    const first = patience.since.get(`${asked} ${id}`);
    if (first === undefined) {
      patience.since.set(`${asked} ${id}`, now);
      jobs.step(id, SILENT_STEP);
      lines.push(`${id}: no answer from the workshop: ${messageOf(e)}`);
      return true;
    }
    return now - first < patience.ms;
  };

  const going = jobs.running();
  /** The owner may have let it go while it was asked. Then what it says now is not taken in. */
  const gone = (id: string): boolean => !jobs.running().some((j) => j.id === id);
  if (patience !== undefined) for (const key of patience.since.keys()) if (!going.some((j) => j.id === key.slice(key.indexOf(" ") + 1))) patience.since.delete(key);

  for (const current of going) {
    if (current.status === "stopping") {
      let stopped = false;
      try {
        await d.stop(current.id);
        stopped = true;
      } catch (e) {
        if (gone(current.id)) continue;
        if (waits(current.id, "stop", e)) { active++; continue; }
        const reason = `the stop was not verified: ${messageOf(e)}`;
        jobs.finish(current.id, "failed", reason);
        lines.push(`${current.id}: failed: ${reason}`);
      }
      if (stopped && !gone(current.id)) {
        jobs.finish(current.id, "stopped", null);
        lines.push(`${current.id}: stopped`);
      }
      continue;
    }

    let s: Awaited<ReturnType<RunnerDispatch["status"]>>;
    try {
      s = await d.status(current.id);
    } catch (e) {
      if (gone(current.id)) continue;
      if (waits(current.id, "status", e)) { active++; continue; }
      failed(current.id, e);
      continue;
    }

    if (gone(current.id)) continue;

    // The job runner reports an empty line until a job's first step; that is no step, not a blank one.
    const step = plainStep(s.lastStep);
    if (patience?.since.delete(`status ${current.id}`) && step === null) jobs.step(current.id, ANSWERS_STEP);
    if (step !== null) {
      jobs.step(current.id, step);
      lines.push(`${current.id}: step: ${step}`);
    }

    if (s.state === "running") {
      active++;
      continue;
    }

    let r: Awaited<ReturnType<RunnerDispatch["result"]>>;
    try {
      r = await d.result(current.id);
    } catch (e) {
      if (gone(current.id)) continue;
      if (waits(current.id, "result", e)) { active++; continue; }
      failed(current.id, e);
      continue;
    }

    if (gone(current.id)) continue;

    if (r && (!Number.isSafeInteger(r.pence) || r.pence < 0)) {
      // A spend that cannot be read is an error, never 0; and it must not stop the tick for every other job.
      const reason = "the job runner sent a spend that cannot be read";
      jobs.finish(current.id, "failed", reason);
      lines.push(`${current.id}: failed: ${reason}`);
    } else if (r) {
      jobs.spend(current.id, r.pence);
      // Passed means the job runner's state and its verdict both say so, exactly. Anything else is failed.
      const passed = s.state === "passed" && r.verdict === "passed";
      let status: "passed" | "failed" = passed ? "passed" : "failed";
      let verdict = plainWords(r.reasons.join("; "), 2000);
      if (!passed && (s.state === "passed" || r.verdict === "passed")) {
        verdict = "the job runner's state and its verdict did not agree";
      }
      if (passed && jobs.keep) {
        try {
          const kept = jobs.keep(current.id, typeof r.output === "string" ? r.output : "");
          if (kept !== null) {
            jobs.step(current.id, `Kept the checked answer in the record as item ${kept}`);
            lines.push(`${current.id}: answer kept as item ${kept}`);
          }
        } catch (e) {
          status = "failed";
          verdict = `the check passed but the answer was not kept in the record: ${messageOf(e)}`;
        }
      }
      if (status === "failed" && typeof r.output === "string") jobs.keepUnpassed?.(current.id, r.output);
      jobs.finish(current.id, status, verdict);
      lines.push(`${current.id}: ${status}`);
    } else {
      // Passed needs a result that says so too: a state alone is not a check.
      const status = s.state === "passed" ? "failed" : s.state;
      jobs.finish(current.id, status, s.state === "passed" ? "the job runner said passed but sent no result" : null);
      lines.push(`${current.id}: ${status}`);
    }
  }

  const queued = jobs.listQueued();
  while (active < maxRunning && queued.length > 0) {
    const job = queued.shift()!;
    let input: RunnerInput;
    try {
      input = make(job);
    } catch (e) {
      if (!(e instanceof NotSent)) throw e;
      // Refused on this machine, before anything was sent.
      const reason = `not sent: ${e.message}`;
      jobs.finish(job.id, "failed", reason);
      lines.push(`${job.id}: failed: ${reason}`);
      continue;
    }
    jobs.start(job.id);
    let started = false;
    try {
      if (input.web === true) await d.start(input.manifest, input.prompt, undefined, true);
      else if (input.files === undefined) await d.start(input.manifest, input.prompt);
      else await d.start(input.manifest, input.prompt, input.files);
      started = true;
    } catch (e) {
      failed(job.id, e);
    }
    if (started) {
      active++;
      if (input.note !== undefined) jobs.step(job.id, input.note);
      lines.push(`${job.id}: started`);
    }
  }

  return lines;
}
