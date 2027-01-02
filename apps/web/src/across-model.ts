// Every project on one page: what the Projects screen says of each, and which stand first. Pure functions.
import { parseBriefWriter } from "./project-brief-model.ts";
import type { BriefView } from "./project-brief-model.ts";
import type { ProjectLine } from "./projects-model.ts";

export interface StandView {
  id: number; goal: string | null; now: string | null; stuck: string | null; next: string | null; clash: string | null;
  latest: string | null; due: number; lastChanged: string | null; madeAt: string | null; since: number; readable: boolean;
}
export interface AcrossView { stands: Map<number, StandView>; writing: number | null; left: number; writer: BriefView["writer"]; off: string | null }

export const ACROSS_WRITE = "Read them all";
export const ACROSS_AGAIN = "Bring up to date";
/** Before the newest note of a project that no AI has read yet. */
export const LAST_KEPT = "Last kept";
export const ACROSS_ASK = "Ask about all";
export const ACROSS_EMPTY = "There is nothing to read about them yet. Bring in what you have, from the AI you use now or from files. Then AGNTI can say here what is going on in each, what is stuck and what comes next.";
/** Whether there are projects and nothing at all in any of them. */
export const nothingKept = (a: AcrossView): boolean => a.stands.size > 0 && [...a.stands.values()].every((s) => s.lastChanged === null && s.madeAt === null);
export const ACROSS_OFFER = "AGNTI can read every project and say here what is going on in each, what is stuck and what comes next.";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const whole = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);

export function parseAcross(v: unknown): AcrossView | null {
  if (!isObj(v) || !Array.isArray(v.projects)) return null;
  const stands = new Map<number, StandView>();
  for (const p of v.projects as unknown[]) {
    if (!isObj(p) || whole(p.id) === 0) continue;
    const id = whole(p.id);
    stands.set(id, { id, goal: text(p.goal), now: text(p.now), stuck: text(p.stuck), next: text(p.next), clash: text(p.clash), latest: text(p.latest),
      due: whole(p.due), lastChanged: text(p.lastChanged), madeAt: text(p.madeAt), since: whole(p.since), readable: p.readable === true });
  }
  return { stands, writing: whole(v.writing) || null, left: whole(v.left), writer: parseBriefWriter(v.writer), off: text(v.off) };
}

/** What asks for the owner: a promise that is due, or two notes that do not agree. */
export const needsYou = (s: StandView | undefined): boolean => s !== undefined && (s.due > 0 || s.clash !== null);

/** The words on yellow in a project's row, or none. */
export function needWords(s: StandView | undefined): string {
  if (s === undefined) return "";
  return [s.due > 0 ? `${s.due} ${s.due === 1 ? "promise is" : "promises are"} due` : "", s.clash === null ? "" : "Two notes do not agree"].filter((w) => w !== "").join(". ");
}

/** Those that need the owner first, then those that are stuck, then the one touched last. */
export function inOrder(lines: ProjectLine[], stands: Map<number, StandView>): ProjectLine[] {
  const weight = (s: StandView | undefined): number => (needsYou(s) ? 2 : s?.stuck ? 1 : 0);
  return [...lines].sort((a, b) => {
    const x = stands.get(a.id), y = stands.get(b.id);
    return weight(y) - weight(x) || (y?.lastChanged ?? "").localeCompare(x?.lastChanged ?? "") || a.title.localeCompare(b.title);
  });
}

export const STANDS_TITLE = "Where things stand";
/** How many Today shows. The rest is one press away, on Projects. */
export const STANDS_ON_TODAY = 6;
/** The one line that says most about a project: what is stuck, or else what comes next, what goes on now, or what was kept last. Null when nothing is known. */
export function standLine(s: StandView | undefined): { word: "Stuck" | "Next" | "Now" | "Last"; text: string } | null {
  if (s === undefined) return null;
  for (const [word, said] of [["Stuck", s.stuck], ["Next", s.next], ["Now", s.now ?? s.goal], ["Last", s.latest]] as const) if (said !== null) return { word, text: said };
  return null;
}
/** The projects for Today: those that need the owner, those that are stuck, those with a next step, and then the one touched last. One that says nothing is left out. */
export function standsToday(names: readonly { id: number; name: string }[], view: AcrossView): { id: number; name: string; need: string; line: { word: string; text: string } | null }[] {
  const weight = (s: StandView | undefined): number => (needsYou(s) ? 3 : s?.stuck ? 2 : s?.next ? 1 : 0);
  return names.map((p) => ({ p, s: view.stands.get(p.id) })).filter(({ s }) => needsYou(s) || standLine(s) !== null)
    .sort((a, b) => weight(b.s) - weight(a.s) || (b.s?.lastChanged ?? "").localeCompare(a.s?.lastChanged ?? "") || a.p.name.localeCompare(b.p.name))
    .map(({ p, s }) => ({ id: p.id, name: p.name, need: needWords(s), line: standLine(s) }));
}

const NUMBERS = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const count = (n: number): string => NUMBERS[n] ?? String(n);
const first = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** "Two of your eight projects need you, and one is stuck." Nothing when no project says so, or there is only one. */
export function acrossWords(all: StandView[]): string {
  if (all.length < 2) return "";
  const need = all.filter(needsYou).length;
  const stuck = all.filter((s) => !needsYou(s) && s.stuck !== null).length;
  const of = `of your ${count(all.length)} projects`;
  if (need > 0) return `${first(count(need))} ${of} ${need === 1 ? "needs" : "need"} you${stuck === 0 ? "" : `, and ${count(stuck)} ${stuck === 1 ? "is" : "are"} stuck`}.`;
  if (stuck === all.length) return `${stuck === 2 ? "Both" : `All ${count(stuck)}`} of your projects are stuck. None needs you today.`;
  if (stuck > 0) return `${first(count(stuck))} ${of} ${stuck === 1 ? "is" : "are"} stuck. None needs you today.`;
  return all.some((s) => s.madeAt !== null) ? "None of your projects needs you today." : "";
}

/** How many would be read if it were asked for now. */
export const toRead = (all: StandView[]): number => all.filter((s) => s.readable && (s.madeAt === null || s.since > 0)).length;

/** Who reads them and where the notes go for that, or why nobody can. */
export function readerWords(a: AcrossView): string {
  const n = toRead([...a.stands.values()]);
  if (a.writer === null) return a.off ?? "";
  if (n === 0) return "";
  const what = n === 1 ? "One project has something new" : `${first(count(n))} projects have something new`;
  const name = a.writer.name === "Local AI" ? "the local AI" : a.writer.name;
  return a.writer.outside ? `${what}. ${name} reads ${n === 1 ? "it, so its" : "them, so their"} notes go to ${name}. Confidential notes are left out.` : `${what}. ${first(name)} reads ${n === 1 ? "it" : "them"}, and nothing leaves your computer.`;
}

export const leftWords = (left: number): string => `Reading your projects, ${left} to go. It goes on if you leave this page.`;
