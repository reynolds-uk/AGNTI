import { RESULT_INSTRUCTION } from "./result.ts";

export interface PromptSpec {
  title: string;
  goal: string;
  mayTouch: string[];
  frozenTests: string[];
  doneWhen: string[];
  timeLimitSeconds: number;
}

export function buildPrompt(spec: PromptSpec): string {
  const goal = spec.goal
    .split("\n")
    .map((line) => (line.startsWith("#") ? ` ${line}` : line))
    .join("\n");

  const parts: string[] = [`# ${spec.title}`, goal];

  parts.push(
    ["You may change only these files:", ...spec.mayTouch.map((path) => `- ${path}`)].join("\n"),
  );

  if (spec.frozenTests.length > 0) {
    parts.push(
      [
        "These tests are fixed. Do not change, move or delete them; make the code pass them:",
        ...spec.frozenTests.map((path) => `- ${path}`),
      ].join("\n"),
    );
  }

  parts.push(
    [
      "Your work is done when every one of these commands exits 0:",
      ...spec.doneWhen.map((command) => `- \`${command}\``),
    ].join("\n"),
  );

  const minutes = Math.ceil(spec.timeLimitSeconds / 60);
  parts.push(`You have ${minutes} minutes.`);
  parts.push("Do not commit, push, install anything or reach the internet.");
  parts.push(RESULT_INSTRUCTION);

  return parts.join("\n\n");
}
