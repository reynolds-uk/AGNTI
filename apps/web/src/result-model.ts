import { plainVerdict } from "./verdict-words.ts";
import { clock, duration, money, recentDay, shortDay } from "./dates.ts";
import { countWords } from "./count-words.ts";
import { capitalFirst } from "./capital-first.ts";
import { answerBlocks } from "./cite-split.ts";
import { givenNotes, notesFromGiven } from "./job-notes-model.ts";
import type { ChosenNote, GivenNote } from "./job-notes-model.ts";
import { readJobAnswer, readWebAnswer } from "./job-answer-model.ts";
import type { AnswerQuote, PageQuote } from "./job-answer-model.ts";
import { titleFromQuestion } from "./new-job-model.ts";

export interface ResultJob {
  title: string;
  lane: "research" | "build";
  status: "passed" | "failed" | "stopped" | "needs-you";
  spentPence: number;
  budgetPence: number;
  startedAt: string | null;
  endedAt: string | null;
  reasons: string[];
}

const BADGES: Record<ResultJob["status"], "Passed" | "Failed" | "Stopped" | "Needs you"> = {
  passed: "Passed",
  failed: "Failed",
  stopped: "Stopped",
  "needs-you": "Needs you",
};

export function resultCard(
  job: ResultJob,
  now: Date,
): { title: string; badge: "Passed" | "Failed" | "Stopped" | "Needs you"; lines: string[]; reasons: string[]; needsYou: boolean } {
  const lines: string[] = [];
  lines.push(job.lane === "research" ? "Research" : "Build");
  const took = Date.parse(job.endedAt ?? "") - Date.parse(job.startedAt ?? "");
  if (Number.isFinite(took)) {
    lines.push(`Took ${duration(took)}`);
  }
  // What a job cost is worth a place when it cost something, or could have.
  if (job.spentPence !== 0 || job.budgetPence !== 0) lines.push(`Cost ${money(job.spentPence)} of ${money(job.budgetPence)}`);
  const ended = new Date(job.endedAt ?? "");
  if (!Number.isNaN(ended.getTime())) {
    lines.push(recentDay(ended, now) === "today" ? `Finished at ${clock(ended)}` : `Finished ${shortDay(ended, now)}`);
  }

  const reasons = job.reasons.slice(0, 5);
  if (job.reasons.length > 5) {
    reasons.push(`and ${job.reasons.length - 5} more`);
  }

  const needsYou = job.status === "needs-you" || (job.status === "failed" && job.reasons.length > 0);

  return {
    title: job.title,
    badge: BADGES[job.status] ?? "Stopped",
    lines,
    reasons,
    needsYou,
  };
}

// T50-06: a finished job's result reads like a document and can be kept.
// The view model is pure: it turns what the job routes return into the words and lists the sheet shows.

export type ResultTone = "ok" | "danger" | "neutral";
export type ResultStatus = "passed" | "failed" | "stopped";

export interface ResultSource {
  n?: number;
  id?: number | null;
  kind?: string;
  text?: string;
  origin?: "said" | "inferred" | "checked" | string;
  source?: {
    title?: string;
    locator?: string | null;
    kind?: string;
  } | null;
  passage?: string | null;
  at?: string | null;
  title?: string;
  locator?: string | null;
}

export interface ResultAnswerSource {
  n: number;
  id: number;
  kind: string;
  text: string;
  origin: "said" | "inferred" | "checked";
  source: { title: string; locator: string | null; kind: string };
  passage: string | null;
  at: string;
}

export interface ResultSourceView {
  key: string;
  n: number;
  id: number | null;
  title: string;
  kindWords: string;
  dateWords: string;
  locator: string | null;
  passage: string | null;
  canOpen: boolean;
  /** The page itself, for a source on the web: a plain https address, or null. */
  href: string | null;
  answer: ResultAnswerSource;
}

export interface ResultRestart {
  title: string;
  ask: string;
  lane: "research" | "build";
  pounds: string;
  /** The notes the job was given, for a job that was given some. The person's word about them is never carried. */
  notes?: ChosenNote[];
  /** The job read the web, so it starts again on the web. */
  reads?: "web";
}

export interface ResultViewJob {
  title: string;
  lane: "research" | "build";
  status: string;
  verdict?: string | null;
  result?: string | null;
  output?: string | null;
  answer?: string | null;
  sources?: ResultSource[] | null;
  spentPence: number;
  budgetPence: number;
  startedAt?: string | null;
  endedAt?: string | null;
  ask?: string | null;
  projectId?: number | null;
  projectName?: string | null;
  /** What the job was given to read; absent for a job that was given nothing. */
  given?: GivenNote[] | null;
  /** The job read the web. */
  web?: boolean;
  /** The item its checked answer was kept as. */
  answerItemId?: number | null;
  /** What a failed job wrote. It did not pass its check, and is in no record. */
  unpassed?: string | null;
}

