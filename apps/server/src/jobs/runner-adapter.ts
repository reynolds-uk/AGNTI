// Joins the job store and the manifests and prompts to the runner.
import type { JobStore, Job } from "./jobs.ts";
import type { RunnerJobs } from "./runner.ts";
import { manifestFor } from "./manifest-for.ts";
import { modelFor } from "../../../../packages/shared/src/model-rules.ts";
import type { Rule } from "../../../../packages/shared/src/model-rules.ts";
import { researchPrompt } from "../../../../packages/engines/src/research-prompt.ts";
import { RESULT_INSTRUCTION } from "../../../../packages/engines/src/result.ts";

export function runnerJobs(store: JobStore): RunnerJobs {
  return {
    listQueued() {
      return store
        .list("running")
        .filter((job) => job.status === "queued")
        .reverse()
        .map((job) => ({
          id: job.id,
          title: job.title,
          lane: job.lane,
          budgetPence: job.budgetPence,
        }));
    },
    start(id: string) {
      store.start(id);
    },
    step(id: string, line: string) {
      store.step(id, line);
    },
    spend(id: string, pence: number) {
      store.spend(id, pence);
    },
    finish(id: string, status: "passed" | "failed" | "stopped", verdict: string | null) {
      store.finish(id, status, verdict);
    },
    running() {
      return store
        .list("running")
        .filter((job) => job.status === "running" || job.status === "stopping")
        .map((job) => ({ id: job.id, status: job.status }));
    },
  };
}

export function makeDispatchInput(
  job: Job,
  s: {
    adapter: { research: string; build: string };
    adapterVersion: string;
    models: string[];
    rules?: Rule[];
    timeLimitSeconds: number;
    now: Date;
  },
): { manifest: object; prompt: string } {
  const adapter = job.lane === "research" ? s.adapter.research : s.adapter.build;
  const chosen = s.rules ? modelFor(s.rules, job) : null;
  const models = chosen !== null && s.models.includes(chosen) ? [chosen] : s.models;
  const manifest = manifestFor(job, {
    adapter,
    adapterVersion: s.adapterVersion,
    models,
    timeLimitSeconds: s.timeLimitSeconds,
    now: s.now,
  });

  const ask = job.ask ?? job.title;
  const prompt =
    job.lane === "research"
      ? researchPrompt({ question: ask, maxSources: 8 })
      : `# ${job.title}\n\n${ask}\n\n${RESULT_INSTRUCTION}`;

  return { manifest, prompt };
}
