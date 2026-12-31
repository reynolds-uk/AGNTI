// Recordings as the screens know them: what comes from AGNTI, read carefully, and the words that are said about them. No React here.
import { OUTCOME_PARTS, clockOf, lengthWords } from "../../../packages/shared/src/recording.ts";
import type { Outcome, OutcomePart, Paragraph, RecordingRow, RecordingState, RecordingView } from "../../../packages/shared/src/recording.ts";
import { clock, recentDay } from "./dates.ts";

export const RECORDINGS_PATH = "/recordings";
export const RECORDINGS_TITLE = "Recordings";
export const RECORD_MEETING = "Record a meeting";
export const RECORD_LINE = "It writes down what is said, what was decided and who promised what";
/** Null for the list, an id for one, undefined for another address. */
export function readRecordingLink(address: string): string | null | undefined {
  const m = /^\/recordings(?:\/([A-Za-z0-9_-]{22})?)?$/.exec(address);
  return m === null ? undefined : m[1] ?? null;
}

export interface NewRecording { title: string; projectId: number | null; confidential: boolean; language: string; writeUp: boolean; at?: string }
export interface SpeechView { name: string; page: string | null; site: string; languages: { id: string; name: string; ready: boolean; size: number }[]; fetching: { language: string; done: number } | null; wrong: string | null }
export interface RecordingsView { recordings: RecordingRow[]; speech: SpeechView; writer: { name: string; outside: boolean } | null; off: string | null }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const orNull = (v: unknown): string | null => text(v) || null;
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
const ID = /^[A-Za-z0-9_-]{22}$/;
const STATES = new Set<unknown>(["recording", "hearing", "writing", "ready"]);
const PARTS = new Set<unknown>(OUTCOME_PARTS);

export function parseRow(v: unknown): RecordingRow | null {
  if (!isObj(v) || !ID.test(text(v.id)) || !STATES.has(v.state) || !Number.isFinite(Date.parse(text(v.at)))) return null;
  const p = isObj(v.project) && Number.isSafeInteger(v.project.id) ? { id: v.project.id as number, name: text(v.project.name) || "A project" } : null;
  // Only a plain no makes it one that may be told.
  return { id: text(v.id), title: text(v.title) || "Recording", project: p, confidential: v.confidential !== false, at: text(v.at), seconds: num(v.seconds), state: v.state as RecordingState, problem: orNull(v.problem) };
}
const paragraph = (v: unknown): Paragraph[] => (isObj(v) && text(v.text) !== "" ? [{ at: num(v.at), text: text(v.text) }] : []);
const outcome = (v: unknown): Outcome[] => (isObj(v) && PARTS.has(v.part) && text(v.text) !== ""
  ? [{ part: v.part as OutcomePart, text: text(v.text), on: Array.isArray(v.on) ? v.on.filter((n): n is number => Number.isSafeInteger(n) && (n as number) >= 0) : [], item: Number.isSafeInteger(v.item) ? v.item as number : null }] : []);
const writerOf = (v: unknown): RecordingView["writer"] => (isObj(v) && text(v.name) !== "" ? { name: text(v.name), outside: v.outside !== false } : null);
export function parseRecording(v: unknown): RecordingView | null {
  const row = parseRow(v);
  if (row === null || !isObj(v) || !Array.isArray(v.paragraphs) || !Array.isArray(v.outcomes)) return null;
  // Each outcome is known by its place, so one that can't be read takes all of them with it.
  const outcomes = v.outcomes.flatMap(outcome);
  return {
    ...row, language: text(v.language) || "en", paragraphs: v.paragraphs.flatMap(paragraph), outcomes: outcomes.length === v.outcomes.length ? outcomes : [], heard: num(v.heard),
    by: orNull(v.by), wroteAt: orNull(v.wroteAt), sound: isObj(v.sound) ? { until: orNull(v.sound.until) } : null, writer: writerOf(v.writer), off: orNull(v.off),
  };
}
export function parseSpeech(v: unknown): SpeechView | null {
  if (!isObj(v) || !Array.isArray(v.languages)) return null;
  return {
    name: text(v.name), page: /^https:\/\/\S+$/.test(text(v.page)) ? text(v.page) : null, site: text(v.site),
    languages: v.languages.flatMap((l: unknown) => (isObj(l) && text(l.id) !== "" ? [{ id: text(l.id), name: text(l.name) || text(l.id), ready: l.ready === true, size: num(l.size) }] : [])),
    fetching: isObj(v.fetching) ? { language: text(v.fetching.language), done: Math.min(1, num(v.fetching.done)) } : null, wrong: orNull(v.wrong),
  };
}
export function parseRecordings(v: unknown): RecordingsView | null {
  const speech = isObj(v) ? parseSpeech(v.speech) : null;
  if (!isObj(v) || !Array.isArray(v.recordings) || speech === null) return null;
  return { recordings: v.recordings.flatMap((r) => { const row = parseRow(r); return row === null ? [] : [row]; }), speech, writer: writerOf(v.writer), off: orNull(v.off) };
}

// ---------------------------------------------------------------- what is said

