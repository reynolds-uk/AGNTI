// An answer in Chat that is asked again by itself: whether its question makes sense alone, when it is asked, and what is said
// beside the words in the sheet. Plain rules, no AI, and no React here.
import { nextTime } from "../../../packages/shared/src/standing-rule.ts";
import { readTold, toldWords } from "./chat-second-model.ts";
import type { Told } from "./chat-second-model.ts";
import { ruleOf, whenWords } from "./standing-model.ts";
import type { StandingForm } from "./standing-model.ts";

/** What AGNTI says of the answer. */
export interface FromAnswer {
  chatId: string; turnId: number; ask: string; project: { id: number; name: string } | null; ai: string; aiName: string; web: boolean;
  /** Something was asked before it in the conversation. */ follows: boolean;
  /** The question right before it, when it is the first and may be asked together with it. */ first: string | null;
  /** What the answer had to go on that a job will not have. */ files: string[]; told: Told[]; earlier: boolean;
  /** Asked again as it is, the answer is the first of what the job wrote. */ counts: boolean;
}

export interface Again {
  from: FromAnswer; start: Partial<StandingForm>;
  /** Said under the words, or null. */ note: string | null;
  /** Words that an AI could make nothing of by themselves. They are not started with. */ unfinished: string | null;
}

export const AGAIN_LABEL = "Ask this again regularly";
export const HAD_LINE = "You have this one already, so no second one is made.";
export const SET_LINE = "It is set. The answer you have is its first.";
export const FOUND_ON_WORK = "You find it on Work.";
export const UNFINISHED = "This leans on what was said before. Say what it is about, so that it makes sense by itself.";
export const UNFINISHED_FILE = "This leans on a file that the job won't have. Say what it is about, so that it makes sense by itself.";
export const BOTH = "This leans on the question before it, so the two are asked together.";

// ---------------------------------------------------------------- does it stand alone

/** Said before the question itself, and nothing of it. */
const FILLER = /^(?:(?:ok(?:ay)?|so|yes|no|right|great|good|thanks|thank you|now|please)\b[,.!\s]*)+/i;
/** It is begun as the next thing somebody says, not as the first. */
const LEADS_ON = /^(?:and|also|but|or|then|plus|same|what about|how about|what of|why not|more|shorter|longer|simpler|again|go on|continue)\b/i;
/** It speaks of the answer, or picks from it. */
const OF_THE_ANSWER = /\b(?:you (?:just )?(?:said|wrote|told|mentioned|gave|listed)|your (?:last |first |previous )?(?:answer|list|table)|(?:the|as|see) above)\b|\b(?:the (?:others|former|latter)|the (?:\p{L}+ )?ones?|which (?:one|ones|of (?:them|these|those))|(?:what|who|where|anything|anyone) else|instead)\b(?! (?:who|that|which|with|in|on|at|of)\b)/iu;
/** "This week" is a time, and "is it going to rain" is about nothing before it. */
const TIMES = /\b(?:this|that|these|those) (?:coming |past |last |next )?(?:\d+ |few |two |three )?(?:mornings?|afternoons?|evenings?|days?|weekends?|weeks?|months?|quarters?|years?|spring|summer|autumn|winter|season|time|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|january|february|march|april|may|june|july|august|september|october|november|december)\b/gi;
const NO_IT = /\bit(?= (?:be |been )?(?:going to|(?:true|likely|possible|safe|legal|normal|time|cost|take|help|make sense) (?:to|if|that|when)|worth \p{L}+ing \p{L}+|(?:raining|snowing|cold|warm|hot|sunny|windy|dry|wet|rain|snow) (?:in|at|on|today|tomorrow|this)|(?:takes|costs) (?:\p{L}+ ){0,3}to|is (?:true|likely|possible|safe|legal|normal|time) (?:to|that))\b)/giu;
/** Said before what they are: "these three companies: ...", "those who paid". */
const NAMED_AFTER = /\b(?:these|those|this)\b(?=[^.?!\n]*:\s*\S)|\bthose(?= (?:who|that|which|with|in|on|of|from|we|i)\b)/gi;
const POINTS = /\b(?:it|they|them|he|she|him|these|those|this)\b/i;
/** "The things that I promised" points at nothing before it; "explain that" and "is that cheap" do. */
const THAT = /^that\b|^(?:is|was|does|did|will|would|could|can|has) that\b|\b(?:about|of|for|to|with|from|like|on|by|after|before|do|explain|compare|repeat|make)\s+that\b(?!\s+(?:i|we|you|the|a|an|my|our|they|he|she)\b)|\bthat(?=\s*$)/i;
const OWNED = /\b(?:its|their|his|her|theirs|hers)\b/i;
/** Whose it is, said earlier in the same breath: "what did Quayside do to its prices", "what do cafes charge for their coffee". */
const OWNER = /[\p{L}\p{N},]\s+\p{Lu}[\p{L}\p{N}]+|\b(?:do|does|did|have|has|will|can)\s+(?:(?:the|my|our)\s+)?(?!i\b|we\b|you\b)\p{Ll}{3,}|\b(?:are|were)\s+(?:(?:the|my|our)\s+)?\p{Ll}{3,}s\b/u;
const CLAUSE = /[,.;:!?\n]+|\b(?:and|but|or|if|when|while|because|since|so|whether|than)\b/i;
/** Words that name nothing. */
const EMPTY = new Set("what when where which who whom whose why how much many does did are was were will would could should can may might have has had the for from with about our your you not any some more most very please tell show give find look check see make list say ask know there here been being get got put let now still all".split(" "));
const names = (part: string): boolean => (part.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).some((w) => !EMPTY.has(w));

