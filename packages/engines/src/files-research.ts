// Research from files the owner supplied: stage 0's check 2, run through AGNTI (order R1).
// The files go into the prompt, so the engine needs no tool, no web and nothing outside its sandbox.
// Plain software then checks the answer: the shape, and that every quote is really in the file it names.
import { validate } from "../../shared/src/schema.ts";
import type { Schema } from "../../shared/src/schema.ts";
import { resultSchema } from "../../shared/src/research.ts";
import type { ResearchResult } from "../../shared/src/research.ts";
import { checkSources } from "../../shared/src/research-check.ts";

export interface InputFile {
  name: string;
  text: string;
}

export const MAX_FILES = 10;
export const MAX_FILE_CHARS = 20_000;
export const MAX_TOTAL_CHARS = 40_000;
/** The fewest letters and digits in a quote, unless the whole file holds fewer. */
export const MIN_QUOTE = 8;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export type FilesCheck = { ok: true; files: InputFile[] } | { ok: false; problem: string };

/** 1 to 10 files, each { name, text }: a plain name, text with no control characters but newline and tab, size limits. */
export function checkInputFiles(value: unknown): FilesCheck {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_FILES) {
    return { ok: false, problem: `send 1 to ${MAX_FILES} files` };
  }
  const files: InputFile[] = [];
  const names = new Set<string>();
  let total = 0;
  for (const item of value) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) return { ok: false, problem: "each file must be an object" };
    const keys = Object.keys(item);
    if (keys.length !== 2 || !keys.includes("name") || !keys.includes("text")) {
      return { ok: false, problem: "each file has exactly a name and a text" };
    }
    const { name, text } = item as { name: unknown; text: unknown };
    if (typeof name !== "string" || !NAME.test(name)) {
      return { ok: false, problem: "a file name must be 1 to 64 letters, digits, dots, dashes or underscores" };
    }
    if (names.has(name)) return { ok: false, problem: `a file name is used twice: ${name}` };
    names.add(name);
    if (typeof text !== "string" || text.length === 0 || text.length > MAX_FILE_CHARS) {
      return { ok: false, problem: `${name}: text must be 1 to ${MAX_FILE_CHARS} characters` };
    }
    if (CONTROL.test(text)) return { ok: false, problem: `${name}: control characters other than newline and tab` };
    total += text.length;
    files.push({ name, text });
  }
  if (total > MAX_TOTAL_CHARS) return { ok: false, problem: `the files together must be at most ${MAX_TOTAL_CHARS} characters` };
  return { ok: true, files };
}

function firstLine(text: string): string {
  return (text.split(/\r?\n/)[0] ?? "").trim().slice(0, 500);
}

/** The prompt: the question, the rules, the answer's exact shape, then each file in full. */
export function filesResearchPrompt(question: string, files: InputFile[], retrievedAt: string, note?: string): string {
  const parts = [
    "# Research from the files below",
    `Question: ${firstLine(question)}`,
    "Use only the files below. Do not use any tool, the web or anything you remember from elsewhere.",
    ...(note === undefined ? [] : [note]),
    "Every claim must name the files it rests on, by number. For each file you use, copy one short exact quote from it (at least four words and under 300 characters, word for word). List each file once at most, and only files a claim names.",
    "Answer with JSON only, and nothing before or after it, in exactly this shape:",
    JSON.stringify({
      resultVersion: 1,
      answer: "a short answer in plain words",
      claims: [{ text: "one claim", sources: [1] }],
      sources: [{ n: 1, url: `file:${files[0]?.name ?? "a.md"}`, title: files[0]?.name ?? "a.md", retrievedAt, quote: "an exact quote" }],
    }),
    `Each source's url is "file:" followed by the file's name exactly; its title is the file's name; its retrievedAt is ${retrievedAt}.`,
  ];
  for (const f of files) parts.push(`## File: ${f.name}\n<<<\n${f.text}\n>>>`);
  return parts.join("\n\n");
}

/** The research result's own schema, with each source a supplied file instead of a web page, and at least one source. */
const filesResultSchema: Schema = (() => {
  const s = structuredClone(resultSchema) as Record<string, any>;
  s.properties.sources.minItems = 1;
  s.properties.sources.items.properties.url = { type: "string", pattern: "^file:[A-Za-z0-9][A-Za-z0-9._-]{0,63}$" };
  return s;
})();

/** Pulls the JSON out of the engine's answer: drops a model's thinking, then takes the outermost braces. */
export function answerJson(text: string): string | null {
  // One pass and no patterns: the engine's answer is untrusted, and 200,000 characters of the right kind held the
  // whole helper for many seconds. A fence needs no step of its own, since only what is between the braces is taken.
  let t = "";
  let at = 0;
  for (let end = 0; end >= 0;) {
    const open = text.indexOf("<think>", at);
    end = open < 0 ? -1 : text.indexOf("</think>", open);
    t += text.slice(at, end < 0 ? undefined : open);
    at = end + "</think>".length;
  }
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return t.slice(start, end + 1);
}

