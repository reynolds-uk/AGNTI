import { readResult } from "./result.ts";
import { checkResult } from "../../shared/src/research.ts";
import { checkSources } from "../../shared/src/research-check.ts";

export interface ResearchDeps {
  runEngine(prompt: string): Promise<{ timedOut: boolean; overBudget: boolean }>;
  fetchPages(urls: string[]): Promise<Record<string, string>>; // the text of each source page, fetched by plain software
}

function answerOf(value: unknown): string | null {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const answer = (value as Record<string, unknown>).answer;
    if (typeof answer === "string") return answer;
  }
  return null;
}

export async function runResearchJob(
  i: { workDir: string; prompt: string },
  d: ResearchDeps,
): Promise<{ verdict: "passed" | "failed" | "needs-you"; reasons: string[]; answer: string | null }> {
  const run = await d.runEngine(i.prompt);
  const runReasons: string[] = [];
  if (run.timedOut) runReasons.push("the job ran past its time limit");
  if (run.overBudget) runReasons.push("the job went over its budget");
  if (runReasons.length > 0) return { verdict: "failed", reasons: runReasons, answer: null };

  const output = readResult(i.workDir);
  if (output === null) return { verdict: "failed", reasons: ["no result was written"], answer: null };

  let parsed: unknown;
  try {
    parsed = JSON.parse(output.text);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { verdict: "failed", reasons: [`the result is not valid JSON: ${message}`], answer: null };
  }

  const checked = checkResult(parsed);
  if (!checked.ok) {
    return {
      verdict: "failed",
      reasons: checked.problems.map((p) => `${p.path}: ${p.message}`),
      answer: answerOf(parsed),
    };
  }

  const result = checked.result;
  const pages = await d.fetchPages(result.sources.map((s) => s.url));
  const findings = checkSources(result, pages);
  const fails = findings.filter((f) => f.level === "fail").map((f) => f.what);
  const warns = findings.filter((f) => f.level === "warn").map((f) => f.what);

  if (fails.length > 0) return { verdict: "failed", reasons: fails, answer: result.answer };
  if (warns.length > 0) return { verdict: "needs-you", reasons: warns, answer: result.answer };
  return { verdict: "passed", reasons: [], answer: result.answer };
}
