// The owner's mail: what the server says of it, and the words on the screen. Pure functions.
import { seenWords } from "./calendar-model.ts";
import type { CalendarRow } from "./calendar-model.ts";
import { clock, longDay, recentDay } from "./dates.ts";
import { readProject } from "./read-project.ts";

export interface MailboxRow { id: string; address: string; host: string; shared: boolean; reading: boolean; readAt: string | null; problem: string | null; wantsPassword: boolean; /** Words of mails are still to come. */ more: boolean; noSent: boolean; /** How many calendars of the same account are here. Null when AGNTI can read none of them this way. */ calendars: number | null }
export interface MailboxesView { mailboxes: MailboxRow[]; damaged: boolean; most: number; where: { name: string; line: string }[]; notPossible: string; /** The AIs of companies that may read notes. */ allowed: string[]; /** Those of them that are not told of mail, whatever is chosen. */ notTold: string[]; made: string | null; /** What came of looking for its calendars. */ brought: Brought | null }
export interface Brought { names: string[]; /** There was no room for these. */ left: string[]; problem: string | null }
/** Who keeps the mail of an address, or why no program is let in. Neither when it is not known. */
export interface FoundMail { found: Keeper | null; refused: string | null }
/** The company that keeps the mail, and how an app password is made there. */
export interface Keeper { name: string; line: string; page: string | null; steps: string; first: { line: string; page: string } | null; looks: string | null; /** Its calendars come with the same password. */ calendar: boolean }

export interface Waiter { key: string; name: string; address: string; about: string; since: number; times: number; known: boolean }
export interface WaitingView { waiting: Waiter[]; all: number; mailboxes: { id: string; address: string; readAt: string | null; problem: string | null }[]; /** There was no room for the mail of everybody. */ cut: boolean }
export interface OneMail { /** The mail server says that it is not from this address. */ forged: boolean; key: string; name: string; address: string; about: string; at: number; text: string | null; quoted: boolean; cut: boolean; files: boolean; away: boolean; /** The project it names, when it names one. */ project: { id: number; name: string } | null }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const count = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);
const moment = (v: unknown): number | null => { const ms = typeof v === "string" ? Date.parse(v) : Number.NaN; return Number.isFinite(ms) ? ms : null; };

export function parseMailboxes(v: unknown): MailboxesView | null {
  if (!isObj(v) || !Array.isArray(v.mailboxes)) return null;
  const mailboxes = v.mailboxes.flatMap((b: unknown) => (isObj(b) && text(b.id) && text(b.address) ? [{
    id: String(b.id), address: String(b.address), host: text(b.host) ?? "", shared: b.shared === true, reading: b.reading === true, readAt: text(b.readAt), problem: text(b.problem), wantsPassword: b.wantsPassword === true, more: b.more === true, noSent: b.noSent === true, calendars: typeof b.calendars === "number" ? count(b.calendars) : null,
  }] : []));
  const where = (Array.isArray(v.where) ? v.where : []).flatMap((w: unknown) => (isObj(w) && text(w.name) && text(w.line) ? [{ name: String(w.name), line: String(w.line) }] : []));
  return { mailboxes, where, notPossible: text(v.notPossible) ?? "", damaged: v.damaged === true, most: count(v.most) || 5, allowed: Array.isArray(v.allowed) ? v.allowed.filter((n): n is string => text(n) !== null) : [], notTold: Array.isArray(v.notTold) ? v.notTold.filter((n): n is string => text(n) !== null) : [], made: text(v.made), brought: readBrought(v.brought) };
}
const names = (v: unknown): string[] => (Array.isArray(v) ? v.filter((n): n is string => text(n) !== null) : []);
const readBrought = (v: unknown): Brought | null => (isObj(v) ? { names: names(v.names), left: names(v.left), problem: text(v.problem) } : null);
/** Only a page that is https is opened from here. */
const page = (v: unknown): string | null => { const p = text(v); return p !== null && p.startsWith("https://") ? p : null; };
export function parseFound(v: unknown): FoundMail | null {
  if (!isObj(v) || !("found" in v) || !("refused" in v)) return null;
  const f = v.found;
  if (!isObj(f) || !text(f.name)) return { found: null, refused: text(v.refused) };
  const first = isObj(f.first) ? { line: text(f.first.line), page: page(f.first.page) } : null;
  return { found: {
    name: String(f.name), line: text(f.line) ?? "", page: page(f.page), steps: text(f.steps) ?? "", looks: text(f.looks), calendar: f.calendar === true,
    first: first !== null && first.line !== null && first.page !== null ? { line: first.line, page: first.page } : null,
  }, refused: text(v.refused) };
}
export function parseWaiting(v: unknown): WaitingView | null {
  if (!isObj(v) || !Array.isArray(v.waiting) || !Array.isArray(v.mailboxes)) return null;
  const waiting = v.waiting.flatMap((w: unknown): Waiter[] => {
    if (!isObj(w) || !text(w.key) || !text(w.address)) return [];
    const since = moment(w.since);
    return since === null ? [] : [{ key: String(w.key), name: text(w.name) ?? String(w.address), address: String(w.address), about: text(w.about) ?? "", since, times: count(w.times) || 1, known: w.known === true }];
  });
  return { waiting, all: Math.max(count(v.all), waiting.length), cut: v.cut === true, mailboxes: v.mailboxes.flatMap((b: unknown) => (isObj(b) && text(b.id) && text(b.address) ? [{ id: String(b.id), address: String(b.address), readAt: text(b.readAt), problem: text(b.problem) }] : [])) };
}
export function parseMail(v: unknown): OneMail | null {
  const m = isObj(v) ? v.mail : null;
  if (!isObj(m) || !text(m.key) || !text(m.address)) return null;
  return { key: String(m.key), name: text(m.name) ?? String(m.address), address: String(m.address), about: text(m.about) ?? "", at: moment(m.at) ?? 0, text: typeof m.text === "string" ? m.text : null, quoted: m.quoted === true, cut: m.cut === true, files: m.files === true, forged: m.forged === true, away: m.away === true, project: readProject(m.project) };
}

