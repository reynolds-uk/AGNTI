import { fingerprint, frozenChanges } from "./frozen.ts";
import { judge } from "./judge.ts";
import { outsideAllowed, touchedFiles } from "./touched.ts";

export interface BuildJobDeps {
  runEngine(prompt: string): Promise<{ timedOut: boolean; overBudget: boolean }>;
  patch(): Promise<string>;
  run(cmd: string): Promise<{ code: number | null; timedOut: boolean }>;
}

export interface BuildJobInput {
  root: string;
  prompt: string;
  mayTouch: string[];
  frozenTests: string[];
  doneWhen: string[];
}

export interface BuildJobResult {
  verdict: "passed" | "failed";
  reasons: string[];
  touched: string[];
  patch: string;
}

export async function runBuildJob(i: BuildJobInput, d: BuildJobDeps): Promise<BuildJobResult> {
  const before = fingerprint(i.root, i.frozenTests);
  const engine = await d.runEngine(i.prompt);
  const patch = await d.patch();
  const touched = touchedFiles(patch);
  const outside = outsideAllowed(touched, i.mayTouch);
  const after = fingerprint(i.root, i.frozenTests);
  const frozen = frozenChanges(before, after);

  const commands: { cmd: string; code: number | null; timedOut: boolean }[] = [];
  if (!engine.timedOut && !engine.overBudget) {
    for (const cmd of i.doneWhen) {
      const result = await d.run(cmd);
      commands.push({ cmd, code: result.code, timedOut: result.timedOut });
    }
  }

  const verdict = judge({
    touched,
    outside,
    frozen,
    commands,
    timedOut: engine.timedOut,
    overBudget: engine.overBudget,
  });

  return {
    verdict: verdict.verdict,
    reasons: verdict.reasons,
    touched,
    patch,
  };
}
