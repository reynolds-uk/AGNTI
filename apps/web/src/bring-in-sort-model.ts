// Notes sorted into projects before they come in: the steps, and every word about them. No React here.
import type { BringInFile } from "../../../packages/shared/src/bring-in.ts";
import { SORT_BATCH, alike, matchName, placeThem, sameName, settle, toAsk } from "../../../packages/shared/src/bring-in-sort.ts";
import type { Home, Place, Placed, SortLife, Sorting } from "../../../packages/shared/src/bring-in-sort.ts";
import type { NotesFile, Sorter } from "./api.ts";
import { countWords } from "./count-words.ts";

/** Left out by the owner. No project gives this key. */
export const OUT = "-out-";
/** Chosen in a list of projects, it makes a new one for the notes. */
export const NEW = "-new-";
/** Where notes go that nobody could place, until the owner says otherwise. */
export const TO_SORT: Home = { key: "-to-sort-", id: null, name: "To sort", life: "work" };

const grouped = (value: number) => value.toLocaleString("en-GB");
const notesWord = (n: number): string => countWords(n, "note", "notes", undefined, grouped);

export interface Ask { text: string; heading: string | null; file: string }
export type AskAi = (projects: string[], notes: Ask[]) => Promise<(Place | null)[]>;
export interface Sorted { sorting: Sorting; /** How many an AI placed, and why it stopped before the end. */ placed: number; problem: string | null }

/** Has an AI place what the rules could not, a few at a time. What it got to is kept when it is stopped or fails. */
export async function askThem(start: Sorting, files: readonly NotesFile[], ask: AskAi, step: (done: number, all: number) => void, stopped: () => boolean, by?: Sorter): Promise<Sorted> {
  const runs = toAsk(start.notes), all = runs.reduce((n, r) => n + r.length, 0);
  let sorting = start, done = 0, problem: string | null = null;
  step(0, all);
  for (const run of runs) {
    if (stopped()) break;
    try {
      const places = await ask([...sorting.homes.values()].map((h) => h.name).filter((n) => n.trim() !== "").slice(0, 80), run.map((i) => { const n = sorting.notes[i]!; return { text: n.text, heading: n.heading, file: fileWord(files[n.file]?.name ?? "") }; }));
      sorting = placeThem(sorting, run, places, by === undefined ? undefined : whoIs(by));
    } catch (e) {
      if (!stopped()) problem = e instanceof Error && e.message !== "" ? e.message : "It gave no answer.";
      break;
    }
    done += run.length;
    step(done, all);
  }
  sorting = settle(sorting);
  return { sorting, placed: sorting.notes.filter((n) => n.why === "ai").length, problem };
}
export const whoIs = (by: Sorter): string => (by.outside ? by.name : "Your local AI");
const fileWord = (name: string): string => name.replace(/\.[^.]+$/, "").slice(0, 200);

/** A note that says what its project has already, in all its words, or nearly. */
export const isLike = (s: Sorting, n: Placed, same: boolean): boolean => n.like !== null && n.like.same === same && n.home !== null && s.homes.get(n.home)?.id === n.like.projectId;
export const openNotes = (s: Sorting): number => s.notes.filter((n) => n.home === null && n.closed !== true).length;
export const likeNotes = (s: Sorting, same: boolean): Placed[] => s.notes.filter((n) => isLike(s, n, same));
/** Which of those come in. What is nearly the same may be newer, so it does unless the owner says otherwise. */
export interface Keep { same: boolean; near: boolean }
export const KEEP: Keep = { same: false, near: true };

export interface Group { home: Home; notes: { at: number; note: Placed }[] }
/** The projects that get something, the fullest first, with what could not be placed before them all. Typing a new name moves nothing. */
export function groupsOf(s: Sorting, keep: Keep): Group[] {
  const by = new Map<string, Group>();
  s.notes.forEach((note, at) => {
    if (note.home === OUT || (!keep.same && isLike(s, note, true)) || (!keep.near && isLike(s, note, false))) return;
    const to = note.home === null ? undefined : s.homes.get(note.home), home = to === undefined || sameName(to.name, TO_SORT.name) ? TO_SORT : to, g = by.get(home.key) ?? { home, notes: [] };
    g.notes.push({ at, note });
    by.set(home.key, g);
  });
  const last = (g: Group): number => (g.home.key === TO_SORT.key ? 0 : 1);
  return [...by.values()].sort((a, b) => last(a) - last(b) || b.notes.length - a.notes.length || a.home.key.localeCompare(b.home.key));
}

