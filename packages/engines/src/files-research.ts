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

/** The whole question on one line. A question of several lines was once cut to its first. */
function wholeQuestion(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 2000).trim();
}

/** A day as people write it: 28 December 2026. */
export function dayWords(day: Date): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(day);
}

/** The prompt: the question, the rules, the answer's exact shape, then each file in full.
 * The claims and quotes are asked for before the answer, so that the answer is written from them and not the other way round.
 * labels: who each file is from, by its name, when that is known. */
export function filesResearchPrompt(question: string, files: InputFile[], retrievedAt: string, note?: string, labels?: ReadonlyMap<string, string>): string {
  const day = new Date(retrievedAt);
  const parts = [
    "# Research from the files below",
    `Question: ${wholeQuestion(question)}`,
    ...(Number.isNaN(day.getTime()) ? [] : [`Today is ${dayWords(day)}.`]),
    "Use only the files below. Do not use any tool, the web or anything you remember from elsewhere.",
    ...(note === undefined ? [] : [note]),
    [
      "Work in this order.",
      "1. Claims. Pick the facts in the files that answer the question, one fact to a claim, 1 to 8 of them. Give names, figures and dates as the file gives them. Say who or what each fact is about by name; never write \"one provider\" or \"another site\". Every claim must name the files it rests on, by number.",
      "2. Sources. For each file you use, copy one short exact quote from it (at least four words and under 300 characters, word for word). List each file once at most, and only files a claim names.",
      "3. The answer, written from your claims alone, in two to six short sentences of plain words, at most 100 words. Open with the most useful answer your claims support, such as the usual range, even when it is not exactly what was asked. Then deal with every other part of the question. If the asker wants to do something, say what to do first. Do not go through the claims again one by one, and say nothing that goes against them. Write for someone who has not seen the files: do not say \"the files\".",
    ].join("\n"),
    [
      "Write every figure as the file writes it, and do no sums of your own: give an average only when a file states it, and otherwise the range from lowest to highest.",
      "Where the files differ, say so and say who says what. A price for a first year or a special offer is not the usual price: say which it is.",
      "Where a file is about an earlier year, say which year.",
      "If the files do not answer some part of the question, say which part in the last sentence, and only there. Do not guess.",
    ].join(" "),
    "Answer with JSON only, and nothing before or after it, in exactly this shape:",
    JSON.stringify({
      resultVersion: 1,
      claims: [{ text: "one claim", sources: [1] }],
      sources: [{ n: 1, url: `file:${files[0]?.name ?? "a.md"}`, title: files[0]?.name ?? "a.md", retrievedAt, quote: "an exact quote" }],
      answer: "the answer in plain words",
    }),
    `Each source's url is "file:" followed by the file's name exactly; its title is the file's name; its retrievedAt is ${retrievedAt}.`,
  ];
  for (const f of files) {
    const label = labels?.get(f.name);
    parts.push(`## File: ${f.name}${label === undefined ? "" : `\nFrom: ${label}`}\n<<<\n${f.text}\n>>>`);
  }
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

/** A figure in the words: its money sign, the number, and a per cent after it. Not a digit inside a name, as in Web3. */
const FIGURE = /(?<![\p{L}\p{N}.,])([£$€]\s?)?(\d[\d,]*(?:\.\d+)?)(?:(\s?%|\s?per ?cent\b)|\s?(k|m|bn|thousand|million|billion)\b)?/giu;

/** A number as one value however it is written: 1,200 and 1200, 10 and 10.00. */
function valueOf(digits: string): string {
  return String(Number(digits.replace(/,/g, "")));
}

const SCALE: Record<string, number> = { k: 1e3, m: 1e6, bn: 1e9, thousand: 1e3, million: 1e6, billion: 1e9 };
const SMALL = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");

/** Every number in a text, as values: 9,000, and also 9k and nine thousand. */
function numbersIn(text: string): Set<string> {
  const all = new Set<string>();
  for (const m of text.matchAll(/(\d[\d,]*(?:\.\d+)?)(?:\s?(k|m|bn|thousand|million|billion)\b)?/gi)) {
    all.add(valueOf(m[1]));
    if (m[2] !== undefined) all.add(scaled(m[1], m[2]));
    // 9,99 is how much of the world writes 9.99.
    if (/^\d+,\d\d$/.test(m[1])) all.add(valueOf(m[1].replace(",", ".")));
  }
  // Numbers written as words. A run of them is one number; anything else between two words ends it.
  let whole = 0;
  let part = 0;
  let open = false;
  const end = () => { if (open) all.add(String(whole + part)); whole = 0; part = 0; open = false; };
  for (const w of text.toLowerCase().match(/[a-z]+|[^a-z\s-]+/g) ?? []) {
    const small = SMALL.indexOf(w);
    const ten = TENS.indexOf(w);
    if (small >= 0) { part += small; open = true; }
    else if (ten >= 0) { part += (ten + 2) * 10; open = true; }
    else if (open && w === "hundred") part = (part || 1) * 100;
    else if (open && Object.hasOwn(SCALE, w) && w.length > 2) { whole += (part || 1) * SCALE[w]; part = 0; }
    else if (!(open && w === "and")) end();
  }
  end();
  return all;
}

function scaled(digits: string, by: string): string {
  return String(Number((Number(digits.replace(/,/g, "")) * SCALE[by.toLowerCase()]).toPrecision(12)));
}

/** The figures in some words that `known` does not hold. A small count, such as "three of the 4 sites", is the engine's
 * own to make; a price, a share, a part of a number, a year or anything over twelve has to come from somewhere. */
function strayFigures(words: string, known: ReadonlySet<string>): string[] {
  const stray: string[] = [];
  for (const m of words.replace(MARK, " ").matchAll(FIGURE)) {
    const value = valueOf(m[2]);
    const matters = m[1] !== undefined || m[3] !== undefined || value.includes(".") || Number(value) > 12;
    const held = known.has(value) || (m[4] !== undefined && known.has(scaled(m[2], m[4])));
    if (matters && !held && !stray.includes(m[0].trim())) stray.push(m[0].trim());
  }
  return stray;
}

/** The judge for a files research job. Plain software only.
 * asked: other words the engine was given and may take a figure from: the question, today's date, who each file is from. */
export function judgeFilesAnswer(text: string, files: InputFile[], asked = ""): FilesVerdict {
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
  // A quote shows that a page was read. That a figure is right needs more: it must be in a file its claim names.
  const given = numbersIn(asked);
  const held = new Map(files.map((f) => [`file:${f.name}`, numbersIn(f.text)] as const));
  const everywhere = new Set([...given, ...[...held.values()].flatMap((v) => [...v])]);
  for (const c of result.claims) {
    const known = new Set([...given, ...result.sources.filter((s) => c.sources.includes(s.n)).flatMap((s) => [...(held.get(s.url) ?? [])])]);
    for (const x of strayFigures(c.text, known).slice(0, 3)) reasons.push(`a claim gives a figure that is not in the file it names: ${x}`);
  }
  for (const x of strayFigures(result.answer, everywhere).slice(0, 3)) reasons.push(`the answer gives a figure that is in none of the files: ${x}`);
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
    "Send the whole answer again, put right: JSON only, in the same shape. Copy each quote from the file it names, word for word and in one unbroken piece. Write each figure as the file writes it, and do no sums. Leave out a claim that no file supports, and change the answer to match. Do not use any tool.",
  ].join("\n\n");
}

