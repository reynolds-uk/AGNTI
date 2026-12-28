// The jobs waiting for an answer that the command palette shows first. No React here, so the rules can be tested on their own.
import { api } from "./api.ts";
import { JOB_DETAIL_TITLE, JOB_NEEDS_YOU_LINE } from "./job-detail-model.ts";
import type { PaletteCommand } from "./palette-model.ts";

export const PALETTE_NEEDS_YOU_MAX = 3;
export const PALETTE_NEEDS_YOU_PREFIX = "Needs you: ";
export const PALETTE_NEEDS_YOU_TITLE = JOB_DETAIL_TITLE;
export const PALETTE_NEEDS_YOU_DETAIL = JOB_NEEDS_YOU_LINE;
export const PALETTE_NEEDS_YOU_MORE_DETAIL = "Open Work";

export interface PaletteNeedsYouJob {
  id: string;
  title: string;
}

export type PaletteJob = PaletteNeedsYouJob;
export type PaletteNeedsYou = PaletteNeedsYouJob;
export type PaletteWaitingJob = PaletteNeedsYouJob;

export interface PaletteNeedsYouLoader {
  load: () => Promise<readonly PaletteNeedsYouJob[]>;
}

export type PaletteJobsLoader = PaletteNeedsYouLoader;

export function titleOfJob(job: unknown): string | null {
  if (typeof job !== "object" || job === null || Array.isArray(job)) return null;
  const record = job as { id?: unknown; title?: unknown };
  if (typeof record.id !== "string" || record.id === "") return null;
  if (typeof record.title !== "string") return null;
  return record.title.trim() === "" ? PALETTE_NEEDS_YOU_TITLE : record.title;
}

export function listedNeedsYou(jobs?: readonly PaletteNeedsYouJob[] | null): PaletteNeedsYouJob[] {
  if (!Array.isArray(jobs)) return [];
  const out: PaletteNeedsYouJob[] = [];
  const seen = new Set<string>();
  for (const job of jobs) {
    const title = titleOfJob(job);
    if (title === null || typeof job !== "object" || job === null) continue;
    const id = (job as PaletteNeedsYouJob).id;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, title });
  }
  return out;
}

/** One command for each job waiting for an answer, then a line for any more that open Work. */
export function paletteNeedsYouCommands(
  jobs?: readonly PaletteNeedsYouJob[] | null,
): PaletteCommand[] {
  const listed = listedNeedsYou(jobs);
  if (listed.length === 0) return [];
  const commands: PaletteCommand[] = listed.slice(0, PALETTE_NEEDS_YOU_MAX).map((job) => {
    const shown = titleOfJob(job) ?? PALETTE_NEEDS_YOU_TITLE;
    return {
      id: `job-${job.id}`,
      label: `${PALETTE_NEEDS_YOU_PREFIX}${shown}`,
      detail: PALETTE_NEEDS_YOU_DETAIL,
      keywords: [
        shown, job.title, "needs you", "needs-you", "answer", "approve", "waiting",
        "job", "open job", "waiting for your answer",
      ],
      action: { type: "job", id: job.id },
    };
  });
  const more = listed.length - commands.length;
  if (more > 0) {
    commands.push({
      id: "needs-you-more",
      label: `${more} more ${more === 1 ? "needs" : "need"} you`,
      detail: PALETTE_NEEDS_YOU_MORE_DETAIL,
      keywords: ["more", "needs you", "waiting", "work", "open work", "jobs"],
      action: { type: "tab", tab: "work" },
    });
  }
  return commands;
}

export const paletteJobCommands = paletteNeedsYouCommands;

export function needsYouJobsFromReply(reply: unknown): PaletteNeedsYouJob[] {
  if (typeof reply !== "object" || reply === null || Array.isArray(reply)) return [];
  const list = (reply as { jobs?: unknown }).jobs;
  if (!Array.isArray(list)) return [];
  const out: PaletteNeedsYouJob[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const record = entry as { id?: unknown; title?: unknown; status?: unknown };
    if (typeof record.id !== "string" || record.id === "") continue;
    if (typeof record.title !== "string") continue;
    if (typeof record.status === "string" && record.status !== "needs-you") continue;
    if (seen.has(record.id)) continue;
    seen.add(record.id);
    out.push({ id: record.id, title: record.title });
  }
  return out;
}

/** One loader asks for the jobs that need an answer once, keeps them and never reports an error. */
export function paletteNeedsYouLoader(
  read: () => Promise<unknown> = () => api.jobs("needs-you"),
): PaletteNeedsYouLoader {
  let outcome: readonly PaletteNeedsYouJob[] | null = null;
  let inFlight: Promise<readonly PaletteNeedsYouJob[]> | null = null;
  const empty: readonly PaletteNeedsYouJob[] = [];
  const load = (): Promise<readonly PaletteNeedsYouJob[]> => {
    if (outcome !== null) return Promise.resolve(outcome);
    if (inFlight !== null) return inFlight;
    inFlight = Promise.resolve()
      .then(read)
      .then((reply) => {
        outcome = needsYouJobsFromReply(reply);
        return outcome;
      })
      .catch(() => {
        outcome = empty;
        return empty;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
  return { load };
}

export const paletteJobsLoader = paletteNeedsYouLoader;
export const paletteNeedsYouJobsLoader = paletteNeedsYouLoader;
