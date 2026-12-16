import { RESULT_INSTRUCTION } from "./result.ts";

export interface ResearchPromptBrief {
  question: string;
  why?: string;
  maxSources: number;
}

const MAX_FIELD_LENGTH = 500;

function firstLine(text: string): string {
  return text.split(/\r?\n/)[0].slice(0, MAX_FIELD_LENGTH);
}

export function researchPrompt(brief: ResearchPromptBrief): string {
  const parts: string[] = ["# Research", `Question: ${firstLine(brief.question)}`];

  if (brief.why !== undefined && brief.why.length > 0) {
    parts.push(`Why it matters: ${firstLine(brief.why)}`);
  }

  parts.push(`Use public web pages only. Use at most ${brief.maxSources} sources.`);
  parts.push(
    "Every claim must name the sources it rests on, by number. Copy a short exact quote from each source that supports what you say.",
  );
  parts.push(
    "Write the result as JSON with these fields: resultVersion (1), answer, claims (text and sources), sources (n, url, title, retrievedAt, quote).",
  );
  parts.push("Do not sign in anywhere, buy anything, install anything or send anything.");
  parts.push(RESULT_INSTRUCTION);

  return parts.join("\n\n");
}
