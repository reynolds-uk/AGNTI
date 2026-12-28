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
}

export interface RunnerDispatch {
  start(manifest: object, prompt: string, files?: RunnerFile[]): Promise<void>;
  status(id: string): Promise<{ state: "running" | "passed" | "failed" | "stopped"; lastStep: string | null }>;
  result(id: string): Promise<{ verdict: string; reasons: string[]; pence: number; output?: string } | null>;
  stop(id: string): Promise<void>;
}

/** What is sent for one job. files: only for a job that was given some. note: a step kept once it is sent. */
export interface RunnerInput {
  manifest: object;
  prompt: string;
  files?: RunnerFile[];
  note?: string;
}

/**
 * Thrown while a job's input is being made, to say the job must not be sent at all: for example an
 * item it was given may no longer leave the record. The job finishes as failed with these words and
 * the workshop is never called for it.
 */
export class NotSent extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotSent";
  }
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** The workshop answered and said no (the door's own 400 or 409): it was reached, and it refused. */
function wasRejected(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { kind?: unknown }).kind === "rejected";
}

export async function tick(
  jobs: RunnerJobs,
  d: RunnerDispatch,
  make: (job: { id: string; title: string; lane: "research" | "build"; budgetPence: number }) => RunnerInput,
  maxRunning = 1,
): Promise<string[]> {
  const lines: string[] = [];
  let active = 0;

  const failed = (id: string, e: unknown): void => {
    const reason = wasRejected(e)
      ? `the workshop refused the job: ${messageOf(e)}`
      : `the workshop could not be reached: ${messageOf(e)}`;
    jobs.finish(id, "failed", reason);
    lines.push(`${id}: failed: ${reason}`);
  };

  for (const current of jobs.running()) {
    if (current.status === "stopping") {
      let stopped = false;
      try {
        await d.stop(current.id);
        stopped = true;
      } catch (e) {
        failed(current.id, e);
      }
      if (stopped) {
        jobs.finish(current.id, "stopped", null);
        lines.push(`${current.id}: stopped`);
      }
      continue;
    }

    let s: Awaited<ReturnType<RunnerDispatch["status"]>>;
    try {
      s = await d.status(current.id);
    } catch (e) {
      failed(current.id, e);
      continue;
    }

    // The workshop reports an empty line until a job's first step; that is no step, not a blank one.
    if (typeof s.lastStep === "string" && s.lastStep.trim() !== "") {
      jobs.step(current.id, s.lastStep);
      lines.push(`${current.id}: step: ${s.lastStep}`);
    }

    if (s.state === "running") {
      active++;
      continue;
    }

    let r: Awaited<ReturnType<RunnerDispatch["result"]>>;
    try {
      r = await d.result(current.id);
    } catch (e) {
      failed(current.id, e);
      continue;
    }

    if (r) {
      jobs.spend(current.id, r.pence);
      // Passed means the workshop's state and its verdict both say so, exactly. Anything else is failed.
      const passed = s.state === "passed" && r.verdict === "passed";
      let status: "passed" | "failed" = passed ? "passed" : "failed";
      let verdict = r.reasons.join("; ");
      if (!passed && (s.state === "passed" || r.verdict === "passed")) {
        verdict = "the workshop's state and its verdict did not agree";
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
      jobs.finish(current.id, status, verdict);
      lines.push(`${current.id}: ${status}`);
    } else {
      jobs.finish(current.id, s.state, null);
      lines.push(`${current.id}: ${s.state}`);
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
      if (input.files === undefined) await d.start(input.manifest, input.prompt);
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
