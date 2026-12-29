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

/** A figure in the words: its money sign, the number, and what follows it: a per cent, pence, or a thousand and more.
 * Not a digit inside a name, as in Web3 or COVID-19. */
const FIGURE = /(?<![\p{L}\p{N}.,]|\p{L}-)(?:([£$€])\s?)?(\d[\d,]*(?:\.\d+)?)(?:(\s?%|\s?per ?cent\b)|\s?(k|m|bn|thousand|million|billion)\b|(\s?p|\s?pence)\b)?/giu;
/** Said before a figure that is not meant to the penny. */
const ROUGHLY = /\b(about|around|roughly|nearly|almost|approximately|some|over|under|circa|just)\s+(?:[a-z]+\s+)?[£$€]?$/i;
const NEAR = 0.05;

const SCALE: Record<string, number> = { hundred: 100, k: 1e3, m: 1e6, bn: 1e9, thousand: 1e3, million: 1e6, billion: 1e9 };
const SMALL = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");

/** A number as one value however it is written: 1,200 and 1200, 10 and 10.00. */
function valueOf(digits: string): number {
  return Number(digits.replace(/,/g, ""));
}

function times(value: number, by: number): number {
  return Number((value * by).toPrecision(12));
}

/** The values in a text, each with the signs it was seen with: a money sign, % for a share, or "" for none. */
type Figures = Map<number, Set<string>>;

/** Halves and quarters as they are printed, written out. */
function plainHalves(text: string): string {
  return text.replace(/(\d?)([\u00bc\u00bd\u00be])/g, (_, before: string, half: string) => `${before || "0"}${{ "\u00bc": ".25", "\u00bd": ".5", "\u00be": ".75" }[half]}`);
}

const MONEY: Record<string, string> = { u: "$", d: "$", e: "€", g: "£", p: "£" };

/** Money written with a word or a code, with its sign instead: 13.99 USD is $13.99, and never £13.99. Read from the left,
 * so that in "USD 13.99 GBP 11.99" each number keeps the code in front of it. */
function plainMoney(text: string): string {
  return plainHalves(text).replace(
    /\b(USD|EUR|GBP)\s?(\d[\d,]{0,15}(?:\.\d{1,6})?)|(?<![£$€\d.,])(\d[\d,]{0,15}(?:\.\d{1,6})?(?:\s?(?:k|m|bn|thousand|million|billion))?)\s?(USD|US dollars|dollars|EUR|euros?|GBP|pounds)\b/gi,
    (all, code: string | undefined, after: string, before: string, word: string) => (code !== undefined
      ? (code === code.toUpperCase() ? `${MONEY[code[0].toLowerCase()]}${after}` : all)
      : `${MONEY[word[0].toLowerCase()]}${before}`));
}

/** A UK telephone number, however it is spaced: 020 7946 0958 and +44 20 7946 0958 are one number. */
const PHONE = /(?<![\d.,+£$€])(?:(?:\+|00)44[ \u00a0-]?(?:\(0\)[ \u00a0]?)?|\(?0)[1-9](?:[)]?[ \u00a0-]?\d){8,9}(?!\d)/g;

