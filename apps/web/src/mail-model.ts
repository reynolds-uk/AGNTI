// The owner's mail: what the server says of it, and the words on the screen. Pure functions.
import { seenWords } from "./calendar-model.ts";
import { clock, longDay, recentDay } from "./dates.ts";

export interface MailboxRow { id: string; address: string; host: string; shared: boolean; reading: boolean; readAt: string | null; problem: string | null; wantsPassword: boolean; /** Words of mails are still to come. */ more: boolean; noSent: boolean }
export interface MailboxesView { mailboxes: MailboxRow[]; damaged: boolean; most: number; where: { name: string; line: string }[]; notPossible: string; /** The AIs of companies that may read notes. */ allowed: string[]; /** Those of them that are not told of mail, whatever is chosen. */ notTold: string[]; made: string | null }
/** Who keeps the mail of an address, or why no program is let in. Neither when it is not known. */
export interface FoundMail { found: { name: string; line: string } | null; refused: string | null }

export interface Waiter { key: string; name: string; address: string; about: string; since: number; times: number; known: boolean }
export interface WaitingView { waiting: Waiter[]; all: number; mailboxes: { id: string; address: string; readAt: string | null; problem: string | null }[]; /** There was no room for the mail of everybody. */ cut: boolean }
export interface OneMail { /** The mail server says that it is not from this address. */ forged: boolean; key: string; name: string; address: string; about: string; at: number; text: string | null; quoted: boolean; cut: boolean; files: boolean; away: boolean }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const count = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);
const moment = (v: unknown): number | null => { const ms = typeof v === "string" ? Date.parse(v) : Number.NaN; return Number.isFinite(ms) ? ms : null; };

export function parseMailboxes(v: unknown): MailboxesView | null {
  if (!isObj(v) || !Array.isArray(v.mailboxes)) return null;
  const mailboxes = v.mailboxes.flatMap((b: unknown) => (isObj(b) && text(b.id) && text(b.address) ? [{
    id: String(b.id), address: String(b.address), host: text(b.host) ?? "", shared: b.shared === true, reading: b.reading === true, readAt: text(b.readAt), problem: text(b.problem), wantsPassword: b.wantsPassword === true, more: b.more === true, noSent: b.noSent === true,
  }] : []));
  const where = (Array.isArray(v.where) ? v.where : []).flatMap((w: unknown) => (isObj(w) && text(w.name) && text(w.line) ? [{ name: String(w.name), line: String(w.line) }] : []));
  return { mailboxes, where, notPossible: text(v.notPossible) ?? "", damaged: v.damaged === true, most: count(v.most) || 5, allowed: Array.isArray(v.allowed) ? v.allowed.filter((n): n is string => text(n) !== null) : [], notTold: Array.isArray(v.notTold) ? v.notTold.filter((n): n is string => text(n) !== null) : [], made: text(v.made) };
}
export function parseFound(v: unknown): FoundMail | null {
  if (!isObj(v) || !("found" in v) || !("refused" in v)) return null;
  const f = v.found;
  return { found: isObj(f) && text(f.name) ? { name: String(f.name), line: text(f.line) ?? "" } : null, refused: text(v.refused) };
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
  return { key: String(m.key), name: text(m.name) ?? String(m.address), address: String(m.address), about: text(m.about) ?? "", at: moment(m.at) ?? 0, text: typeof m.text === "string" ? m.text : null, quoted: m.quoted === true, cut: m.cut === true, files: m.files === true, forged: m.forged === true, away: m.away === true };
}

export const MAIL_TITLE = "Your mail";
export const MAIL_DOOR_LINE = "For reading only. Who waits for you is on Today.";
export const MAIL_ADD = "Connect a mailbox";
export const MAIL_OFFER = "Connect a mailbox, and Today shows who is waiting for an answer from you. AGNTI can only read. It never sends, answers, moves or deletes a mail, and never marks one as read.";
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
export const mailShareBody = (allowed: readonly string[]): string =>
  `Every AI you allowed to read your notes is then told, with each question, who is waiting for you and about what. When a question names a person or a subject, it is also sent the words of up to five mails${allowed.length === 0 ? "" : `. For now that is ${and(allowed)}`}. Mails marked private are never sent. You can turn this off, but not take back what was sent.`;

/** What a mail is about, without the "Re:" that says nothing to the reader. */
export function aboutWords(about: string): string {
  let left = about.trim();
  for (let i = 0; i < 20; i++) { const next = left.replace(/^(?:re|aw|sv|antw)(?:\[\d{1,3}\])?\s?:/i, "").trimStart(); if (next === left) break; left = next; }
  return left === "" ? NO_SUBJECT : left;
}

/** "since yesterday", "since the 5th, 3 mails" */
export const sinceWords = (w: Pick<Waiter, "since">, now: Date): string => `since ${recentDay(new Date(w.since), now)}`;
export const timesWords = (times: number): string => (times > 1 ? `${times} mails` : "");
export const moreWords = (view: Pick<WaitingView, "all">, shown: number): string | null => (view.all > shown ? `And ${view.all - shown} more` : null);

/** "Yesterday at 09:15", "Monday 5th January at 09:15" */
export function cameWords(at: number, now: Date): string {
  const d = new Date(at), day = recentDay(d, now);
  return at === 0 ? "" : `${day === "today" || day === "yesterday" ? day : longDay(d)} at ${clock(d)}`;
}

const keyOfDay = (ms: number): string => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
export interface WaitingDay { key: string; name: string; more: string; waiting: Waiter[] }
/** Those who are waiting, by the day since when, the longest first. */
export function byDay(waiting: readonly Waiter[], now: Date): WaitingDay[] {
  const out: WaitingDay[] = [];
  for (const w of [...waiting].sort((a, b) => a.since - b.since)) {
    const key = keyOfDay(w.since), last = out.at(-1), d = new Date(w.since), near = recentDay(d, now);
    if (last?.key === key) last.waiting.push(w);
    else out.push({ key, waiting: [w], ...(near === "today" || near === "yesterday" ? { name: `Since ${near}`, more: longDay(d) } : { name: `Since ${longDay(d)}`, more: "" }) });
  }
  return out;
}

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