/** The files of a group, each with the lines that go there. */
export function filesOf(g: Group, files: readonly NotesFile[]): NotesFile[] {
  const lines = new Map<number, number[]>();
  for (const { note } of g.notes) lines.set(note.file, [...(lines.get(note.file) ?? []), note.line]);
  return [...lines].sort((a, b) => a[0] - b[0]).map(([i, of]) => ({ name: files[i]!.name, text: files[i]!.text, lines: of }));
}

/** Moves one note, or all of a project's, to another place. */
export function move(s: Sorting, what: { at: number } | { from: string }, to: string): Sorting {
  const from = "from" in what ? what.from : null;
  const homes = to === TO_SORT.key && !s.homes.has(to) ? new Map(s.homes).set(to, TO_SORT) : s.homes;
  return { homes, notes: s.notes.map((n, i) => ("at" in what ? i === what.at : (n.home ?? TO_SORT.key) === from) ? { ...n, home: to, why: n.why } : n) };
}

/** A project that the owner makes for these notes. It has no name until they give it one. */
export function moveToNew(s: Sorting, what: { at: number } | { from: string }): { sorting: Sorting; key: string } {
  let n = 1;
  while (s.homes.has(`${NEW}${n}`)) n++;
  const key = `${NEW}${n}`;
  return { key, sorting: move({ ...s, homes: new Map(s.homes).set(key, { key, id: null, name: "", life: "work" }) }, what, key) };
}

/** A new project under another name, or in the other part of life. A name that is there already joins the two. */
export function change(s: Sorting, key: string, to: { name?: string; life?: SortLife }): Sorting {
  const home = s.homes.get(key);
  if (home === undefined || home.id !== null) return s;
  return { ...s, homes: new Map(s.homes).set(key, { ...home, ...to }) };
}
/** The project of that name that is there already, for a new one that the owner named so. */
export const joins = (s: Sorting, home: Home): Home | null => (home.id !== null ? null : matchName(home.name, [...s.homes.values()].filter((h) => h.id !== null)).one);
/** The name a new project is saved under. Two that were named alike are one project. */
export const savedName = (groups: readonly Group[], home: Home): string => (groups.find((g) => g.home.id === null && alike(g.home.name, home.name))?.home ?? home).name.trim();
export const nameless = (groups: readonly Group[]): boolean => groups.some((g) => g.home.name.trim() === "" || Array.from(g.home.name.trim()).length > 80);

/** Whether the notes are for several projects, or an AI is needed to say so. With a few loose notes the owner is quicker. */
export function worthSorting(s: Sorting, canAsk: boolean): boolean {
  const used = new Set(s.notes.flatMap((n) => (n.home === null ? [] : [n.home]))), open = openNotes(s);
  return used.size > 1 || (canAsk && open > 3) || (used.size === 1 && open > 3);
}
/** The one project that all of them are for. */
export function onlyHome(s: Sorting): Home | null {
  const used = new Set(s.notes.map((n) => n.home));
  const [key] = used;
  return used.size === 1 && key !== null && key !== undefined ? s.homes.get(key) ?? null : null;
}

// ----------------------------------------------------------------- words

export const SORT_AGAIN_LABEL = "Sort them into projects";
export const SORT_STOP_LABEL = "Stop sorting";
export const SORT_MOVE_ALL = "Put all of these in";
export const SORT_MOVE_ONE = "Project for this note";
export const SORT_LEAVE_OUT = "Leave out";
export const SORT_NEW = "A new project";
export const SORT_LOOK = "Press a project to see its notes, or to move them.";
export const TO_SORT_LINE = "AGNTI could not tell. Choose a project, or keep them together for now.";
export const SORT_LIKE_LABEL = "Notes you have already";
export const SORT_NEAR_LABEL = "Notes close to ones you have";
export const SORT_NAMELESS_WHY = "Give every new project a name of up to 80 characters";

