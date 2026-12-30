// Who is waiting for an answer from the owner, worked out by plain rules and no AI. A line stands for the last word of a person who
// wrote to the owner directly and got no answer since.
import type { Mail, Mailbox, Read } from "./store.ts";
import { DAYS_KEPT } from "./store.ts";

export interface Waiting {
  key: string; name: string; address: string; about: string;
  /** When their first mail came that has no answer yet, and when the last. */ since: number; at: number;
  /** How many mails that is. */ times: number;
  /** The owner has written to them before. */ known: boolean;
  /** All the sent mail was looked through, and nothing in it is to them. */ stranger: boolean;
  /** The mail server says that it is not from this address. */ forged: boolean;
  boxes: string[];
}
export interface Box { box: Pick<Mailbox, "id" | "address" | "user">; read: Pick<Read, "mails" | "sents" | "wrote"> }

/** An address without what is put after a plus sign: that is the same mailbox. */
const plainOwn = (address: string): string => address.toLowerCase().replace(/\+[^@]*@/, "@");
const PASSED_ON = /^\s*(?:fwd?|wg|tr)\s?:/i;
/** What a mail is about, without the "Re:" before it. */
export function aboutOnly(about: string): string {
  let text = about.toLowerCase().trim();
  // One after another, and not by one pattern for all of them.
  for (let i = 0; i < 20; i++) { const next = text.replace(/^(?:re|aw|sv|antw|odp|fwd?|wg|tr|rif|res)(?:\[\d{1,3}\])?\s?:/, "").trimStart(); if (next === text) break; text = next; }
  return text;
}

type Shared = Mail & { boxes: string[]; /** Its place in time among all of them. */ n: number };
/** What was said in one talk: when the owner last did, and what each other person wrote, the oldest first. */
interface Talk { own: number; by: Map<string, Shared[]> }

/** The names a mail shares with the others of its talk. A program can lose the names, and then the person and the subject tie them. */
function namesOf(m: Pick<Mail, "id" | "refs" | "about">, people: readonly string[]): string[] {
  const about = aboutOnly(m.about);
  return [...new Set([m.id, ...m.refs])].filter((id) => id !== "").map((id) => `id ${id}`).concat(about === "" ? [] : people.map((p) => `with ${p} ${about}`));
}

/** The mails of all the mailboxes, each once, the oldest first. */
export function together(boxes: readonly Box[]): Shared[] {
  const all = new Map<string, Shared>();
  for (const { box, read } of boxes) for (const m of read.mails) {
    const same = all.get(m.key);
    if (same === undefined) { all.set(m.key, { ...m, boxes: [box.id], n: 0 }); continue; }
    if (!same.boxes.includes(box.id)) same.boxes.push(box.id);
    same.answered ||= m.answered; same.person &&= m.person; same.text ??= m.text; same.forged ||= m.forged;
  }
  return [...all.values()].sort((a, b) => a.at - b.at || a.uid - b.uid).map((m, n) => Object.assign(m, { n }));
}

/** The first few of them, the one who has waited longest on top. Who the owner has written to before decides who is among them. */
export const firstOf = (all: readonly Waiting[], most: number): Waiting[] => all.slice(0, most).sort((a, b) => a.since - b.since);

/** Everybody the owner is known to have written to, from any mailbox. */
export const writtenBy = (boxes: readonly Box[]): Set<string> => new Set(boxes.flatMap(({ read }) => [...read.sents.flatMap((s) => s.to), ...Object.entries(read.wrote).filter(([, yes]) => yes).map(([a]) => a)]));
export const isStranger = (boxes: readonly Box[], written: ReadonlySet<string>, address: string): boolean => !written.has(address) && boxes.some(({ read }) => Object.hasOwn(read.wrote, address));

/** Those who are waiting: people the owner has written to before come first, and in each part the one who has waited longest. */
export function waitingIn(boxes: readonly Box[], now: Date, isAway: (key: string) => boolean): Waiting[] {
  // The owner can write from more addresses than the ones that were typed here: the sent mail tells which.
  const own = new Set(boxes.flatMap(({ box, read }) => [box.address, box.user, ...read.sents.map((s) => s.from)]).filter((a) => a.includes("@")).map(plainOwn));
  const mine = (address: string): boolean => own.has(plainOwn(address));
  const sents = boxes.flatMap((b) => b.read.sents), writtenTo = writtenBy(boxes), direct = new Set(sents.filter((s) => !PASSED_ON.test(s.about)).flatMap((s) => s.refs));
  const people = together(boxes).filter((m) => m.person && !mine(m.from.address));

  const talks = new Map<string, Talk>();
  const talk = (name: string): Talk => { let t = talks.get(name); if (t === undefined) { t = { own: 0, by: new Map() }; talks.set(name, t); } return t; };
  // A mail that only pretends to be from somebody says nothing in their place.
  for (const m of people) for (const name of namesOf(m, [m.from.address])) { const { by } = talk(name); if (m.forged) continue; const list = by.get(m.from.address); if (list === undefined) by.set(m.from.address, [m]); else list.push(m); }
  // Passing a mail on to somebody else is no answer to it.
  for (const s of sents) if (!PASSED_ON.test(s.about)) for (const name of namesOf(s, s.to)) { const t = talks.get(name); if (t !== undefined) t.own = Math.max(t.own, s.at); }

  const around = (m: Shared): Talk[] => namesOf(m, [m.from.address]).map((name) => talks.get(name)!);
  const open = (m: Shared): boolean => !m.answered && m.to.some(mine) && !isAway(m.key) && !(m.id !== "" && direct.has(m.id)) && around(m).every((t) => t.own < m.at);
  const from = now.getTime() - DAYS_KEPT * 86_400_000, out: Waiting[] = [];
  for (const m of people) {
    if (m.at < from || !open(m)) continue;
    // Somebody who was in the talk already said something after it. A stranger who names the same talk hides nobody.
    const party = new Set([m.from.address, ...m.to, ...m.cc]), near = around(m);
    if (near.some((t) => [...party].some((p) => (t.by.get(p)?.at(-1)?.n ?? -1) > m.n))) continue;
    const theirs = m.forged ? [m] : [...new Set(near.flatMap((t) => t.by.get(m.from.address) ?? []))].filter((x) => x === m || open(x));
    out.push({ key: m.key, name: m.from.name, address: m.from.address, about: m.about, since: Math.min(...theirs.map((x) => x.at)), at: m.at, times: theirs.length, known: !m.forged && writtenTo.has(m.from.address), stranger: isStranger(boxes, writtenTo, m.from.address), forged: m.forged, boxes: m.boxes });
  }
  return out.sort((a, b) => Number(b.known) - Number(a.known) || a.since - b.since || a.at - b.at || (a.key < b.key ? -1 : 1));
}