export interface ResultView {
  title: string;
  status: ResultStatus;
  badge: "Passed" | "Failed" | "Stopped";
  tone: ResultTone;
  verdictLine: string;
  reasonLine: string | null;
  leadLine: string;
  resultText: string;
  blocks: ReturnType<typeof answerBlocks>;
  measure: string | null;
  emptyResult: boolean;
  sources: ResultSourceView[];
  keepText: string;
  canKeep: boolean;
  /** The item that already holds this answer, or null. */
  keptItemId: number | null;
  /** The job was given notes, so the sheet lists those and not "What it used". */
  wasGiven: boolean;
  /** What the answer quotes from each note it was given. */
  quotes: AnswerQuote[];
  /** The words shown did not pass their check: they stand under a heading and a warning of their own. */
  unpassed: boolean;
  /** What to say when there is no answer to show. */
  emptyLine: string;
  spendLine: string;
  restart: ResultRestart | null;
}

export const RESULT_WHAT_IT_USED = "What it used";
export const RESULT_PAGES_LINE = "Each quote was found on its page. Whether the page is right is for you to judge.";
export const RESULT_UNPASSED_TITLE = "What it wrote";
/** Put before the words when they are copied, so that they never travel without it. */
export const RESULT_UNPASSED_COPY = "This did not pass its check.";
export const RESULT_UNPASSED_LINE = "This did not pass, for the reason above. It is not in your notes, and Chat will never use it. Read the pages before you rely on any of it.";
export const RESULT_UNPASSED_NOTES_LINE = "This did not pass, for the reason above. It is not in your notes, and Chat will never use it. Check it against your notes before you rely on any of it.";
export const RESULT_NO_SOURCES = "No sources were kept for this result.";
export const RESULT_EMPTY_TEXT = "No result text was kept.";
export const RESULT_ANSWER_GONE = "The answer was taken back, so it is not shown here.";
export const RESULT_NO_ANSWER = "No answer was kept.";
export const RESULT_KEEP_LABEL = "Keep in my notes";
export const RESULT_KEEPING_LABEL = "Keeping it in your notes";
export const RESULT_KEEPING_WHY = "Keeping the result in your notes. Wait for it to finish.";
export const RESULT_KEEP_ERROR_REASON = "The result could not be saved. Try again.";
export const RESULT_KEEP_RETRY_LABEL = "Try again";
export const RESULT_KEPT_WORD = "Kept in your notes";
export const RESULT_OPEN_KEPT_LABEL = "Open";
export const RESULT_UNDO_LABEL = "Undo";
export const RESULT_UNDOING_LABEL = "Taking it back";
export const RESULT_UNDOING_WHY = "Taking the note back. Wait for it to finish.";
export const RESULT_UNDONE_LINE = "Taken back. It is no longer a current note.";
export const RESULT_UNDO_ERROR = "The note could not be taken back.";
/** On a job that has passed: the same question, to be asked again when the world has moved on. */
export const RESULT_ASK_AGAIN_LABEL = "Ask again";
export const RESULT_START_AGAIN_LABEL = "Start again";
export const RESULT_STARTED_LINE = "Started a new job.";
export const RESULT_OFFLINE_WHY = "You're offline";
export const RESULT_STOPPED_WHY = "You stopped this job before it finished.";
export const RESULT_FAILED_WHY = "The job failed without giving a reason.";
export const RESULT_PASSED_WORD = "This job passed.";
export const RESULT_FAILED_WORD = "This job failed.";
export const RESULT_STOPPED_WORD = "This job was stopped.";
export const RESULT_NOTE_LIMIT = 20_000;