/** The result as the owner reads it: the answer, each claim with its numbers, each source with its quote.
 * places: for files that came from the web, the page each one is.
 * mask: done to every word but a page's address. An address is long and looks like a secret, and a masked one leads
 * somewhere else; this software read the page there itself, and the engine was never told it. */
export function filesAnswerText(
  result: ResearchResult, places?: ReadonlyMap<string, { title: string; url: string }>, mask: (text: string) => string = (t) => t,
): string {
  // The engine numbers the files as it was given them. A reader meets the numbers in the order they are used: 1, then 2.
  const marks = (t: string) => [...t.matchAll(MARK)].flatMap((m) => m[1].split(",").map(Number));
  const order = [...new Set([...marks(result.answer), ...result.claims.flatMap((c) => [...marks(c.text), ...c.sources]), ...result.sources.map((s) => s.n)])]
    .filter((n) => result.sources.some((s) => s.n === n));
  const as = (n: number) => (order.includes(n) ? order.indexOf(n) + 1 : n);
  const renumbered = (t: string) => t.replace(MARK, (all, list: string) => {
    const ns = list.split(",").map(Number);
    return ns.every((n) => order.includes(n)) ? `[${ns.map(as).join(", ")}]` : all;
  });
  const lines = [mask(renumbered(result.answer.trim())), ""];
  for (const c of result.claims) lines.push(`- ${mask(renumbered(c.text.trim()))} [${[...new Set(c.sources)].map(as).sort((a, b) => a - b).join(", ")}]`);
  lines.push("", "Sources:");
  for (const s of result.sources.map((x) => ({ ...x, n: as(x.n) })).sort((a, b) => a.n - b.n)) {
    const place = places?.get(s.url.slice(5));
    // From the web, a quote is one line: with a line of its own inside it, it could write another source into the list.
    lines.push(place
      ? `${s.n}. ${mask(place.title)}, ${place.url}: "${mask(s.quote.replace(/\s+/g, " ").trim())}"`
      : `${s.n}. ${mask(s.url.slice(5))}: "${mask(s.quote.trim())}"`);
  }
  return lines.join("\n");
}
