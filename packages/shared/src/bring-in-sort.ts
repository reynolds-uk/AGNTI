// Which project each note of an import belongs to, as far as that can be told without an AI. The screen and the server read it alike.
// What decides, the strongest first: where the note is already, the heading over it, a project that its own words name, its
// file's name, and a project that speaks of the same things. What is left is for an AI, and what an AI cannot tell is for the owner.

export type SortLife = "work" | "personal";

/** A note as the server read it: where it stands in its file, and where the record has it already. */
export interface SortNote {
  file: number; line: number; text: string; heading: string | null;
  /** The project that has it from this file already. */
  at: number | null;
  /** A note that says the same, or nearly, and the project it is in. */
  like: { projectId: number; text: string; same: boolean } | null;
  /** The project whose notes speak of the same things, when only one does. */
  about?: number | null;
  /** The same words stand in the record as confidential. No AI is told of it, and it is kept as confidential again. */
  closed?: boolean;
}
export interface SortFile { name: string; text: string }
export interface SortProject { id: number; name: string; life: SortLife }
/** Where notes can go: a project that is there, or one that would be made. The key is the project's number where it has one, so that two with names alike are never one place. */
export interface Home { key: string; id: number | null; name: string; life: SortLife }
export type Why = "record" | "heading" | "words" | "file" | "ai" | "around";
export interface Placed extends SortNote { home: string | null; why: Why | null; /** The AI that placed it, by its name. */ by?: string }
/** What an AI said of one note. */
export interface Place { name: string; life: SortLife }

/** The notes an AI is asked about at a time. A small model keeps its place in a list of this length. */
export const SORT_BATCH = 20;
export const SORT_NAME_CHARACTERS = 80;
export const ABOUT_ME = "About me";

// --------------------------------------------------------------- headings

/** The headings that the question for another AI asks for inside each project. */
export const ASKED_FOR = /^(?:what it is for|where it stands|decisions?|to do|promised|facts?)\b/i;
const LIFE_MARK = /\s*\((work|personal)\)\s*$/i;

