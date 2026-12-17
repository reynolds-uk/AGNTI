// A worker profile sets a job's limits: the lane, the model, the time and the budget.
import type { WorkerProfile } from "../../../../packages/shared/src/worker-profile.ts";
import type { StartInput } from "./start.ts";

export function applyProfile(
  input: StartInput,
  p: WorkerProfile,
): { ok: true; input: StartInput; model: string | null; timeLimitSeconds: number } | { ok: false; error: string } {
  if (input.lane !== p.lane) {
    return { ok: false, error: `${p.role} does ${input.lane} jobs only` };
  }
  if (input.budgetPence > p.budgetPence) {
    const pounds = (p.budgetPence / 100).toFixed(2);
    return { ok: false, error: `${p.role} may spend up to £${pounds} a job` };
  }
  return { ok: true, input, model: p.model, timeLimitSeconds: p.timeLimitSeconds };
}
