// T15-05: the ten-question test, run by hand on the Record machine.
// The questions and answers stay in files outside the repository and are never printed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chatSettings } from "./settings.ts";
import { buildMessages } from "./prompt.ts";
import { chatOnce, ModelError } from "../model/client.ts";
import type { ContextSource } from "../record/context.ts";
import { buildContext } from "../record/context.ts";
import { RecordStore } from "../record/record.ts";
import { assertOutsideRepository } from "../http/server.ts";

export interface QuestionSetOptions {
  questionsFile: string;
  dataDir: string;
  outFile: string;
  env: Record<string, string | undefined>;
  now?: () => number;
  ask?: typeof chatOnce;
}

export interface QuestionSetResult {
  asked: number;
  answered: number;
  failed: number;
}

function readQuestions(file: string): string[] {
  const raw = readFileSync(file, "utf8");
  const questions = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  if (questions.length === 0) throw new Error("the questions file has no questions");
  if (questions.length > 20) throw new Error("a question set holds at most 20 questions");
  return questions;
}

function sourceList(sources: ContextSource[]): string {
  if (sources.length === 0) return "None";
  return sources.map((s) => `${s.n}. ${s.source.title}`).join("\n");
}

function section(n: number, question: string, answer: string, sources: ContextSource[], elapsedMs: number): string {
  return [
    `## Question ${n}`,
    "",
    `**Question:** ${question}`,
    "",
    `**Answer:** ${answer}`,
    "",
    "**Sources:**",
    sourceList(sources),
    "",
    `**Time taken:** ${elapsedMs} ms`,
    "",
  ].join("\n");
}

export async function runQuestionSet(o: QuestionSetOptions): Promise<QuestionSetResult> {
  const questionsFile = resolve(o.questionsFile);
  const dataDir = resolve(o.dataDir);
  const outFile = resolve(o.outFile);
  assertOutsideRepository(dirname(questionsFile));
  assertOutsideRepository(dataDir);
  assertOutsideRepository(dirname(outFile));
  if (existsSync(outFile)) throw new Error(`the out file already exists: ${o.outFile}`);

  const questions = readQuestions(questionsFile);
  const settings = chatSettings(o.env);
  if (!settings) throw new Error("chat is off: set AGNTI_MODEL to the model's name");
  const model = {
    baseUrl: settings.baseUrl,
    model: settings.model,
    timeoutMs: settings.timeoutMs,
    maxTokens: settings.maxTokens,
  };
  const clock = o.now ?? (() => Date.now());
  const ask = o.ask ?? chatOnce;
  const store = new RecordStore({
    path: join(dataDir, "record.sqlite"),
    now: () => new Date(clock()).toISOString(),
  });

  const sections: string[] = [];
  let answered = 0;
  let failed = 0;
  try {
    for (let i = 0; i < questions.length; i++) {
      const question = questions[i];
      const started = clock();
      const pack = buildContext(store, question, { words: settings.contextWords });
      const messages = buildMessages(question, pack, []);
      let answer: string;
      try {
        answer = (await ask(model, messages)).trim();
        answered++;
      } catch (e) {
        if (!(e instanceof ModelError)) throw e;
        const words = e.message.replace(/\s+/g, " ").trim();
        answer = `the model did not answer: ${words}`;
        failed++;
      }
      const elapsed = Math.max(0, clock() - started);
      sections.push(section(i + 1, question, answer, pack.sources, elapsed));
    }
  } catch (e) {
    store.close();
    throw e;
  }
  store.close();

  const report = `# Question set report\n\n${sections.join("\n")}`;
  mkdirSync(dirname(outFile), { recursive: true, mode: 0o700 });
  writeFileSync(outFile, report, { mode: 0o600, flag: "wx" });
  return { asked: questions.length, answered, failed };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length !== 3) {
    console.error("usage: node apps/server/src/chat/question-set.ts <questions file> <data folder> <out file>");
    process.exitCode = 1;
    return;
  }
  try {
    const [questionsFile, dataDir, outFile] = args;
    const result = await runQuestionSet({ questionsFile, dataDir, outFile, env: process.env });
    console.log(
      `asked ${result.asked}, answered ${result.answered}, failed ${result.failed}, report in ${outFile}`,
    );
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