export interface FilesVerdict {
  verdict: "passed" | "failed" | "needs-you";
  reasons: string[];
  result: ResearchResult | null;
}

/** A source mark in the words, such as [2] or [1, 3], as the app reads them (apps/web/src/cite-split.ts). */
const MARK = /\[\s*(\d+(?:\s*,\s*\d+)*)\s*\]/g;

/** The judge for a files research job. Plain software only. */
export function judgeFilesAnswer(text: string, files: InputFile[]): FilesVerdict {
  const json = answerJson(text);
  if (json === null) return { verdict: "failed", reasons: ["the answer holds no JSON"], result: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (e) {
    return { verdict: "failed", reasons: [`the answer is not valid JSON: ${(e as Error).message}`], result: null };
  }
  const problems = validate(filesResultSchema, parsed);
  if (problems.length > 0) {
    return { verdict: "failed", reasons: problems.slice(0, 10).map((p) => `${p.path}: ${p.message}`), result: null };
  }
  const whole = parsed as ResearchResult;
  // A file that was read and that no claim rests on is no fault in the answer: it is left out, and never shown as a source.
  // One that the words themselves point at, as [2], is kept and its quote checked like the rest: left out, the mark would lead nowhere.
  const marks = [whole.answer, ...whole.claims.map((c) => c.text)].flatMap((t) => [...t.matchAll(MARK)].flatMap((m) => m[1].split(",").map(Number)));
  const cited = new Set([...whole.claims.flatMap((c) => c.sources), ...marks]);
  const result: ResearchResult = { ...whole, sources: whole.sources.filter((s) => cited.has(s.n)) };
  const reasons: string[] = [];
  if (result.answer.trim().length === 0) reasons.push("the answer is empty");
  const pages: Record<string, string> = {};
  for (const f of files) pages[`file:${f.name}`] = f.text;
  for (const s of result.sources) {
    if (!Object.hasOwn(pages, s.url)) reasons.push(`source ${s.n} names a file that was not supplied: ${s.url.slice(5)}`);
  }
  // A quote must show something: a space or a single letter is in every file. Letters and digits only are counted.
  const solid = (t: string) => [...t.matchAll(/[\p{L}\p{N}]/gu)].length;
  for (const s of result.sources) {
    if (solid(s.quote) < Math.min(MIN_QUOTE, solid(pages[s.url] ?? "")) || solid(s.quote) === 0) reasons.push(`source ${s.n} quote is too short to show anything`);
  }
  // The engine writes the time of reading itself. It is never shown, and this software knows when the files were read.
  const findings = checkSources(result, pages).filter((f) => !f.what.includes("has no fetched page") && !f.what.endsWith("was retrieved in the future") && !f.what.endsWith("is not cited by any claim"));
  for (const f of findings) if (f.level === "fail") reasons.push(f.what);
  if (reasons.length > 0) return { verdict: "failed", reasons, result };
  const warns = findings.filter((f) => f.level === "warn").map((f) => f.what);
  if (warns.length > 0) return { verdict: "needs-you", reasons: warns, result };
  return { verdict: "passed", reasons: [], result };
}

/** Said to the engine once, when the check finds its answer wanting. The check then judges what comes back, as strictly. */
export function correctionPrompt(reasons: readonly string[]): string {
  return [
    "Your answer was checked by plain software, word for word against the files. It found this:",
    reasons.slice(0, 10).map((r) => `- ${r.replace(/\s+/g, " ").slice(0, 300)}`).join("\n"),
    "Send the whole answer again, put right: JSON only, in the same shape. Copy each quote from the file it names, word for word and in one unbroken piece. Leave out a claim that no file supports, and change the answer to match. Do not use any tool.",
  ].join("\n\n");
}

/** The result as the owner reads it: the answer, each claim with its numbers, each source with its quote.
 * places: for files that came from the web, the page each one is.
 * mask: done to every word but a page's address. An address is long and looks like a secret, and a masked one leads
 * somewhere else; this software read the page there itself, and the engine was never told it. */
export function filesAnswerText(
  result: ResearchResult, places?: ReadonlyMap<string, { title: string; url: string }>, mask: (text: string) => string = (t) => t,
): string {
  const lines = [mask(result.answer.trim()), ""];
  for (const c of result.claims) lines.push(`- ${mask(c.text.trim())} [${c.sources.join(", ")}]`);
  lines.push("", "Sources:");
  for (const s of result.sources) {
    const place = places?.get(s.url.slice(5));
    // From the web, a quote is one line: with a line of its own inside it, it could write another source into the list.
    lines.push(place
      ? `${s.n}. ${mask(place.title)}, ${place.url}: "${mask(s.quote.replace(/\s+/g, " ").trim())}"`
      : `${s.n}. ${mask(s.url.slice(5))}: "${mask(s.quote.trim())}"`);
  }
  return lines.join("\n");
}