function phoneOf(said: string): number {
  return Number(said.replace(/^(?:\+|00)44[^\d(]?(?:\(0\))?/, "").replace(/\D/g, ""));
}

/** A length of time said in a larger unit: two weeks may be told as 14 days. */
const LONGER: Record<string, { unit: string; by: number }> = { hour: { unit: "day", by: 24 }, day: { unit: "week", by: 7 }, month: { unit: "year", by: 12 } };

/** Every number in a text: 9,000, and also 9k, nine thousand, 99p as 0.99, and 9:30 as 9.30. */
function numbersIn(raw: string): Figures {
  const text = plainMoney(raw);
  const all: Figures = new Map();
  const add = (value: number, sign = "") => { const s = all.get(value); if (s) s.add(sign); else all.set(value, new Set([sign])); };
  for (const m of text.matchAll(/([£$€]\s?)?(\d[\d,]*(?:\.\d+)?)(?:(\s?%|\s?per ?cent\b)|\s?(k|m|bn|thousand|million|billion)\b|(\s?p|\s?pence)\b)?/gi)) {
    const sign = m[1]?.trim() ?? (m[3] === undefined ? "" : "%");
    const value = valueOf(m[2]);
    // "30m" with no money sign may be metres, and is then nothing else.
    if (m[4] === undefined) add(value, m[5] === undefined ? sign : "p");
    else if (m[4].toLowerCase() === "m" && sign === "") add(value, "m");
    if (m[4] !== undefined) add(times(value, SCALE[m[4].toLowerCase()]), sign);
    if (m[5] !== undefined) { add(value, "p"); add(times(value, 0.01), "£"); }
    // Numbers in a row with no space between them: 2023,2024,2025.
    if (m[2].includes(",") && !/^\d{1,3}(?:,\d{2,3})*(?:\.\d+)?$/.test(m[2])) for (const one of m[2].split(",").slice(0, 100)) if (one !== "") add(Number(one), sign);
    // How much of the world writes 9.99 and 1,200.
    if (/^\d+,\d\d?$/.test(m[2])) add(valueOf(m[2].replace(",", ".")), sign);
    if (/^\d{1,3}\.\d{3}$/.test(m[2])) add(Number(m[2].replace(".", "")), sign);
  }
  // £8-14k is eight thousand to fourteen thousand.
  for (const m of text.matchAll(/([£$€]\s?)?(\d[\d,]{0,15}(?:\.\d{1,6})?)\s?(?:-|\u2013|to)\s?[£$€]?\d[\d,]{0,15}(?:\.\d{1,6})?\s?(k|m|bn|thousand|million|billion)\b/gi)) add(times(valueOf(m[2]), SCALE[m[3].toLowerCase()]), m[1]?.trim() ?? "");
  for (const m of text.matchAll(/(\d[\d,]{0,15}(?:\.\d{1,6})?)\s?(?:metre|meter)s?\b/gi)) add(valueOf(m[1]), "m");
  // 15 to 20 per cent is two shares.
  for (const m of text.matchAll(/(\d{1,9}(?:\.\d{1,6})?)\s?(?:-|\u2013|to|and|or)\s?\d{1,9}(?:\.\d{1,6})?(?:\s?%|\s?per ?cent\b)/gi)) add(Number(m[1]), "%");
  for (const m of text.matchAll(/([£$€]\s?)?\b(\d{1,3}(?:[ \u00a0\u202f]\d{3}){1,4})\b/g)) add(Number(m[2].replace(/\D/g, "")), m[1]?.trim() ?? "");
  for (const m of text.matchAll(/\b(\d{1,2}):(\d\d)(?!\d)/g)) { add(Number(`${m[1]}.${m[2]}`)); if (Number(m[1]) > 12) add(Number(`${Number(m[1]) - 12}.${m[2]}`)); }
  for (const m of text.matchAll(/\b((?:19|20)\d\d)\s?[/\u2013-]\s?(\d\d)\b/g)) add(Number(m[1].slice(0, 2) + m[2]));
  for (const m of text.matchAll(/\b\d{1,2}\/\d{1,2}\/(\d\d)\b/g)) add(2000 + Number(m[1]));
  for (const m of text.toLowerCase().matchAll(/\b([a-z]{3,8}|\d{1,6}) and a half\b/g)) { const n = SMALL.includes(m[1]) ? SMALL.indexOf(m[1]) : Number(m[1]); if (!Number.isNaN(n)) add(n + 0.5); }
  for (const m of text.matchAll(/\b(half )?an? (hundred|thousand|million|billion)\b/gi)) add(times(SCALE[m[2].toLowerCase()], m[1] ? 0.5 : 1));
  for (const m of text.matchAll(PHONE)) add(phoneOf(m[0]), "phone");
  for (const m of text.toLowerCase().matchAll(/\b([a-z]{1,8}|\d{1,3})[ \u00a0-](day|week|year)s?\b/g)) {
    const n = m[1] === "a" || m[1] === "one" ? 1 : SMALL.includes(m[1]) ? SMALL.indexOf(m[1]) : Number(m[1]);
    if (n > 0) add(n, m[2]);
  }
  // Numbers written as words. A run of them is one number; anything else between two words ends it.
  let whole = 0;
  let part = 0;
  let open = false;
  let last = "";
  const end = () => { if (open) add(whole + part, "word"); whole = 0; part = 0; open = false; };
  for (const w of text.toLowerCase().match(/[a-z]+|[^a-z\s-]+/g) ?? []) {
    const small = SMALL.indexOf(w);
    const ten = TENS.indexOf(w);
    // "Twenty and thirty" are two numbers; "a hundred and thirty" is one.
    if (last === "and" && open && whole === 0 && part < 100 && (small >= 0 || ten >= 0)) end();
    if (small >= 0) { if (open && (SMALL.includes(last) || (TENS.includes(last) && small > 9))) end(); part += small; open = true; }
    else if (ten >= 0) { if (open && (SMALL.includes(last) || TENS.includes(last))) end(); part += (ten + 2) * 10; open = true; }
    else if (!open && (last === "a" || last === "an") && w.length > 2 && Object.hasOwn(SCALE, w)) { open = true; if (w === "hundred") part = 100; else whole = SCALE[w]; }
    else if (open && w === "hundred" && part > 100) { const n = part % 100; add(whole + part - n, "word"); whole = 0; part = n * 100; }
    else if (open && w === "hundred") part = (part || 1) * 100;
    else if (open && Object.hasOwn(SCALE, w) && w.length > 2) { if (whole >= SCALE[w]) { add(whole, "word"); whole = 0; } whole += (part || 1) * SCALE[w]; part = 0; }
    else if (!(open && w === "and")) end();
    last = w;
  }
  end();
  return all;
}

/** Whether a figure was seen with this sign. One seen with no sign, or written in words, may take any money sign; one
 * seen only as dollars is not pounds, and a share has to have been a share. */
function seen(known: readonly Figures[], value: number, sign: string): boolean {
  return known.some((k) => {
    const signs = k.get(value);
    if (signs === undefined) return false;
    if (signs.size === 1 && signs.has("m")) return sign === "";
    return sign === "" || signs.has(sign) || signs.has("word") || (sign !== "%" && signs.has(""));
  });
}

/** The figures in some words that `known` does not hold, three at most. A small count, such as "three of the 4 sites",
 * is the engine's own to make; a price, a share, a part of a number, a year or anything over twelve has to come from
 * somewhere. "About £14" may stand for £13.99. */
function strayFigures(words: string, known: readonly Figures[]): string[] {
  const stray: string[] = [];
  const note = (said: string) => { if (!stray.includes(said.trim())) stray.push(said.trim()); };
  // Round the clock is nobody's figure, and a time is one figure and not two: 9:30 is 9.30, and 17:45 is 5.45.
  const plain = plainMoney(words).replace(MARK, " ").replace(/\b24\/7\b/g, " ")
    .replace(/\b(\d{1,2}):(\d\d)(?!\d)/g, (_, h: string, m: string) => `${Number(h) > 12 ? Number(h) - 12 : Number(h)}.${m}`)
    // A telephone number is one figure: right as a whole, or wrong.
    .replace(PHONE, (said) => { if (!known.some((k) => k.get(phoneOf(said))?.has("phone"))) note(said); return " "; });
  for (const m of plain.matchAll(FIGURE)) {
    if (stray.length === 3) break;
    const bare = valueOf(m[2]);
    const value = m[4] === undefined ? bare : times(bare, SCALE[m[4].toLowerCase()]);
    const sign = m[1] ?? (m[3] !== undefined ? "%" : "");
    const matters = sign !== "" || m[5] !== undefined || !Number.isInteger(value) || value > 12;
    if (!matters) continue;
    // Pence are pence or a hundredth of a pound, and never pounds.
    if (m[5] !== undefined) {
      if (!seen(known, value, "p") && !seen(known, times(value, 0.01), "£")) note(m[0]);
      continue;
    }
    const metres = sign === "" && (m[4]?.toLowerCase() === "m" || /^\s?(?:metre|meter)s?\b/i.test(plain.slice(m.index + m[0].length, m.index + m[0].length + 8)));
    if (seen(known, value, sign) || (metres && known.some((k) => k.get(bare)?.has("m")))) continue;
    // £3-5 million and £8-14k: the first is as large as the second says.
    const by = /^\s?(?:-|\u2013|to|and)\s?[£$€]?\d[\d,.]{0,15}\s?(k|m|bn|thousand|million|billion)\b/i.exec(plain.slice(m.index + m[0].length, m.index + m[0].length + 40));
    if (by !== null && m[4] === undefined && seen(known, times(bare, SCALE[by[1].toLowerCase()]), sign)) continue;
    const unit = LONGER[/^[ \u00a0-](hour|day|month)s?\b/i.exec(plain.slice(m.index + m[0].length, m.index + m[0].length + 10))?.[1].toLowerCase() ?? ""];
    if (unit !== undefined && sign === "" && known.some((k) => k.get(value / unit.by)?.has(unit.unit))) continue;
    // A year is a year: five per cent of one is a century.
    const year = sign === "" && /^\d{4}$/.test(m[2]) && value >= 1900 && value < 2100;
    const roughly = year ? null : ROUGHLY.exec(plain.slice(Math.max(0, m.index - 40), m.index));
    const side = roughly?.[1].toLowerCase();
    if (roughly && known.some((k) => [...k.keys()].some((v) => v !== 0 && Math.abs(v - value) <= NEAR * v
      && (side === "over" ? v >= value : side === "under" ? v <= value : true) && seen([k], v, sign)))) continue;
    note(m[0]);
  }
  return stray.slice(0, 3);
}

/** What the engine was told beside the files, and may take a figure from. */
export interface Told {
  /** The question, and today's date. */
  asked?: string;
  /** Who each file is from, by its name: it counts for that file alone. */
  labels?: ReadonlyMap<string, string>;
}

/** The judge for a files research job. Plain software only.
 */
export function judgeFilesAnswer(text: string, files: InputFile[], told: Told = {}): FilesVerdict {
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
  const given = numbersIn(told.asked ?? "");
  const held = new Map(files.map((f) => [`file:${f.name}`, numbersIn(`${f.text}\n${told.labels?.get(f.name) ?? ""}`)] as const));
  for (const c of result.claims) {
    if (reasons.length >= 10) break;
    const known = [given, ...result.sources.filter((s) => c.sources.includes(s.n)).flatMap((s) => held.get(s.url) ?? [])];
    for (const x of strayFigures(c.text, known)) reasons.push(`a claim gives a figure that is not in the file it names: ${x}`);
  }
  for (const x of strayFigures(result.answer, [given, ...held.values()])) reasons.push(`the answer gives a figure that is in none of the files: ${x}`);
  // A mark with no source behind it would come to point at another one once the sources are numbered for the reader.
  for (const n of [...new Set(marks)].filter((m) => !result.sources.some((s) => s.n === m)).slice(0, 3)) reasons.push(`the words point at [${n}], and no source has that number`);
  if (reasons.length > 0) return { verdict: "failed", reasons, result };
  const warns = findings.filter((f) => f.level === "warn").map((f) => f.what);
  if (warns.length > 0) return { verdict: "needs-you", reasons: warns, result };
  return { verdict: "passed", reasons: [], result };
}

/** What is left of an answer once the points that did not hold are taken out of it. */
export interface Kept {
  result: ResearchResult;
  /** How many of its claims were left out, of how many. */
  left: number;
  of: number;
  /** True when the engine's own summary was kept, whole. */
  summary: boolean;
}

/**
 * One wrong figure should not cost the reader six right points. Takes out each source whose quote is not in its file and
 * each claim that rested on one or does not hold by itself. Nothing is mended, and nothing is added but a line that says what
 * was left out. What remains has to pass `judgeFilesAnswer`, whole, like any other answer. Null when it does not, or when
 * fewer than half of the claims are left: that is not a slip.
 */
export function keepWhatHolds(text: string, files: InputFile[], told: Told = {}): Kept | null {
  const { result: whole } = judgeFilesAnswer(text, files, told);
  if (whole === null) return null;
  const alone = (claims: ResearchResult["claims"], sources: ResearchResult["sources"], answer: string) =>
    judgeFilesAnswer(JSON.stringify({ ...whole, claims, sources, answer }), files, told).verdict === "passed";
  // A source is tried by itself, under a claim that says nothing. Of a number used twice, nobody can say which was meant; of
  // two sources from one file, the first is kept.
  const sources = whole.sources.filter((s, i) => whole.sources.filter((x) => x.n === s.n).length === 1 && whole.sources.findIndex((x) => x.url === s.url) === i
    && alone([{ text: "It is there.", sources: [s.n] }], [s], "It is there."));
  const stands = (n: number) => sources.some((s) => s.n === n);
  // "Source 2 says" points at a source as [2] does. With source 2 gone, it would come to point at another page.
  const points = (t: string) => [...t.matchAll(/\bsources? (\d{1,2})\b/gi)].every((m) => stands(Number(m[1])));
  // A claim that names a source which did not hold may have come from it alone. It goes, whatever else it names.
  const claims = whole.claims.filter((c) => c.sources.length > 0 && c.sources.every(stands) && points(c.text)
    && alone([c], sources.filter((s) => c.sources.includes(s.n)), "It is there."));
  const of = whole.claims.length;
  const left = of - claims.length;
  if (claims.length === 0 || claims.length * 2 < of) return null;
  const used = sources.filter((s) => claims.some((c) => c.sources.includes(s.n)));
  // The summary may rest on a claim that has gone, in words no software can check; and a sentence taken out of it can change
  // what the next one means. It is kept whole, when every claim held and it does too, or not at all.
  const summary = left === 0 && points(whole.answer) && alone(claims, used, whole.answer);
  if (!alone(claims, used, summary ? whole.answer : "These points passed.")) return null;
  const answer = summary ? whole.answer
    : left === 0 ? "These points passed the check. The summary of them did not, and was left out."
    : `${claims.length} of ${of} points passed the check, and ${claims.length === 1 ? "it is" : "they are"} below. The summary was left out, as it may have rested on ${left === 1 ? "the one that did not" : "those that did not"}.`;
  return { result: { ...whole, claims, sources: used, answer }, left, of, summary };
}

/** Said to the engine once, when the check finds its answer wanting. The check then judges what comes back, as strictly. */
export function correctionPrompt(reasons: readonly string[]): string {
  return [
    "Your answer was checked by plain software, word for word against the files. It found this:",
    reasons.slice(0, 10).map((r) => `- ${r.replace(/\s+/g, " ").slice(0, 300)}`).join("\n"),
    "Send the whole answer again, put right: JSON only, in the same shape. Copy each quote from the file it names, word for word and in one unbroken piece. Write each figure as the file writes it, and do no sums. Leave out a claim that no file supports, and change the answer to match. Do not use any tool.",
  ].join("\n\n");
}

/** Words with no address left in them that a screen could make a link of. The characters that the record takes out are
 * taken out first, or taking them out there would make the address whole again. */
export function noLinks(text: string): string {
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/:\/\//g, ": //");
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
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
  // "page-3" is this software's own name for a file, and means nothing to a reader: the site's name is put in its place.
  const named = (t: string) => t
    .replace(/\bpage-(\d{1,2})\b/g, (all) => { const at = places?.get(all)?.url; return at === undefined ? all : new URL(at).hostname.replace(/^www\./, ""); })
    .replace(/\b(source) (\d{1,2})(?=\s+(?:says|said|agrees|gives|shows|puts|has|lists|states)\b|[.,;:)]|$)/gi, (all, word: string, n: string) => (order.includes(Number(n)) ? `${word} ${as(Number(n))}` : all));
  const renumbered = (t: string) => named(t).replace(MARK, (all, list: string) => {
    const ns = list.split(",").map(Number);
    return ns.every((n) => order.includes(n)) ? `[${ns.map(as).join(", ")}]` : all;
  });
  // From the web, only the addresses this software read may be links. One in the engine's words, or beside a file it was
  // never given, is broken: a page may have put it there.
  const words = (t: string) => (places === undefined ? t : noLinks(t));
  const lines = [mask(words(renumbered(result.answer.trim()))), ""];
  for (const c of result.claims) lines.push(`- ${mask(words(renumbered(c.text.trim())))} [${[...new Set(c.sources)].map(as).sort((a, b) => a - b).join(", ")}]`);
  lines.push("", "Sources:");
  for (const s of result.sources.map((x) => ({ ...x, n: as(x.n) })).sort((a, b) => a.n - b.n)) {
    const place = places?.get(s.url.slice(5));
    // From the web, a quote is one line: with a line of its own inside it, it could write another source into the list.
    lines.push(place
      ? `${s.n}. ${mask(place.title)}, ${place.url}: "${mask(oneLine(noLinks(s.quote)))}"`
      : places !== undefined ? `${s.n}. ${mask(oneLine(noLinks(s.url.slice(5))))}: "${mask(oneLine(noLinks(s.quote)))}"`
      : `${s.n}. ${mask(s.url.slice(5))}: "${mask(s.quote.trim())}"`);
  }
  return lines.join("\n");
}
