import { checkManifest } from "../../../../packages/shared/src/manifest.ts";
import type { Manifest } from "../../../../packages/shared/src/manifest.ts";

export function manifestFor(
  job: { id: string; lane: "research" | "build"; budgetPence: number },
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

  const manifest: Manifest = {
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