export const PART_TITLES: Record<OutcomePart, string> = { about: "In short", decided: "Decided", promised: "Promised", open: "Still open" };
export function rowLine(r: RecordingRow): string {
  if (r.problem !== null) return r.problem;
  if (r.state === "recording") return "Being recorded";
  const at = new Date(r.at), begin = `${recentDay(at)}, ${lengthWords(r.seconds)}`;
  const line = `${begin.charAt(0).toUpperCase()}${begin.slice(1)}`;
  return r.state === "hearing" ? `${line}. Writing down what was said` : r.state === "writing" ? `${line}. Finding what was decided` : r.project === null ? line : `${line}, in ${r.project.name}`;
}
export function whenLine(r: RecordingRow): string {
  const at = new Date(r.at), day = recentDay(at);
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} at ${clock(at)}, ${lengthWords(r.seconds)}`;
}
/** What is happening with it, or null when nothing is. */
export function nowLine(r: RecordingView): string | null {
  if (r.state === "hearing" && r.problem === null) return r.seconds > 0 && r.heard > 0 ? `Writing down what was said: ${lengthWords(r.heard)} of ${lengthWords(r.seconds)}.` : "Writing down what was said.";
  if (r.state === "writing") return "Finding what was decided and promised. You can leave this page.";
  return null;
}
/** Those of one kind, each with its place in all of them. */
export const partOf = (outcomes: readonly Outcome[], part: OutcomePart): (Outcome & { n: number })[] => outcomes.map((o, n) => ({ ...o, n })).filter((o) => o.part === part);
/** What is marked to be kept when nobody has chosen yet: what was decided and promised. */
/** Once something was kept, what an AI found afterwards may be the same in other words, so nothing is marked for the owner. */
export const firstPicks = (outcomes: readonly Outcome[]): number[] => (outcomes.some((o) => o.item !== null) ? [] : outcomes.flatMap((o, n) => (o.item === null && (o.part === "decided" || o.part === "promised") ? [n] : [])));
export const keepLabel = (n: number, project: string | null): string => `Keep ${n === 1 ? "it" : `these ${n}`}${project === null ? "" : ` in ${project}`}`;
export const keptWords = (n: number, project: string | null): string => `${n === 1 ? "Kept" : `${n} kept`}${project === null ? " in your notes" : ` in ${project}`}`;

/** Before the first one: what the choice of an AI means for what is said in the meeting. */
export function writerLine(writer: RecordingView["writer"], off: string | null, confidential: boolean): string {
  if (confidential) return "No AI is told what was said. You get the words alone.";
  if (writer === null) return `You get the words alone. ${off ?? ""}`.trim();
  return writer.outside ? `${writer.name} is given the words, never the sound, to find what was decided and promised.` : "The local AI finds what was decided and promised. Nothing leaves your computer.";
}
export const SOUND_LINE = "The sound stays with your own AGNTI, and is deleted after 7 days.";
/** One that nobody has named yet is called by its day in a list, and on its own page the day stands under it already. */
export const pageTitle = (title: string): string => (/^Recording, the \d/.test(title) ? "Recording" : title);
export const ASK_THEM = "Tell the people in the room, or on the call, that you record.";
export const PHONE_LINE = "Keep AGNTI on the screen while it records: a phone stops the microphone in another app. For a long meeting, use the phone's own recorder and bring it in here.";
export function soundWords(sound: RecordingView["sound"]): string | null {
  if (sound === null) return null;
  return sound.until === null ? "The sound is still here." : `The sound is still here. It is deleted by itself ${recentDay(new Date(sound.until)).replace(/^(?=the |\d)/, "on ")}.`;
}

/** The whole of it as text, to be put anywhere. */
export function asText(r: RecordingView): string {
  const came = OUTCOME_PARTS.flatMap((part) => { const some = partOf(r.outcomes, part); return some.length === 0 ? [] : [`${PART_TITLES[part]}\n${some.map((o) => `- ${o.text}`).join("\n")}`]; });
  return [`${r.title}\n${whenLine(r)}`, ...came, ...(r.paragraphs.length === 0 ? [] : [`What was said\n${r.paragraphs.map((p) => `${clockOf(p.at)}  ${p.text}`).join("\n\n")}`])].join("\n\n");
}
/** The paragraphs that hold these words, and all of them for none. */
export function foundIn(paragraphs: readonly Paragraph[], words: string): (Paragraph & { n: number })[] {
  const w = words.trim().toLowerCase(), all = paragraphs.map((p, n) => ({ ...p, n }));
  return w === "" ? all : all.filter((p) => p.text.toLowerCase().includes(w));
}
/** The words around what is looked for, in parts, the found ones marked. */
export function markedParts(line: string, words: string): { text: string; found: boolean }[] {
  const w = words.trim().toLowerCase();
  if (w === "") return [{ text: line, found: false }];
  const out: { text: string; found: boolean }[] = [], low = line.toLowerCase();
  let at = 0;
  // A letter that grows when it is made small would put the marks in the wrong place.
  if (low.length !== line.length) return [{ text: line, found: false }];
  for (let i = low.indexOf(w); i !== -1; i = low.indexOf(w, at)) { if (i > at) out.push({ text: line.slice(at, i), found: false }); out.push({ text: line.slice(i, i + w.length), found: true }); at = i + w.length; }
  if (at < line.length) out.push({ text: line.slice(at), found: false });
  return out;
}
export const languageOf = (speech: SpeechView, id: string): SpeechView["languages"][number] | undefined => speech.languages.find((l) => l.id === id);
/** The language of this device, when AGNTI can listen to it. */
export function firstLanguage(speech: SpeechView, kept: string | null, device: string): string {
  const known = (id: string | null): id is string => id !== null && languageOf(speech, id) !== undefined;
  const own = device.slice(0, 2).toLowerCase();
  return known(kept) ? kept : known(own) ? own : "en";
}
export const askWords = (r: Pick<RecordingRow, "title">): string => `What do I need to do after "${[...r.title.replace(/["“”]/g, "'")].slice(0, 100).join("")}"?`;