export const MAIL_ADD = "Connect an account";
export const MAIL_OFFER_FIRST = "Connect an account, and Today shows your day and who is waiting for an answer from you.";
export const MAIL_OFFER_REST = "AGNTI can only read. It never sends, answers, moves or deletes a mail, and never marks one as read.";
export const MAIL_OFFER = `${MAIL_OFFER_FIRST} ${MAIL_OFFER_REST}`;
export const MAIL_DAMAGED = "The list of your mailboxes can't be read, so nothing here can be changed. The guide says how to mend it.";
export const PASSWORD_HINT = "A password made for AGNTI alone. Never your ordinary one.";
export const SERVER_HINT = "Your provider's help calls it the IMAP server.";
export const NO_SENT = "AGNTI found no folder with the mail you sent, so people you have answered may still be shown.";
export const WAITING_TITLE = "Waiting for you";
export const MAIL_PATH = "/mail";
export const NOBODY = "Nobody is waiting for an answer from you.";
export const NOT_NEEDED = "Not needed";
export const PUT_AWAY = "Put away until they write again";
export const NO_SUBJECT = "No subject";
/** How many Today shows. */
export const FEW = 5;

export const CUT = "So many strangers wrote to you that some of them are missing here. Nobody you have written to is left out for them.";
export const FORGED = "Take care: your mail provider says that this mail does not come from the address it names.";
/** The AIs that are not told of mail, and why, or null. */
export const notToldWords = (names: readonly string[]): string | null => (names.length === 0 ? null : `${and(names)} ${names.length === 1 ? "is" : "are"} never told of your mail: AGNTI can't be sure that ${names.length === 1 ? "its" : "their"} own tools are off.`);

const and = (names: readonly string[]): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
/** Who sees a mailbox as it is now, and which AI does not, whatever is chosen. */
export const mailSeenWords = (shared: boolean, allowed: readonly string[], notTold: readonly string[]): string =>
  [shared && allowed.length === 0 && notTold.length > 0 ? null : seenWords(shared, allowed), notToldWords(notTold)].filter((w) => w !== null).join(" ");
export const mailShareBody = (allowed: readonly string[], calendars = 0): string =>
  `${calendars === 0 ? "" : "Its calendars go with it: what is on from yesterday to a week ahead is told too. "}Every AI you allowed to read your notes is then told, with each question, who is waiting for you and about what. When a question names a person or a subject, it is also sent the words of up to five mails, and with Draft an answer those of that one mail${allowed.length === 0 ? "" : `. For now that is ${and(allowed)}`}. Mails marked private are never sent. You can turn this off, but not take back what was sent.`;

/** What a mail is about, without the "Re:" that says nothing to the reader. */
export function aboutWords(about: string): string {
  let left = about.trim();
  for (let i = 0; i < 20; i++) { const next = left.replace(/^(?:re|aw|sv|antw)(?:\[\d{1,3}\])?\s?:/i, "").trimStart(); if (next === left) break; left = next; }
  return left === "" ? NO_SUBJECT : left;
}

