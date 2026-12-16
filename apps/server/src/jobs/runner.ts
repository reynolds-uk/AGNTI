// Moves queued jobs to the workshop, copies progress back and settles finished jobs.

export interface RunnerJobs {
  listQueued(): { id: string; title: string; lane: "research" | "build"; budgetPence: number }[];
  start(id: string): void;
  step(id: string, line: string): void;
  spend(id: string, pence: number): void;
  finish(id: string, status: "passed" | "failed" | "stopped", verdict: string | null): void;
  running(): { id: string; status: string }[];
}

export interface RunnerDispatch {
  start(manifest: object, prompt: string): Promise<void>;
  status(id: string): Promise<{ state: "running" | "passed" | "failed" | "stopped"; lastStep: string | null }>;
  result(id: string): Promise<{ verdict: "passed" | "failed"; reasons: string[]; pence: number } | null>;
  stop(id: string): Promise<void>;
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export async function tick(
  jobs: RunnerJobs,
  d: RunnerDispatch,
  make: (job: { id: string; title: string; lane: "research" | "build"; budgetPence: number }) => { manifest: object; prompt: string },
  maxRunning = 1,
): Promise<string[]> {
  const lines: string[] = [];
  let active = 0;

  const failed = (id: string, e: unknown): void => {
    const reason = `the workshop could not be reached: ${messageOf(e)}`;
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

    if (s.lastStep !== null) {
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
      jobs.finish(current.id, r.verdict, r.reasons.join("; "));
      lines.push(`${current.id}: ${r.verdict}`);
    } else {
      jobs.finish(current.id, s.state, null);
      lines.push(`${current.id}: ${s.state}`);
    }
  }

  const queued = jobs.listQueued();
  while (active < maxRunning && queued.length > 0) {
    const job = queued.shift()!;
    const { manifest, prompt } = make(job);
    jobs.start(job.id);
    let started = false;
    try {
      await d.start(manifest, prompt);
      started = true;
    } catch (e) {
      failed(job.id, e);
    }
    if (started) {
      active++;
      lines.push(`${job.id}: started`);
    }
  }

  return lines;
}