export interface Heading { level: number; words: string }
export function headingIn(line: string): Heading | null {
  const m = /^(#{1,6})\s+(\S.*)$/.exec(line.slice(0, 1_000).trimEnd());
  let end = m?.[2]!.length ?? 0;
  while (end > 0 && m![2]![end - 1] === "#") end--;
  const words = m?.[2]!.slice(0, end).replace(/[*_`]/g, "").replace(/^\d{1,3}[.)]\s+/, "").replace(/^(?:project|venture|client)\s*:\s*/i, "").trim() ?? "";
  return m && words !== "" ? { level: m[1]!.length, words } : null;
}

/** How deep the names of the projects stand: just above the headings that were asked for, wherever the AI put those. */
export function nameLevel(lines: readonly string[]): number {
  const all = lines.flatMap((l) => headingIn(l) ?? []);
  const asked = all.reduce((least, h) => (ASKED_FOR.test(h.words) ? Math.min(least, h.level) : least), Infinity);
  return asked === Infinity ? 1 : all.reduce((most, h) => (h.level < asked ? Math.max(most, h.level) : most), 1);
}

/** "Harbour Cafe (work)": the name, and which part of life it is when the heading says so. */
export function nameAndLife(words: string): { name: string; life: SortLife | null } {
  const life = LIFE_MARK.exec(words)?.[1]?.toLowerCase() as SortLife | undefined;
  const name = Array.from(words.replace(LIFE_MARK, "").trim()).slice(0, SORT_NAME_CHARACTERS).join("");
  return { name: name === "" ? words : name, life: life ?? null };
}

interface Titled { line: number; name: string; life: SortLife | null }
interface Over { line: number; level: number; words: string }

/** The headings of a file with their lines, without what stands in code. */
function headingsOf(text: string): Over[] {
  let fence: string | null = null;
  return text.split(/\r?\n/).flatMap((line, i) => {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? null;
    if (mark !== null) { if (fence === null) fence = mark; else if (mark.startsWith(fence)) fence = null; return []; }
    const h = fence === null ? headingIn(line) : null;
    return h === null ? [] : [{ ...h, line: i + 1 }];
  });
}

/**
 * The headings that name projects, when the file is written the way AGNTI asks for: with its headings under each name, or with
 * (work) or (personal) after the names. Any other file has none, because its headings may be about anything.
 */
function titlesOf(over: readonly Over[]): Titled[] {
  const marked = over.filter((h) => LIFE_MARK.test(h.words));
  const asked = over.some((h) => ASKED_FOR.test(h.words));
  if (marked.length === 0 && !asked) return [];
  const level = marked.length > 0 ? Math.min(...marked.map((h) => h.level)) : nameLevel(over.map((h) => `${"#".repeat(h.level)} ${h.words}`));
  return over.flatMap((h) => (h.level === level && !ASKED_FOR.test(h.words) ? [{ line: h.line, ...nameAndLife(h.words) }] : []));
}

/** Every heading that stands over a line, the widest first. */
function overLine(over: readonly Over[], line: number): Over[] {
  const stack: Over[] = [];
  for (const h of over) { if (h.line >= line) break; while (stack.length > 0 && stack.at(-1)!.level >= h.level) stack.pop(); stack.push(h); }
  return stack;
}

// ------------------------------------------------------------------ names

/** The name without what people write differently: capitals, spaces, marks, "the", and the end of a web address. */
export function nameKey(name: string): string {
  const bare = name.replace(/\([^()]*\)/g, " ").trim().toLowerCase().replace(/^(?:the|project|venture|client)\s*:?\s+/, "").replace(WEB_END, "");
  // The point in 1.5 and the marks in C++ and C# tell two names apart.
  const key = bare.normalize("NFKD").replace(/(?<=\p{N})\.(?=\p{N})|(?<=\p{L})[+#]+/gu, (m) => (m === "." ? "\u{E000}" : m === "#" ? "\u{E001}" : "\u{E002}")).replace(/[^\p{L}\p{N}\u{E000}-\u{E002}]+/gu, "");
  return key === "" ? name.trim().toLowerCase() : key;
}
const WEB_END = /\.[a-z]{2,6}(?:\.[a-z]{2})?$/;
interface Told { raw: string; key: string; /** What stands in brackets and tells it from another, such as the town. */ more: string; end: string }
function told(name: string): Told {
  const key = nameKey(name), raw = name.trim().toLowerCase().replace(/\s+/g, " ");
  const more = [...name.matchAll(/\(([^()]*)\)/g)].map((m) => nameKey(m[1]!)).filter((m) => m !== "" && m !== key && m !== "work" && m !== "personal").join(" ");
  return { raw, key, more, end: WEB_END.exec(name.replace(/\([^()]*\)/g, " ").trim().toLowerCase())?.[0] ?? "" };
}
const alikeTold = (a: Told, b: Told): boolean => a.raw === b.raw || (a.key === b.key && a.more === b.more && a.end === b.end);
/** Whether two names are one name, written in two ways. */
export const alike = (a: string, b: string): boolean => alikeTold(told(a), told(b));
/**
 * The one of these that a name means. Where it could be two of them, none is taken and `several` says so: a note in the wrong
 * client's project is worse than one that the owner has to place. `loose` is for an AI, which may leave out what stands in brackets.
 */
export function matchName<T extends { name: string }>(name: string, list: Iterable<T>, loose = false): { one: T | null; several: boolean } {
  const n = told(name), all = [...list].map((t) => ({ t, of: told(t.name) })).filter(({ of }) => of.raw === n.raw || of.key === n.key);
  for (const fits of [(o: Told) => o.raw === n.raw, (o: Told) => alikeTold(o, n), (o: Told) => (o.more === n.more || (loose && n.more === "")) && (o.end === n.end || o.end === "" || n.end === "")]) {
    const found = all.filter(({ of }) => fits(of));
    if (found.length > 0) return found.length === 1 ? { one: found[0]!.t, several: false } : { one: null, several: true };
  }
  return { one: null, several: false };
}
export const sameName = (a: string, b: string): boolean => matchName(a, [{ name: b }]).one !== null;
export const isAboutMe = (name: string): boolean => sameName(name, ABOUT_ME);

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whether words name this project. One ordinary word counts only with its capital, as a name is written. */
function names(text: string, name: string): boolean {
  const at = (what: string, flags: string): boolean => new RegExp(`(?<![\\p{L}\\p{N}])${what}(?![\\p{L}\\p{N}])`, flags).test(text);
  const bare = name.replace(/\([^()]*\)/g, " ").trim(), { more } = told(name);
  if (Array.from(bare).length < 3) return false;
  // "Audit (Bolt)" is not meant where only an audit is spoken of.
  if (more !== "" && !more.split(" ").every((m) => nameKey(text).includes(m))) return false;
  if (/[\s.]/.test(bare)) {
    const together = nameKey(bare);
    return at(escaped(bare).replace(/\s+/g, "[\\s-]+"), "iu") || (together.length >= 6 && at(`${escaped(together)}(?!\\.\\p{L})`, "iu"));
  }
  return /\p{Lu}/u.test(bare) ? at(escaped(bare), "u") : bare.length >= 6 && at(escaped(bare), "iu");
}
/** The one project that these words name. Null when they name none, or several. */
export function namedIn(text: string, homes: Iterable<Home>): string | null {
  const found = [...homes].filter((h) => !isAboutMe(h.name) && names(text, h.name));
  // "Harbour" is not meant where "Harbour Cafe" stands.
  const widest = found.filter((h) => !found.some((o) => o !== h && o.name.length > h.name.length && o.name.toLowerCase().includes(h.name.toLowerCase())));
  return widest.length === 1 ? widest[0]!.key : null;
}

// ----------------------------------------------------------------- places

/** No name gives either of these: a name's own key stands behind "new:". */
export const idKey = (id: number): string => `id:${id}`;
const newKey = (name: string): string => `new:${name.trim().toLowerCase()}`;

export interface Sorting { homes: Map<string, Home>; notes: Placed[] }

/** What can be told at once. `named` has a project's name for a file whose whole content is about it. */
export function sortByRules(files: readonly SortFile[], notes: readonly SortNote[], projects: readonly SortProject[], named: readonly (Place | null)[] = []): Sorting {
  const homes = new Map<string, Home>();
  for (const p of projects) homes.set(idKey(p.id), { key: idKey(p.id), id: p.id, name: p.name, life: p.life });
  const home = (name: string, life: SortLife | null): string | null => {
    const there = matchName(name, projects);
    if (there.one !== null) return idKey(there.one.id);
    if (there.several) return null;
    const made = [...homes.values()].find((h) => h.id === null && alike(h.name, name));
    if (made !== undefined) return made.key;
    homes.set(newKey(name), { key: newKey(name), id: null, name, life: life ?? (isAboutMe(name) ? "personal" : "work") });
    return newKey(name);
  };
  const byId = new Map(projects.map((p) => [p.id, idKey(p.id)]));
  const read = files.map((f) => { const over = headingsOf(f.text); return { over, titles: titlesOf(over).map((t) => ({ line: t.line, key: null as string | null, name: t.name, life: t.life })) }; });
  const whole = files.map((_, i) => { const n = named[i]; return n == null ? null : home(n.name, n.life); });
  for (const { titles } of read) for (const t of titles) t.key = home(t.name, t.life);
  const fileName = files.map((f) => namedIn(f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "), homes.values()));
  const placed = notes.map((note): Placed => {
    const to = (key: string | null | undefined, why: Why): Placed | null => (key == null ? null : { ...note, home: key, why });
    const { over, titles } = read[note.file]!;
    const title = titles.filter((t) => t.line < note.line).at(-1);
    const stack = overLine(over, note.line);
    return to(note.at === null ? null : byId.get(note.at), "record") ?? to(whole[note.file], "heading") ?? to(title?.key, "heading")
      // The nearest heading says most.
      ?? to(stack.reduceRight<string | null>((found, h) => found ?? namedIn(h.words, homes.values()), null), "heading")
      ?? to(namedIn(note.text, homes.values()), "words")
      // What says the same as a note that is there belongs beside it.
      ?? to(note.like === null ? null : byId.get(note.like.projectId), "record") ?? to(fileName[note.file], "file") ?? to(note.about == null ? null : byId.get(note.about), "words") ?? { ...note, home: null, why: null };
  });
  return { homes, notes: placed };
}

/** The notes still to be placed, in runs that an AI is asked about one after another. What stands together stays together. */
export function toAsk(notes: readonly Placed[]): number[][] {
  const open = notes.flatMap((n, i) => (n.home === null && n.closed !== true ? [i] : []));
  const out: number[][] = [];
  for (let i = 0; i < open.length; i += SORT_BATCH) out.push(open.slice(i, i + SORT_BATCH));
  return out;
}

/** What an AI said of some of the notes is written in. A project it names for the first time joins the list. */
export function placeThem(s: Sorting, asked: readonly number[], places: readonly (Place | null)[], by?: string): Sorting {
  const homes = new Map(s.homes), notes = [...s.notes];
  asked.forEach((at, i) => {
    const p = places[i], note = notes[at];
    if (!p || !note || note.home !== null) return;
    const there = matchName(p.name, homes.values(), true);
    if (there.several) return;
    const key = there.one?.key ?? newKey(p.name);
    if (there.one === null) homes.set(key, { key, id: null, name: p.name, life: p.life });
    notes[at] = { ...note, home: key, why: "ai", ...(by === undefined ? {} : { by }) };
  });
  return { homes, notes };
}

/** The one place that most of these have, when nearly all of those that have one agree. */
function agreed(notes: readonly Placed[], least: number): string | null {
  const times = new Map<string, number>();
  for (const n of notes) if (n.home !== null && n.why !== "around") times.set(n.home, (times.get(n.home) ?? 0) + 1);
  const all = [...times.values()].reduce((a, b) => a + b, 0), best = [...times].sort((a, b) => b[1] - a[1])[0];
  return best !== undefined && best[1] >= least && best[1] >= all * 0.8 ? best[0] : null;
}

/**
 * The last look, when nobody is asked any more. A new project that only an AI named, and for one note, is not made. A note that could not
 * be placed goes with those under the same heading, or with nearly all of its file, when those agree.
 */
export function settle(s: Sorting): Sorting {
  const count = new Map<string, number>();
  for (const n of s.notes) if (n.home !== null) count.set(n.home, (count.get(n.home) ?? 0) + 1);
  const thin = (n: Placed): boolean => n.why === "ai" && s.homes.get(n.home!)?.id === null && !isAboutMe(s.homes.get(n.home!)!.name) && count.get(n.home!) === 1;
  const first = s.notes.map((n): Placed => (thin(n) ? { ...n, home: null, why: null } : n));
  const groups = new Map<string, Placed[]>(), files = new Map<number, Placed[]>();
  for (const n of first) {
    const g = `${n.file} ${n.heading ?? ""}`;
    groups.set(g, [...(groups.get(g) ?? []), n]); files.set(n.file, [...(files.get(n.file) ?? []), n]);
  }
  const ofGroup = new Map([...groups].map(([k, of]) => [k, agreed(of, 2)])), ofFile = new Map([...files].map(([k, of]) => [k, agreed(of, 4)]));
  const notes = first.map((n): Placed => {
    if (n.home !== null) return n;
    const key = (n.heading === null ? null : ofGroup.get(`${n.file} ${n.heading}`)) ?? ofFile.get(n.file) ?? null;
    return key === null ? n : { ...n, home: key, why: "around" };
  });
  return { homes: s.homes, notes };
}