/** "since yesterday", "since the 5th" */
export const sinceWords = (w: Pick<Waiter, "since">, now: Date): string => `since ${recentDay(new Date(w.since), now)}`;
export const moreWords = (view: Pick<WaitingView, "all">, shown: number): string | null => (view.all > shown ? `And ${view.all - shown} more` : null);

/** "Yesterday at 09:15", "Monday 5th January at 09:15" */
export function cameWords(at: number, now: Date): string {
  const d = new Date(at), day = recentDay(d, now);
  return at === 0 ? "" : `${day === "today" || day === "yesterday" ? day : longDay(d)} at ${clock(d)}`;
}

/** Whoever has waited longest comes first. */
export const oldestFirst = (waiting: readonly Waiter[]): Waiter[] => [...waiting].sort((a, b) => a.since - b.since);

export type MailPart = { text: string } | { link: string };
const LINK = /https?:\/\/[^\s<>"]{1,2000}/gi;
const MOST_LINKS = 300;
/** The words of a mail, with its links apart. A link is shown as the very address it leads to, and one that hides another name in it is no link. */
export function mailParts(words: string): MailPart[] {
  const out: MailPart[] = [];
  const say = (t: string): void => { const last = out.at(-1); if (t === "") return; if (last !== undefined && "text" in last) last.text += t; else out.push({ text: t }); };
  let at = 0, links = 0;
  for (const m of words.matchAll(LINK)) {
    let found = m[0];
    // A stop or a bracket after an address belongs to the sentence.
    while (/[.,;:!?'*_\]}]$/.test(found) || (found.endsWith(")") && !found.includes("("))) found = found.slice(0, -1);
    say(words.slice(at, m.index));
    at = m.index + found.length;
    let url: URL | null = null;
    try { url = new URL(found); } catch { /* it stays words */ }
    if (url === null || url.username !== "" || url.password !== "" || ++links > MOST_LINKS) say(found); else out.push({ link: url.href });
  }
  say(words.slice(at));
  return out;
}

const OLD_MS = 60 * 60_000;
/** Under those who are waiting: mailboxes that could not be read for a while, or null. */
export function oldMailWords(view: Pick<WaitingView, "mailboxes">, now: Date): string | null {
  const old = view.mailboxes.filter((b) => b.problem !== null && (b.readAt === null || now.getTime() - Date.parse(b.readAt) > OLD_MS));
  if (old.length === 0) return null;
  const last = old.map((b) => b.readAt).filter((at) => at !== null).sort()[0];
  const names = old.length === view.mailboxes.length && old.length > 1 ? "Your mail" : and(old.map((b) => b.address));
  return `${names} can't be read now.${last === undefined ? "" : ` What you see is from ${cameWords(Date.parse(last), now)}.`}`;
}

export const SHARE_SHORT = "If you let them, they are told with each question who waits for you, and what is on from yesterday to a week ahead. When a question is about a mail, they are sent its words. You can change this later, but not take back what was sent.";
// Connecting an account: its mail and its calendars, with one password made for AGNTI.
export const ACCOUNT_LINE = "AGNTI reads the mail and the calendars of this account. It can't send, answer, change or delete anything.";
/** Whether what was pasted is a whole app password of this company, so that nobody has to press anything after it. */
export function isWhole(looks: string | null, pasted: string): boolean {
  const t = pasted.trim();
  if (looks === "four fours") return /^[a-z]{4}(?:-[a-z]{4}){3}$/i.test(t);
  return looks === "sixteen letters" && (/^[a-z]{16}$/i.test(t) || /^[a-z]{4}(?:[ \u00a0][a-z]{4}){3}$/i.test(t));
}
/** What came of its calendars, in a line. Null when this company's are not read this way. */
export function broughtWords(b: Brought | null): string | null {
  if (b === null) return null;
  if (b.problem !== null) return `Its calendars did not come with it. ${b.problem}`;
  const got = b.names.length === 0 ? (b.left.length === 0 ? "No new calendar was found in it." : "") : `${b.names.length === 1 ? "One calendar" : `${b.names.length} calendars`} too: ${and(b.names)}.`;
  return [got, b.left.length === 0 ? "" : `There was no room for ${and(b.left)}.`].filter((w) => w !== "").join(" ");
}
/** Each account with the calendars that came with it, and the calendars that came by an address of their own. */
export function accountsOf(boxes: readonly MailboxRow[], calendars: readonly CalendarRow[]): { accounts: { box: MailboxRow; its: CalendarRow[] }[]; apart: CalendarRow[] } {
  const ids = new Set(boxes.map((b) => b.id));
  return { accounts: boxes.map((box) => ({ box, its: calendars.filter((c) => c.box === box.id) })), apart: calendars.filter((c) => c.box === null || !ids.has(c.box)) };
}
