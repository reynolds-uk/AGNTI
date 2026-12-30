// Which mails of a mailbox are kept when there is no room for all. Anybody can send five hundred, so what comes from strangers has
// its own limit, and nothing of theirs takes the place of a person the owner has written to.
import { senderMark } from "./book.ts";
import type { Mail, Read } from "./store.ts";
import { MOST_MAILS } from "./store.ts";

/** The most that is kept from people the owner never wrote to, and from one of them. */
export const MOST_STRANGERS = 250;
export const MOST_OF_ONE = 10;

export type Known = (m: Mail) => boolean | undefined;
/** Whether the owner ever wrote to who sent it. Undefined while the sent mail was not read to its end. */
export const knownBy = (wrote: Readonly<Record<string, boolean>>): Known => (m) => (m.forged ? false : Object.hasOwn(wrote, m.from.address) ? wrote[m.from.address] : undefined);

export function choose(all: readonly Mail[], known: Known): { mails: Mail[]; left: Read["left"] } {
  const newest = [...all].sort((a, b) => b.at - a.at || b.uid - a.uid);
  const friends = newest.filter((m) => m.person && known(m) === true), others = newest.filter((m) => !m.person);
  const count = new Map<string, number>();
  // Those of whom that is not sure yet come before those the owner is known never to have written to.
  const strangers = newest.filter((m) => m.person && known(m) !== true).sort((a, b) => Number(known(a) === false) - Number(known(b) === false))
    .filter((m) => { const n = (count.get(m.from.address) ?? 0) + 1; count.set(m.from.address, n); return n <= MOST_OF_ONE; });
  const mails = friends.slice(0, MOST_MAILS);
  const some = Math.min(MOST_STRANGERS, MOST_MAILS - mails.length);
  mails.push(...strangers.slice(0, some));
  const rest = MOST_MAILS - mails.length;
  mails.push(...others.slice(0, rest));
  const uids = (list: Mail[]): number[] => list.map((m) => m.uid);
  return { mails, left: { people: [...friends.slice(MOST_MAILS), ...strangers.slice(some)].map((m) => [m.uid, senderMark(m)]), others: uids(others.slice(rest)) } };
}

/** Of what was left out before, what is fetched now: all that is from somebody the owner is known to have written to, and of the rest what there is room for. */
export function roomFor(kept: readonly Mail[], left: Read["left"], known: Known, marks: ReadonlySet<string>): number[] {
  const here = kept.filter((m) => m.person && known(m) === true).length;
  const friends = left.people.filter(([, sender]) => marks.has(sender)).slice(0, Math.max(0, MOST_MAILS - here)), others = left.people.filter(([, sender]) => !marks.has(sender));
  const strangers = kept.filter((m) => m.person && known(m) !== true).length, room = MOST_MAILS - kept.length - friends.length;
  const people = others.slice(0, Math.max(0, Math.min(room, MOST_STRANGERS - strangers)));
  return [...[...friends, ...people].map(([uid]) => uid), ...left.others.slice(0, Math.max(0, room - people.length))];
}