export const sortingWords = (done: number, all: number): string => `Sorting your notes: ${grouped(done)} of ${grouped(all)}`;
export const sorterLine = (by: Sorter): string => (by.outside ? `${by.name} reads them to see which project each is about.` : "Your local AI does this on your own computer, for free. It takes about a second for each note.");

/** What comes in of a group: what the record has already does not. Until the record was asked, all of it. */
export const comesIn = (g: Group, reports: ReadonlyMap<string, readonly BringInFile[]>): number => reports.get(g.home.key)?.reduce((n, r) => n + r.notes, 0) ?? g.notes.length;
export function sortedWords(groups: readonly Group[], reports: ReadonlyMap<string, readonly BringInFile[]>): string {
  const some = groups.filter((g) => comesIn(g, reports) > 0), projects = some.filter((g) => g.home.key !== TO_SORT.key).length;
  const notes = some.reduce((n, g) => n + comesIn(g, reports), 0);
  return notes === 0 ? "Nothing new to bring in" : projects === 0 ? `${notesWord(notes)} to sort` : `${notesWord(notes)} for ${countWords(projects, "project", "projects")}`;
}
/** Who did it, as far as somebody did. */
export function howSorted(s: Sorting): string {
  const each = new Map<string, number>();
  for (const n of s.notes) if (n.why === "ai" && n.by !== undefined) each.set(n.by, (each.get(n.by) ?? 0) + 1);
  const said = [...each].map(([who, n], i) => `${who} placed ${grouped(n)}${i === 0 ? " of them" : ""}`);
  return said.length === 0 ? SORT_LOOK : `${said.join(" and ")}. ${SORT_LOOK}`;
}
export function groupLine(g: Group, join: Home | null, reports: readonly BringInFile[]): string {
  if (g.home.key === TO_SORT.key) return TO_SORT_LINE;
  const already = reports.reduce((n, r) => n + r.already, 0), long = reports.reduce((n, r) => n + r.tooLong, 0);
  const first = g.home.id !== null ? "You have this project" : join !== null ? `Joins ${join.name}, which you have` : `New, ${g.home.life === "work" ? "Work" : "Personal"}`;
  return [first, ...(already > 0 ? [`${notesWord(already)} already here`] : []), ...(long > 0 ? [`${notesWord(long)} too long to keep`] : [])].join(", ");
}
export const likeTitle = (n: number): string => (n === 1 ? "One note says the same as one you have" : `${grouped(n)} notes say the same as ones you have`);
/** One of the two may be newer, which no count of words can tell. */
export const nearTitle = (n: number): string => (n === 1 ? "One note is close to one you have" : `${grouped(n)} notes are close to ones you have`);
/** What the owner kept as confidential before stays so, whatever file it comes back in. */
export function closedWords(s: Sorting): string | null {
  const n = s.notes.filter((x) => x.closed === true).length;
  return n === 0 ? null : n === 1 ? "You have one of them as confidential. It stays so, and no AI was asked about it." : `You have ${grouped(n)} of them as confidential. They stay so, and no AI was asked about them.`;
}
/** Under the switch, once an AI has read them to sort them. */
export const readWords = (who: readonly string[]): string => `When this is on, no AI sees them from now on. To sort them, ${who.join(" and ").replace(/^Your/, "your")} read how each one begins.`;
/** A long import takes many questions of a plan, and that is said before the button is pressed. */
export function questionsWords(n: number): string | null { const runs = Math.ceil(n / SORT_BATCH); return runs < 2 ? null : `That is about ${grouped(runs)} questions.`; }
export const ASIDE_TITLE = "Files left out";
export const askAbout = (by: Sorter, n: number): string => `Ask ${by.name} about ${n === 1 ? "this one" : `these ${grouped(n)}`}`;
export const stoppedWords = (by: Sorter, why: string): string => `${whoIs(by)} did not get to all of them. ${why}`;