/** Whether a word such as "it" has nothing in the question itself to point at. */
function pointsAway(question: string): boolean {
  let named = false;
  for (const part of question.replace(TIMES, " ").replace(NO_IT, " ").replace(NAMED_AFTER, " ").split(CLAUSE)) {
    const own = OWNED.exec(part);
    if (!named && (POINTS.test(part) || THAT.test(part.trim()) || (own !== null && !OWNER.test(part.slice(0, own.index))))) return true;
    named ||= names(part);
  }
  return false;
}

/** Whether a question that came after another one makes no sense without it. Judged by English words. */
export function leans(question: string): boolean {
  const text = question.trim().replace(FILLER, "");
  return (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length < 4 || LEADS_ON.test(text) || OF_THE_ANSWER.test(text) || pointsAway(text);
}

const OF_A_FILE = /\b(?:attached|attachment|file|files|picture|photo|image|screenshot|pdf|document|page|spreadsheet|sheet|here)\b/i;

/** The first question and the one that leans on it, each on its own line. */
const together = (first: string, then: string): string => `${first.trim().replace(/([\p{L}\p{N})])$/u, "$1.")}\n${then.trim().replace(/^\p{Ll}/u, (c) => c.toUpperCase())}`;

// ---------------------------------------------------------------- when

const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const HOURS = ["twelve", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"];
const EVERY = "(?:every|each)(?: single)?";

/** The time in "every Monday at seven", or null. */
function timeIn(text: string, late: boolean): string | null {
  const m = new RegExp(`\\bat (?:(\\d{1,2})(?:[:.](\\d{2}))?|(${HOURS.join("|")}|noon))\\b\\s*(am|pm)?`, "i").exec(text);
  if (m === null) return null;
  const word = m[3]?.toLowerCase();
  let h = word === "noon" ? 12 : word === undefined ? Number(m[1]) : HOURS.indexOf(word) || 12;
  const half = m[4]?.toLowerCase();
  // Nobody means four in the night when they say four.
  if (h < 12 && (half === "pm" || (half === undefined && m[2] === undefined && (late || (h > 0 && h < 6))))) h += 12;
  if (h === 12 && half === "am") h = 0;
  const minute = Number(m[2] ?? 0);
  return h > 23 || minute > 59 ? null : `${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** When to ask again, as far as the question says it itself. Otherwise Mondays at 07:00. */
export function whenSaid(question: string): Pick<StandingForm, "every" | "weekday" | "time"> {
  const text = question.toLowerCase();
  const has = (words: string): boolean => new RegExp(`\\b(?:${words})\\b`).test(text);
  const late = has("evening|night|tonight|afternoon");
  const day = DAY_NAMES.findIndex((d) => has(`${EVERY} ${d}|on ${d}s|${d} (?:morning|afternoon|evening|night)s`));
  const often = day >= 0 || has(`${EVERY} (?:day|morning|afternoon|evening|night|weekday|working day|week|month)|daily|weekly|monthly`);
  const every = day >= 0 ? "week" : has(`${EVERY} (?:weekday|working day)|weekdays`) ? "weekday"
    : has(`${EVERY} (?:day|morning|afternoon|evening|night)|daily`) ? "day" : has(`${EVERY} week|weekly`) ? "week" : has(`${EVERY} month|monthly`) ? "month"
      : has("today|tonight|tomorrow|yesterday|this (?:morning|afternoon|evening)") ? "day" : has("this month|last month|past month") ? "month" : "week";
  // A time that is not said to come round again is the time of something else.
  return { every, weekday: String(day >= 0 ? day : 1), time: (often ? timeIn(text, late) : null) ?? (has(`(?:${EVERY}|${DAY_NAMES.join("|")}) (?:evening|night)s?`) ? "18:00" : "07:00") };
}

// ---------------------------------------------------------------- what the sheet says

/** What the first answer had to go on and the job will not have, in one line. */
function withoutLine(from: FromAnswer): string | null {
  const had = [...(from.files.length === 0 ? [] : [from.files.length === 1 ? from.files[0]! : `${from.files.length} files`]), ...(from.told.length === 0 ? [] : [toldWords(from.told)]), ...(from.earlier ? ["what was said before it"] : [])];
  if (had.length === 0) return null;
  return `This answer also had ${had.length > 1 ? `${had.slice(0, -1).join(", ")} and ${had.at(-1)}` : had[0]} to go on. The job won't have that.`;
}

export function askAgain(from: FromAnswer): Again {
  const start: Partial<StandingForm> = { ask: from.ask, web: from.web, projectId: from.project?.id ?? null, ai: from.ai, ...whenSaid(from.ask) };
  if (from.files.length > 0 && (OF_A_FILE.test(from.ask) || leans(from.ask))) return { from, start, note: UNFINISHED_FILE, unfinished: from.ask };
  if (!from.follows || !leans(from.ask)) return { from, start, note: withoutLine(from), unfinished: null };
  // Two that both lean are a puzzle still, and "what you said" is about an answer that is not there.
  if (from.first === null || LEADS_ON.test(from.first) || pointsAway(from.first) || /\byour? (?:just |last )?(?:said|wrote|told|answer|list)\b|\babove\b/i.test(from.ask)) return { from, start, note: UNFINISHED, unfinished: from.ask };
  const ask = together(from.first, from.ask);
  return { from, start: { ...start, ask, ...whenSaid(ask) }, note: BOTH, unfinished: null };
}

const same = (a: string, b: string): boolean => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
export const isUnfinished = (again: Again, ask: string): boolean => again.unfinished !== null && same(again.unfinished, ask);

/** Said last, when the answer stands as the job's first: then it is not asked at once. */
export function countsWords(again: Again, form: StandingForm, ai: string, now: Date): string | null {
  const { from } = again;
  const rule = ruleOf(form);
  if (!from.counts || typeof rule === "string" || form.ask.trim() !== from.ask || form.web !== from.web || form.projectId !== (from.project?.id ?? null) || ai !== from.ai) return null;
  return `The answer you have counts as its first. It runs next ${whenWords(nextTime(rule, now).toISOString(), now)}, and then says what changed.`;
}

/** Another AI does it than the one that answered, because that one can't. */
export function otherAiWords({ from }: Again, form: StandingForm, id: string, ais: readonly { id: string; name: string }[]): string | null {
  const by = ais.find((a) => a.id === id);
  if (by === undefined || form.ai !== from.ai || id === form.ai) return null;
  return `${from.aiName} ${!ais.some((a) => a.id === from.ai) ? "can't be asked now" : form.web ? "can't look on the web from here" : "may not read your notes"}, so ${by.name} does it.`;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function readFrom(v: unknown): FromAnswer | null {
  if (!isObj(v) || typeof v.chatId !== "string" || !Number.isSafeInteger(v.turnId) || typeof v.ask !== "string" || v.ask === "") return null;
  const p = isObj(v.project) && Number.isSafeInteger(v.project.id) && typeof v.project.name === "string" ? { id: Number(v.project.id), name: v.project.name } : null;
  return {
    chatId: v.chatId, turnId: Number(v.turnId), ask: v.ask, project: p, ai: String(v.ai ?? ""), aiName: String(v.aiName ?? ""), web: v.web === true, follows: v.follows === true,
    first: typeof v.first === "string" && v.first !== "" ? v.first : null, files: Array.isArray(v.files) ? v.files.filter((f): f is string => typeof f === "string") : [],
    told: readTold(v.told), earlier: v.earlier === true, counts: v.counts === true,
  };
}
