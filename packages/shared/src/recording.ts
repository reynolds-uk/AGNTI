// A recording of a meeting or of the owner's own words: what is known of it, on the server and on the screen alike.

/** Sound comes in; the words are being made; an AI writes what came of it; done. */
export type RecordingState = "recording" | "hearing" | "writing" | "ready";
/** Something that came of it. `on` names the paragraphs it rests on, counted from 0. */
export interface Outcome { part: OutcomePart; text: string; on: number[]; /** The item it was kept as. */ item: number | null }
export type OutcomePart = "about" | "decided" | "promised" | "open";
export const OUTCOME_PARTS: readonly OutcomePart[] = ["about", "decided", "promised", "open"];
/** What was said, and how many seconds in. */
export interface Paragraph { at: number; text: string }

export interface RecordingRow {
  id: string; title: string; project: { id: number; name: string } | null; confidential: boolean; at: string; seconds: number; state: RecordingState;
  /** What went wrong, in words, or null. */
  problem: string | null;
}
export interface RecordingView extends RecordingRow {
  language: string; paragraphs: Paragraph[]; outcomes: Outcome[];
  /** How many seconds of it are words already. */
  heard: number;
  /** Who wrote what came of it, and when. */
  by: string | null; wroteAt: string | null;
  /** Whether the sound is still there, and the day it is deleted by itself. */
  sound: { until: string | null } | null;
  /** Who would write it now, or why nobody can. */
  writer: { name: string; outside: boolean } | null; off: string | null;
}

/** The sound as it is sent and kept: one channel, 16,000 numbers a second, two bytes each. */
export const RATE = 16_000;
export const BYTES_A_SECOND = RATE * 2;
/** The most that is sent at once. */
export const PIECE = 1_048_576;
export const LONGEST_HOURS = 6;
export const MOST_BYTES = LONGEST_HOURS * 3_600 * BYTES_A_SECOND;

/** "1:02:09", or "4:05" */
export function clockOf(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0)), h = Math.floor(s / 3_600), m = Math.floor((s % 3_600) / 60), two = (n: number): string => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
/** "42 minutes", "1 hour 5 minutes", "20 seconds" */
export function lengthWords(seconds: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  if (s < 60) return s === 1 ? "1 second" : `${s} seconds`;
  const m = Math.round(s / 60), h = Math.floor(m / 60), rest = m % 60, some = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;
  return h === 0 ? some(m, "minute") : rest === 0 ? some(h, "hour") : `${some(h, "hour")} ${some(rest, "minute")}`;
}

/** The longest paragraph before it is broken at the end of a sentence. */
const LONG = 480;
/** A pause this long begins a new paragraph once there is something in the last one. */
const PAUSE = 2.5;
/** Words with their times, as paragraphs. Each word may bring its own line break. */
export function paragraphsOf(words: readonly { text: string; start: number; end: number }[]): Paragraph[] {
  const out: Paragraph[] = [];
  let text = "", at = 0, last = 0, fresh = true;
  const close = (): void => { const t = text.trim(); if (t !== "") out.push({ at: Math.max(0, Math.round(at * 10) / 10), text: t }); text = ""; };
  for (const w of words) {
    const word = w.text.trim();
    if (text !== "" && (fresh || /^\s*\n/.test(w.text) || (w.start - last > PAUSE && text.length > 40) || (text.length > LONG && /[.!?…]["”’)]?$/.test(text)))) close();
    fresh = false;
    if (word === "") { fresh = /\n/.test(w.text); continue; }
    if (text === "") at = w.start;
    text += `${text === "" ? "" : " "}${word}`;
    last = w.end;
    if (/\n\s*$/.test(w.text)) fresh = true;
  }
  close();
  return out;
}
