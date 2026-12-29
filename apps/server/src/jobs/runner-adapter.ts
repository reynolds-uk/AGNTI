// Joins the job store and the manifests and prompts to the runner.
import type { JobStore, Job } from "./jobs.ts";
import { NotSent } from "./runner.ts";
import type { RunnerFile, RunnerInput, RunnerJobs } from "./runner.ts";
import { manifestFor } from "./manifest-for.ts";
import { givenFiles, sentLine, WEB_SENT_LINE } from "./job-files.ts";
import { keepAnswer, keepUnpassedAnswer } from "./job-answer.ts";
import type { RecordStore } from "../record/record.ts";
import { modelFor } from "../../../../packages/shared/src/model-rules.ts";
import type { Rule } from "../../../../packages/shared/src/model-rules.ts";
import { researchPrompt } from "../../../../packages/engines/src/research-prompt.ts";
import { RESULT_INSTRUCTION } from "../../../../packages/engines/src/result.ts";

/** record: when given, a passed job's answer is kept in it (only for a job that was given items). */
export function runnerJobs(store: JobStore, record?: RecordStore): RunnerJobs {
  return {
    ...(record === undefined ? {} : {
      keep(id: string, output: string): number | null {
        return keepAnswer(record, store, id, output);
      },
      keepUnpassed(id: string, output: string): void {
        keepUnpassedAnswer(store, id, output);
      },
    }),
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
      // The workshop reports its latest step each time it is asked; the same line is kept once.
      if (store.get(id)?.lastStep === line) return;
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
  /** The files of a job that was given items, already checked. With them the job is the first job's kind. */
  files?: RunnerFile[],
  /** The job reads pages the workshop finds for it: the same kind of job, with the same manifest, and no files. */
  web = false,
): RunnerInput {
  const adapter = job.lane === "research" ? s.adapter.research : s.adapter.build;
  const chosen = s.rules ? modelFor(s.rules, job) : null;
  const models = chosen !== null && s.models.includes(chosen) ? [chosen] : s.models;
  const manifest = manifestFor(files === undefined && !web ? job : { ...job, fromItems: true }, {
    adapter,
    adapterVersion: s.adapterVersion,
    models,
    timeLimitSeconds: s.timeLimitSeconds,
    now: s.now,
  });

  const ask = job.ask ?? job.title;
  if (files !== undefined || web) {
    // The Workshop's runner writes the prompt itself, around the files; it is sent the question alone,
    // all of it, on one line. Only its first line was sent once, and the rest was lost without a word.
    const question = ask.replace(/\s+/g, " ").trim();
    return { manifest, prompt: question.length > 0 ? question : job.title, ...(web ? { web: true as const } : { files }) };
  }
  const prompt =
    job.lane === "research"
      ? researchPrompt({ question: ask, maxSources: 8 })
      : `# ${job.title}\n\n${ask}\n\n${RESULT_INSTRUCTION}`;

  return { manifest, prompt };
}

type DispatchSettings = Parameters<typeof makeDispatchInput>[1];

/**
 * What to send for one queued job, read from the record now. For a job that was given items, every
 * item is checked again here, at the last moment before it leaves this machine; one that may not
 * leave stops the whole job (NotSent) and nothing is sent.
 */
export function dispatchFor(store: JobStore, record: RecordStore, id: string, s: DispatchSettings): RunnerInput {
  const job = store.get(id);
  if (!job) throw new Error(`no job ${id}`);
  let given: number[] | null;
  try {
    given = store.givenItems(id);
  } catch (e) {
    throw new NotSent(e instanceof Error ? e.message : String(e));
  }
  if (given === null && store.readsWeb(id)) {
    if (job.lane !== "research" || job.budgetPence !== 0) {
      throw new NotSent("a job that reads the web is a research job that spends nothing");
    }
    return { ...makeDispatchInput(job, s, undefined, true), note: WEB_SENT_LINE };
  }
  if (given === null) return makeDispatchInput(job, s);
  if (job.lane !== "research" || job.budgetPence !== 0) {
    throw new NotSent("a job that is given items is a research job that spends nothing");
  }
  const picked = givenFiles(record, given);
  if (!picked.ok) throw new NotSent(picked.error);
  return { ...makeDispatchInput(job, s, picked.files), note: sentLine(given) };
}