const RESULT_SOURCE_KINDS: Record<string, string> = {
  note: "Note",
  decision: "Decision",
  fact: "Fact",
  commitment: "Promise",
  file: "Document",
  pack: "Pack",
  web: "Web page",
  conversation: "Conversation",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resultText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function sentence(value: string): string {
  const line = capitalFirst(oneLine(value));
  if (line === "") return "";
  return /[.!?]$/.test(line) ? line : `${line}.`;
}

function sameWords(a: string, b: string): boolean {
  const clean = (text: string) => oneLine(text).replace(/[.!?]+$/, "").toLowerCase();
  return clean(a) !== "" && clean(a) === clean(b);
}

function sourceKindWords(kind: unknown): string {
  const key = typeof kind === "string" ? kind.trim().toLowerCase() : "";
  return RESULT_SOURCE_KINDS[key] ?? "Source";
}

function validId(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : null;
}

/** A plain https address that a browser can read, or null: the screen takes its host's name out of it. */
function pageHref(kind: string, locator: string | null): string | null {
  if (kind !== "web" || locator === null || !/^https:\/\/[^\s"<>]+$/.test(locator)) return null;
  try { return new URL(locator).hostname === "" ? null : locator; } catch { return null; }
}

function sourceFor(raw: unknown, index: number, now: Date): ResultSourceView | null {
  if (!isRecord(raw)) return null;
  const inner = isRecord(raw.source) ? raw.source : null;
  const n = typeof raw.n === "number" && Number.isFinite(raw.n) && raw.n >= 1
    ? Math.floor(raw.n)
    : index + 1;
  const id = validId(raw.id);
  const sourceKind = typeof inner?.kind === "string" ? inner.kind : typeof raw.kind === "string" ? raw.kind : "";
  const title = resultText(inner?.title) || resultText(raw.title) || "Source not named";
  const locator = typeof inner?.locator === "string" && inner.locator.trim() !== ""
    ? inner.locator.trim()
    : typeof raw.locator === "string" && raw.locator.trim() !== ""
      ? raw.locator.trim()
      : null;
  const passage = typeof raw.passage === "string" && raw.passage.trim() !== "" ? raw.passage : null;
  const at = typeof raw.at === "string" ? raw.at : "";
  const parsedAt = at === "" ? NaN : Date.parse(at);
  const dateWords = Number.isFinite(parsedAt) ? shortDay(new Date(parsedAt), now) : "";
  const origin: ResultAnswerSource["origin"] = raw.origin === "checked" || raw.origin === "inferred"
    ? raw.origin
    : "said";
  const answerKind = typeof raw.kind === "string" && raw.kind.trim() !== "" ? raw.kind : "source";
  const answerSourceKind = sourceKind.trim() !== "" ? sourceKind : "source";
  const itemWord = sourceKindWords(answerKind);
  const kindWords = itemWord === "Source" ? sourceKindWords(answerSourceKind) : itemWord;
  const answerText = typeof raw.text === "string" ? raw.text : "";
  return {
    key: `${n}-${id ?? "none"}-${index}`,
    n,
    id,
    title,
    kindWords,
    dateWords,
    locator,
    passage,
    canOpen: id !== null,
    href: pageHref(sourceKind, locator),
    answer: {
      n,
      id: id ?? 0,
      kind: answerKind,
      text: answerText,
      origin,
      source: { title, locator, kind: answerSourceKind },
      passage,
      at: typeof raw.at === "string" ? raw.at : "",
    },
  };
}

function resultSources(value: unknown, now: Date): ResultSourceView[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry, index) => ({ item: sourceFor(entry, index, now), index }))
    .filter((entry): entry is { item: ResultSourceView; index: number } => entry.item !== null)
    .sort((a, b) => a.item.n - b.item.n || a.index - b.index)
    .map((entry) => entry.item);
}

/** The sources of a job that was given notes: each number in its answer, with the note it stands for and the quote. */
function quotedSources(quotes: AnswerQuote[], given: GivenNote[]): ResultSource[] {
  return quotes.map((quote) => {
    const note = given.find((item) => item.id === quote.itemId);
    const name = note?.name ?? "";
    return {
      n: quote.n,
      id: quote.itemId,
      kind: note?.kind ?? "note",
      text: quote.quote,
      source: { title: note?.title ?? name, locator: name, kind: "conversation" },
      passage: quote.quote,
    };
  });
}

/** The sources of a job that read the web: the page each number stands for, and the words quoted from it. */
function pageSources(pages: PageQuote[]): ResultSource[] {
  return pages.map((page) => ({
    n: page.n, id: null, kind: "web", text: page.quote, source: { title: page.title, locator: page.url, kind: "web" }, passage: page.quote,
  }));
}

/** "312 words · 2 minutes to read", or null when there is not a minute's reading: its length is then plain to see. */
export function resultMeasure(text: unknown): string | null {
  const words = typeof text === "string" ? text.trim() : "";
  if (words === "") return null;
  const count = words.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
  if (count < 200) return null;
  const minutes = Math.max(1, Math.ceil(count / 200));
  return `${countWords(count, "word", "words")} · ${countWords(minutes, "minute", "minutes")} to read`;
}

/** The note body to keep: the result's words, under the record's note limit. */
export function resultNoteText(text: unknown): string {
  const words = typeof text === "string" ? text.replaceAll("\u0000", "").trim() : "";
  if (words.length <= RESULT_NOTE_LIMIT) return words;
  // Never half of a character that takes two places, such as an emoji.
  return words.slice(0, RESULT_NOTE_LIMIT).replace(/[\uD800-\uDBFF]$/, "").trimEnd();
}

export function resultTone(status: ResultStatus): ResultTone {
  if (status === "passed") return "ok";
  if (status === "failed") return "danger";
  return "neutral";
}

/** Where a kept result went: "Kept in your notes in Kitchen refit." or "Kept in your notes." */
export function keepResultLine(projectName: unknown): string {
  const name = typeof projectName === "string" ? oneLine(projectName) : "";
  return name === "" ? `${RESULT_KEPT_WORD}.` : `${RESULT_KEPT_WORD} in ${name}.`;
}

/** The form for "Start again": the job's title, ask, lane, cap in pounds and notes, ready to edit. */
export function resultRestart(job: ResultViewJob): ResultRestart | null {
  // A job that read the web can be asked again when it has passed too: prices and news move on.
  if (job.status !== "failed" && job.status !== "stopped" && !(job.status === "passed" && job.web === true)) return null;
  const title = typeof job.title === "string" ? job.title.trim() : "";
  const ask = resultText(job.ask) || title;
  const budget = typeof job.budgetPence === "number" && Number.isFinite(job.budgetPence)
    ? Math.max(0, Math.round(job.budgetPence))
    : 0;
  const given = givenNotes(job.given);
  return {
    // A title that was only the question is left blank again, so it follows the question if that is changed.
    title: (given !== null || job.web === true) && title === titleFromQuestion(ask) ? "" : title,
    ask,
    lane: job.lane === "build" ? "build" : "research",
    pounds: String(budget / 100),
    ...(given === null ? {} : { notes: notesFromGiven(given) }),
    ...(job.web === true ? { reads: "web" as const } : {}),
  };
}

/** The designed result view for a finished job, or null while the job is still going. */
export function resultView(job: ResultViewJob, now: Date = new Date()): ResultView | null {
  if (!isRecord(job)) return null;
  const status = job.status;
  if (status !== "passed" && status !== "failed" && status !== "stopped") return null;
  const verdict = status === "passed" ? resultText(job.verdict) : plainVerdict(resultText(job.verdict));
  const badge: ResultView["badge"] = status === "passed" ? "Passed" : status === "failed" ? "Failed" : "Stopped";
  const verdictLine = status === "passed"
    ? RESULT_PASSED_WORD
    : status === "failed"
      ? RESULT_FAILED_WORD
      : RESULT_STOPPED_WORD;
  const reasonLine = status === "passed"
    ? null
    : status === "failed"
      ? sentence(verdict !== "" ? verdict : RESULT_FAILED_WHY)
      : sentence(verdict !== "" ? verdict : RESULT_STOPPED_WHY);
  const leadLine = reasonLine ?? verdictLine;

  const turnedDown = status === "failed" ? resultText(job.unpassed) : "";
  const explicit = turnedDown || resultText(job.result) || resultText(job.output) || resultText(job.answer);
  const given = givenNotes(job.given);
  const keptItemId = status === "passed" ? validId(job.answerItemId) : null;
  let body = "";
  if (explicit !== "") {
    body = status !== "passed" && reasonLine !== null && sameWords(explicit, reasonLine) ? "" : explicit;
  } else if (status === "passed" && given === null && job.web !== true) {
    body = verdict;
  }
  const answer = given === null ? { text: body, quotes: [] } : readJobAnswer(body, given);
  const fromWeb = job.web === true && given === null ? readWebAnswer(body) : null;
  body = fromWeb?.text ?? answer.text;
  const blocks = answerBlocks(body);
  const measure = resultMeasure(body);
  const sources = resultSources(fromWeb !== null ? pageSources(fromWeb.pages) : given === null ? job.sources : quotedSources(answer.quotes, given), now);
  const keepText = resultNoteText(body !== "" ? body : verdict);
  const spent = typeof job.spentPence === "number" && Number.isFinite(job.spentPence) ? Math.max(0, job.spentPence) : 0;
  const budget = typeof job.budgetPence === "number" && Number.isFinite(job.budgetPence) ? Math.max(0, job.budgetPence) : 0;
  return {
    title: typeof job.title === "string" ? job.title : "",
    status,
    badge,
    tone: resultTone(status),
    verdictLine,
    reasonLine,
    leadLine,
    resultText: body,
    blocks,
    measure,
    emptyResult: body === "",
    unpassed: turnedDown !== "" && body !== "",
    sources,
    keepText,
    // A job that was given notes keeps its own answer when it passes, so keeping it by hand is never offered.
    canKeep: given === null && job.web !== true && keptItemId === null && keepText.length > 0,
    keptItemId,
    wasGiven: given !== null,
    // Under a note, a quote reads as one that was found there.
    quotes: turnedDown === "" ? answer.quotes : [],
    emptyLine: given === null && job.web !== true ? RESULT_EMPTY_TEXT : status === "passed" ? RESULT_ANSWER_GONE : RESULT_NO_ANSWER,
    spendLine: `Spent ${money(spent)} of ${money(budget)}`,
    restart: resultRestart(job),
  };
}
