import { checkManifest } from "../../../../packages/shared/src/manifest.ts";
import type { Manifest } from "../../../../packages/shared/src/manifest.ts";

/**
 * fromItems: the job reads what it is handed and nothing else (research only): items the owner gave it, or
 * pages the Workshop's own software found for it on the web, outside the job's walls. Its manifest
 * is the first job's: the gateway door only, so no web search; no authority at all, so no tool,
 * no file and nothing to ask for; and a budget of exactly 0.
 */
export function manifestFor(
  job: { id: string; lane: "research" | "build"; budgetPence: number; fromItems?: boolean },
  s: {
    adapter: string;
    adapterVersion: string;
    models: string[];
    timeLimitSeconds: number;
    now: Date;
  },
): Manifest {
  const deadline = new Date(
    s.now.getTime() + (s.timeLimitSeconds + 10 * 60) * 1000,
  ).toISOString();

  const fromItems = job.fromItems === true;
  if (fromItems && job.lane !== "research") {
    throw new Error(`Invalid manifest for job ${job.id}: only a research job is given items`);
  }
  if (fromItems && job.budgetPence !== 0) {
    throw new Error(`Invalid manifest for job ${job.id}: a job that is given items spends nothing`);
  }

  const manifest: Manifest = fromItems ? {
    manifestVersion: 1,
    jobId: job.id,
    engine: { adapter: s.adapter, version: s.adapterVersion },
    modelRoute: { allowedModels: s.models },
    environment: { network: "gateway", timeLimitSeconds: s.timeLimitSeconds },
    authority: { read: [], write: [], tools: [], mayAskFor: [] },
    budget: { currency: "GBP", limitMinor: 0 },
    deadline,
  } : {
    manifestVersion: 1,
    jobId: job.id,
    engine: { adapter: s.adapter, version: s.adapterVersion },
    modelRoute: { allowedModels: s.models },
    environment: {
      network: job.lane === "research" ? "gateway-and-search" : "gateway",
      timeLimitSeconds: s.timeLimitSeconds,
    },
    authority: {
      read: ["workspace", "context"],
      write: ["workspace", "output"],
      tools: [],
      mayAskFor:
        job.lane === "research"
          ? ["more-time", "a-decision"]
          : ["more-time", "more-budget", "a-decision"],
    },
    budget: { currency: "GBP", limitMinor: job.budgetPence },
    deadline,
  };

  const result = checkManifest(manifest);
  if (!result.ok) {
    const problems = result.problems
      .map((problem) => JSON.stringify(problem))
      .join("; ");
    throw new Error(`Invalid manifest for job ${job.id}: ${problems}`);
  }
  return result.manifest;
}
