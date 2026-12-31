// The one mail, event or recording a question is asked from: the words that are put in Chat's box, who may be told of it, and what is said of
// that before anything is sent. AGNTI reads what stands in it; the app names it and no more. No React here.
import type { ChatStatus } from "./chat-status.ts";
import { isLocal } from "./chat-second-model.ts";
import { theDay } from "./dates.ts";
import type { DayEvent } from "./calendar-model.ts";
import { aboutWords, NO_SUBJECT } from "./mail-model.ts";

export interface Picked { kind: "mail" | "event" | "recording"; id: string }
/** In the box: with the words AGNTI put there, so that they can make room for others while nobody changed them. */
export interface PickedInBox extends Picked { words: string }
/** With a question that was sent: also who was said to be told of it. */
export interface PickedSaid extends Picked { to?: { id: string; name: string } }
type WhyNot = "key" | "notes" | "loose" | "closed" | "private";
export interface PickedAi { id: string; name: string; may: boolean; why: WhyNot | null; words: string }
/** `gone` says that it is not there any more. */
export interface PickedAis { gone: string | null; ais: PickedAi[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const WHY = new Set<unknown>(["key", "notes", "loose", "closed", "private"]);

export const readPicked = (v: unknown): Picked | null => (isObj(v) && (v.kind === "mail" || v.kind === "event" || v.kind === "recording") && /^[A-Za-z0-9_-]{1,64}$/.test(text(v.id)) ? { kind: v.kind, id: text(v.id) } : null);
export function readPickedInBox(v: unknown): PickedInBox | null {
  const p = readPicked(v);
  return p === null ? null : { ...p, words: text((v as Record<string, unknown>).words) };
}
export const samePicked = (a: Picked | null | undefined, b: Picked | null | undefined): boolean => a?.kind === b?.kind && a?.id === b?.id;

export function parsePickedAis(v: unknown): PickedAis | null {
  if (!isObj(v) || !Array.isArray(v.ais)) return null;
  return {
    gone: text(v.gone) || null,
    // Only a plain yes is one.
    ais: v.ais.flatMap((a: unknown) => (isObj(a) && text(a.id) !== "" ? [{ id: text(a.id), name: text(a.name) || "That AI", may: a.may === true, why: WHY.has(a.why) ? a.why as WhyNot : null, words: text(a.words) }] : [])),
  };
}

// ---------------------------------------------------------------- the words in the box

const MOST = { name: 60, about: 100 };
/** A stranger's words in the owner's question: on one line, cut short, and with no sign in them that ends the quote. */
export function inQuotes(words: string, most: number): string {
  const line = [...words.replace(/[\s\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, " ").replace(/["\u201c\u201d\u201e]/g, "'").replace(/</g, "\u2039").replace(/>/g, "\u203a").trim()];
  return line.length > most ? `${line.slice(0, most).join("").trimEnd()}…` : line.join("");
}
/** A name as names are stands bare. Anything else a sender may have put in its place stands in quotes, so that it can't pass for the owner's words. */
const A_NAME = /^[\p{Lu}\p{Lt}\p{Lo}][\p{L}\p{M}'’-]*(?: (?:[\p{Lu}\p{Lt}\p{Lo}][\p{L}\p{M}'’-]*|\p{Lu}\.|d[aeiou]|d[eo]s|de[lnr]|la|le|van|von|zu|al|bin|ibn|y|e)){0,3}$/u, AN_ADDRESS = /^[^\s"]+@[^\s"]+$/;
const asName = (words: string): string => (A_NAME.test(words) && words.length <= 40 || AN_ADDRESS.test(words) ? words : `"${words}"`);
interface MailNamed { name: string; address: string; about: string }
const toWhom = (m: MailNamed): string => {
  const about = aboutWords(m.about), who = asName(inQuotes(m.name, MOST.name) || inQuotes(m.address, MOST.name));
  return about === NO_SUBJECT ? who : `${who} about "${inQuotes(about, MOST.about)}"`;
};
export const draftWords = (m: MailNamed): string => `Draft an answer to ${toWhom(m)}`;
export const remindWords = (m: MailNamed): string => `Answer ${toWhom(m)}`;

/** "today at 11:00", "on the 5th of January at 09:30", by the days and the clock the event was read with. */
export function eventTime(date: string, today: string, e: Pick<DayEvent, "from">): string {
  const day = new Date(`${date}T12:00:00`), away = Math.round((day.getTime() - new Date(`${today}T12:00:00`).getTime()) / 86_400_000);
  return `${away === 0 ? "today" : away === 1 ? "tomorrow" : `on ${theDay(day)}`}${e.from === null ? "" : ` at ${e.from}`}`;
}
/** The code to get in that some titles carry. The owner sees the question and would send it along. */
const TITLE_CODE = /[\s,;:|(\u2013\u2014-]*(?<!\p{L})(?:(?:(?:pass|access|dial-in|zugangs|toegangs|adgangs)[ -]?codes?|pass ?words?|pwd|pin|otp|kennwort|passwort)\s*(?:is|:|=|#)?\s*(?:\d{3} \d{3,4}|(?=[\w-]*\d)[\w-]{4,})|code\s*(?:(?:is|:|=|#)\s*(?=[\w-]*\d)[\w-]{4,}|\d{5,})|(?:meeting|conference|webinar)[ -]?(?:id|number)\s*[:=#]?\s*\d(?:[ -]?\d){5,})\)?/giu;
const titleWords = (title: string): string => inQuotes(title.replace(TITLE_CODE, "").trim() || "an event with a code in its title", MOST.about);
export const prepareWords = (e: Pick<DayEvent, "title" | "from">, date: string, today: string): string => `Prepare me for "${titleWords(e.title)}", ${eventTime(date, today, e)}`;

// ---------------------------------------------------------------- the buttons, and what is said over the box

export const DRAFT = "Draft an answer";
export const REMIND = "Remind me";
export const PREPARE = "Prepare me";
export const WHO_MAY = "Choose who may see it";
export const CHECKING = "Checking who may be told of it";
export const PICKED_NOT_WEB = "Web is off for this question.";

/** Over an empty conversation, while such a question stands in the box. */
export const PICKED_TITLES: Record<Picked["kind"], string> = { mail: DRAFT, event: PREPARE, recording: "Ask about it" };
export const PICKED_ADD: Record<Picked["kind"], string> = {
  mail: "Add what you want to say, such as yes, but after ten. You get a draft to copy: AGNTI never sends anything.",
  event: "Add what you want to know, or press the arrow as it is.",
  recording: "Ask anything about what was said, or press the arrow as it is.",
};

/** Who is told of it with the next question: the AI that answers in Chat, or one the owner named for this question. */
export type PickedLook =
  | { kind: "checking" }
  | { kind: "lost"; words: string }
  | { kind: "gone"; words: string }
  | { kind: "ready"; by: { id: string; name: string } }
  | { kind: "no"; words: string; others: { id: string; name: string }[]; /** The page where the owner can allow it, when that would help. */ door: "mail" | "calendars" | "ais" | null };

export function pickedLook(picked: Picked, ais: PickedAis | null, lost: string | null, status: ChatStatus | null, named: string | null): PickedLook {
  if (ais === null) return lost === null ? { kind: "checking" } : { kind: "lost", words: lost };
  if (ais.gone !== null) return { kind: "gone", words: ais.gone };
  if (status === null) return { kind: "checking" };
  const chosen = status.on === true ? ais.ais.find((a) => a.id === (status.id ?? "local")) : undefined;
  const may = ais.ais.filter((a) => a.may), by = may.find((a) => a.id === named) ?? (chosen?.may ? chosen : undefined);
  if (by !== undefined) return { kind: "ready", by: { id: by.id, name: by.name } };
  const why = chosen?.why ?? null;
  return { kind: "no", words: chosen?.words || "The AI that answers in Chat can't be told of it.", others: why === "key" ? [] : may.map(({ id, name }) => ({ id, name })), door: why === "closed" ? (picked.kind === "mail" ? "mail" : "calendars") : why === "notes" ? "ais" : null };
}

/** Said over the box before anything is sent. */
export function pickedLine(picked: Picked, look: PickedLook): string {
  if (look.kind === "checking") return `${CHECKING}.`;
  if (look.kind !== "ready") return look.words;
  return `${isLocal(look.by.id) ? "The local AI" : look.by.name} is given the words of this ${picked.kind}.`;
}
/** Why the question cannot be sent yet, or null. */
export function pickedWhy(picked: Picked, look: PickedLook): string | null {
  switch (look.kind) {
    case "ready": return null;
    case "checking": return CHECKING;
    case "gone": return `Take the ${picked.kind} away to ask without it`;
    case "lost": return look.words;
    case "no": return look.others.length > 0 ? "Choose who is told of it, or take it away" : "Take it away, or choose who may see it";
  }
}
export const takeAwayLabel = (picked: Picked): string => `Ask without the ${picked.kind}`;
/** Over a question that was sent. */
export const withPicked = (picked: Picked): string => `With the words of the ${picked.kind}`;

/** Chat's status as it is for the AI that was named for this question alone. */
export function statusOf(status: ChatStatus | null, id: string | undefined): ChatStatus | null {
  if (status === null || status.on !== true || id === undefined || id === status.id) return status;
  const ai = status.ais?.find((a) => a.id === id);
  if (ai === undefined) return status;
  const { ai: _, ...rest } = status;
  return { ...rest, id, limit: ai.limit || undefined, words: ai.words || undefined, pictures: ai.pictures, ...(isLocal(id) ? {} : { ai: { name: ai.name, outside: true, notes: ai.notes } }) };
}
