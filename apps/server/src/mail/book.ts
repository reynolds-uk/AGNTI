// Whom the owner has written to. The folder of sent mail is read through once, the newest first and a part with each visit, and
// from then on each new mail adds to it. A sender is looked up here, so no crowd of strangers can use up the asking. What is kept
// is a mark for each address, from which the address can't be read back.
import { createHash } from "node:crypto";
import { MailError } from "./errors.ts";
import { headerOf, headersOf, peopleIn } from "./headers.ts";
import type { Book, Mail } from "./store.ts";
import { fetched, found, searchDay } from "./visit.ts";
import type { Wire } from "./wire.ts";

const YEARS = 3;
export const MOST_MARKS = 50_000;
/** So many mails are looked at in one visit. */
const VISIT = 10_000;
const AT_ONCE = 500;
const TO_CC = "BODY.PEEK[HEADER.FIELDS (TO CC)]<0.4096>";

export const markOf = (address: string): string => createHash("sha256").update(address).digest("base64url").slice(0, 12);
/** The mark by which a mail that was left out is known later. One that is forged is never from somebody known. */
export const senderMark = (m: Pick<Mail, "from" | "forged">): string => (m.forged ? "" : markOf(m.from.address));

/** Reads on where the last visit ended. The sent mail is open. */
export async function readOn(wire: Wire, was: Book, now: number, pace: () => Promise<void>): Promise<Book> {
  if (was.done) return was;
  const marks = new Set(was.marks), d = new Date(now);
  const r = await wire.ask("UID SEARCH", `SINCE ${searchDay(Date.UTC(d.getUTCFullYear() - YEARS, d.getUTCMonth(), d.getUTCDate()))}`);
  // Refused now is not refused for good. It is asked again with an ordinary visit, and till then nobody is called a stranger.
  if (r.ok !== "OK") return was;
  const all = found(r).filter((u) => was.low === 0 || u < was.low).reverse(), some = all.slice(0, VISIT);
  for (let i = 0; i < some.length && marks.size < MOST_MARKS; i += AT_ONCE) {
    let heads: Awaited<ReturnType<typeof fetched>>;
    // The same goes for a part of it: the next visit goes on here, and the rest of the mailbox is read all the same.
    try { heads = await fetched(wire, some.slice(i, i + AT_ONCE), TO_CC); } catch (e) { if (e instanceof MailError && e.why === "strange") return { marks: [...marks], low: some[i - 1] ?? was.low, done: false }; throw e; }
    for (const { bytes } of heads.values()) {
      await pace();
      const h = headersOf(bytes.toString("latin1"));
      for (const p of [...peopleIn(headerOf(h, "to"), 100), ...peopleIn(headerOf(h, "cc"), 100)]) if (marks.size < MOST_MARKS) marks.add(markOf(p.address));
    }
  }
  return { marks: [...marks], low: some.at(-1) ?? was.low, done: some.length === all.length || marks.size >= MOST_MARKS };
}
