// A second opinion: the question of an answer that is there already, put to another AI because the owner pressed for it. It is
// told what it would have been told had it been asked first, so nothing of the first answer, nor of what was said after it.
import { wasSaid } from "./conversations.ts";
import type { Turn } from "./conversations.ts";

/** What an AI can be told of the owner beside the question. */
export type Told = "notes" | "calendar" | "mail";

/** The turn that holds the question first: this one, or the one it is a second opinion on. */
export const questionOf = (t: Pick<Turn, "id" | "also">): number => t.also ?? t.id;

/** What was said before a question. An answer to the same question is no part of it. */
export const saidBefore = (turns: Turn[], first: number): Turn[] => turns.filter((t) => questionOf(t) < first);

/** The answers to the question that was asked last. */
export function lastAnswers(turns: Turn[]): Turn[] {
  const last = turns.at(-1);
  return last === undefined ? [] : turns.filter((t) => questionOf(t) === questionOf(last));
}

/** The first answer to the question of this turn, or why no other AI can be asked for its own. One that failed counts: that is when another AI is wanted most. */
export function firstAnswer(turns: Turn[], id: number): Turn | string {
  const turn = turns.find((t) => t.id === id);
  const first = turn === undefined ? undefined : turns.find((t) => t.id === questionOf(turn));
  if (first === undefined) return "That answer was changed or deleted on another device. Nothing was sent.";
  return first.state !== "writing" ? first : "That question has no answer yet. Nothing was sent.";
}

/** Whether this AI has answered that question, or is doing so. */
export const answeredBy = (turns: Turn[], first: number, ai: string, without: number | null): boolean =>
  turns.some((t) => questionOf(t) === first && t.by.id === ai && t.id !== without && (t.state === "writing" || wasSaid(t)));

const MAILBOX = "mbx-";
/** What stands before a recording's id among the names of what an AI was told of. */
export const RECORDED = "rec-";
/** A recording goes by the same yes as the notes, so it is not said on its own. */
const kinds = (ids: string[]): Told[] => [
  ...(ids.some((id) => !id.startsWith(MAILBOX) && !id.startsWith(RECORDED)) ? ["calendar" as const] : []), ...(ids.some((id) => id.startsWith(MAILBOX)) ? ["mail" as const] : []),
];

/** What it was told of the owner's days and mail, itself or by way of an earlier turn. */
export const daysAndMail = (turn: Pick<Turn, "calendars">): Told[] => kinds(turn.calendars);

/** What the first AI was told of and the second was not, because of the owner's own switches. Then the two are not alike. */
export function lessThan(first: Pick<Turn, "by" | "calendars">, second: Pick<Turn, "by" | "calendars">): Told[] {
  if (first.by.notes && !second.by.notes) return ["notes"];
  return kinds(first.calendars.filter((id) => !second.calendars.includes(id)));
}
