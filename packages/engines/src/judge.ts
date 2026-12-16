export interface JudgeInput {
  touched: string[]; // files the patch touched
  outside: string[]; // touched files not in May touch
  frozen: { path: string; change: "changed" | "removed" | "added" }[];
  commands: { cmd: string; code: number | null; timedOut: boolean }[]; // the Done-when commands, in order
  timedOut: boolean; // the job ran past its time limit
  overBudget: boolean;
}

export interface Verdict {
  verdict: "passed" | "failed";
  reasons: string[];
}

export function judge(input: JudgeInput): Verdict {
  const reasons: string[] = [];

  if (input.timedOut) reasons.push("the job ran past its time limit");
  if (input.overBudget) reasons.push("the job went over its budget");
  if (input.touched.length === 0) reasons.push("the engine changed nothing");

  for (const path of input.outside) {
    reasons.push(`changed a file it was not allowed to: ${path}`);
  }

  for (const test of input.frozen) {
    reasons.push(`a frozen test was ${test.change}: ${test.path}`);
  }

  if (input.commands.length === 0) {
    reasons.push("no Done-when commands were run");
  }

  for (const command of input.commands) {
    if (command.timedOut) {
      reasons.push(`timed out: ${command.cmd}`);
    } else if (command.code !== 0) {
      reasons.push(`failed: ${command.cmd}`);
    }
  }

  return reasons.length === 0
    ? { verdict: "passed", reasons: [] }
    : { verdict: "failed", reasons };
}
