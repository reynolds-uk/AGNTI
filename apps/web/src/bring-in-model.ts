// Bringing in notes: reading the chosen files, and every word the sheet says. No React here, so the rules can
// be tested on their own. The words of a file stay in memory; nothing here writes to the browser's storage.
import { BRING_IN_LIMITS, fileLabel, isNotesFile } from "../../../packages/shared/src/bring-in.ts";
import type { BringInFile, BringInWhy } from "../../../packages/shared/src/bring-in.ts";
import type { NotesFile, Project } from "./api.ts";
import { countWords } from "./count-words.ts";
import { dayMonth } from "./dates.ts";

export { BRING_IN_TITLE } from "./start-words.ts";
export const BRING_IN_LINE =
  "Choose text or Markdown files. Each paragraph, bullet point and table row becomes a note that names its file and heading.";
export const BRING_IN_NEXT_LINE = "You will see what comes in before anything is kept.";
export const BRING_IN_DROP_LINE = "You can also drop files here.";
export const BRING_IN_CHOOSE_LABEL = "Choose files";
export const BRING_IN_CHOOSE_AGAIN_LABEL = "Choose other files";
export const BRING_IN_MORE_LABEL = "Bring in more";
export const BRING_IN_SEE_LABEL = "See them";
export const BRING_IN_OPEN_FIRST_LABEL = "Open the first one";
export const BRING_IN_CLOSE_LABEL = "Close";
export const BRING_IN_READING_LABEL = "Reading your files";
export const BRING_IN_SAVING_WHY = "Bringing the notes in. Wait for it to finish.";
export const BRING_IN_CHECKING_WHY = "Looking at what is there already";
export const BRING_IN_CHECK_FAILED_TITLE = "Couldn't look at what is there already";
export const BRING_IN_CHECK_AGAIN = "Look again";
export const BRING_IN_ELSEWHERE_LINE = "Choose another project if they belong there too.";
export const BRING_IN_MOVED_LABEL = "What to do with the earlier days";
export const BRING_IN_OVERDUE_LABEL = "Where the late to-dos go";
export const BRING_IN_OFFLINE_WHY = "You're offline";
export const BRING_IN_OFFLINE_LINE = "You're offline. Notes can't be brought in until you're back online.";
export const BRING_IN_TOO_MUCH_TITLE = "That is too much at once";
export const OTHER_AI_READ_FAILED_TITLE = "Couldn't read what you pasted";
export const BRING_IN_READ_FAILED_TITLE = "Couldn't read the files";
export const BRING_IN_SAVE_FAILED_TITLE = "Couldn't bring the notes in";
export const BRING_IN_FAILED_REASON = "Try again in a moment.";
export const BRING_IN_NOTHING_TITLE = "Nothing to bring in";
export const BRING_IN_NOTHING_NEW_TITLE = "Nothing new to bring in";
export const BRING_IN_PROJECT_LABEL = "Project";
export const BRING_IN_NEW_PROJECT_LABEL = "A new project";
export const BRING_IN_NAME_LABEL = "Name of the project";
export const BRING_IN_NAME_WHY = "Enter a name for the project first";
export const BRING_IN_NAME_LONG_WHY = "Keep the name to 80 characters or fewer";
export const BRING_IN_NAME_TAKEN_LINE = "You already have this project, so the notes join it.";
export const BRING_IN_LIFE_LABEL = "Part of your life";
/** The files a phone's or a desk's picker offers first. */
export const BRING_IN_ACCEPT = ".md,.markdown,.txt,text/markdown,text/plain";

const grouped = (value: number) => value.toLocaleString("en-GB");
const howMany = (n: number, one: string, many: string) => countWords(n, one, many, undefined, grouped);
const SEVERAL_NAME = "My notes";
const NAME_CHARACTERS = 80;
/** The files shown before the list is opened whole. */
export const BRING_IN_SHOWN = 5;

/** What was chosen: the files that can be sent, and one report for every file, in the order chosen. */
export interface Chosen {
  files: NotesFile[];
  reports: BringInFile[];
}

const out = (name: string, why: BringInWhy | null): BringInFile =>
  ({ name: fileLabel(name), notes: 0, leftOut: 0, tooLong: 0, already: 0, why });

/** The words of a file, or null when they are not text. Files saved by older Windows apps are read too. */
export function decodeNotes(bytes: Uint8Array): string | null {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
    : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  try {
    // The mark some apps put first is kept in UTF-8, so that the words are the file's own bytes. The folder command goes by those
    // to know a file it has loaded, and the reader leaves the mark out.
    return new TextDecoder(encoding, { fatal: true, ignoreBOM: encoding === "utf-8" }).decode(bytes);
  } catch {
    return null;
  }
}

function sizeWords(bytes: number): string {
  return `${Math.max(1, Math.ceil(bytes / (1024 * 1024)))} MB`;
}

/** Why the files are too much together, or null. Only the ones that could come in are counted by size. */
export function tooMuchWords(files: readonly { name: string; size: number }[]): string | null {
  const { files: most, bytes, fileBytes } = BRING_IN_LIMITS;
  if (files.length > most) {
    return `You chose ${grouped(files.length)} files, and up to ${most} come in at a time. Choose fewer and bring in the rest afterwards.`;
  }
  const size = files.filter((file) => isNotesFile(file.name) && file.size <= fileBytes)
    .reduce((sum, file) => sum + file.size, 0);
  return size > bytes
    ? `Those files come to ${sizeWords(size)}, and up to ${sizeWords(bytes)} comes in at a time. Choose fewer and bring in the rest afterwards.`
    : null;
}

export interface PickedFile {
  name: string;
  size: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

/** Reads the files on this device. One that cannot come in is reported and never read further. */
export async function readChosen(picked: readonly PickedFile[]): Promise<Chosen> {
  const chosen: Chosen = { files: [], reports: [] };
  for (const file of picked) {
    if (!isNotesFile(file.name)) { chosen.reports.push(out(file.name, "kind")); continue; }
    if (file.size > BRING_IN_LIMITS.fileBytes) { chosen.reports.push(out(file.name, "big")); continue; }
    let text: string | null;
    try {
      text = decodeNotes(new Uint8Array(await file.arrayBuffer()));
    } catch {
      text = null;
    }
    chosen.reports.push(out(file.name, text === null ? "unreadable" : null));
    if (text !== null) chosen.files.push({ name: file.name, text });
  }
  return chosen;
}

/** The server's reports put back among the files this device left out, in the order chosen. */
export function withReports(chosen: Chosen, checked: readonly BringInFile[]): Chosen {
  let next = 0;
  return { ...chosen, reports: chosen.reports.map((report) => (report.why === null ? checked[next++] ?? report : report)) };
}

export const notesIn = (reports: readonly BringInFile[]) => reports.reduce((sum, file) => sum + file.notes, 0);

/** "23 notes from 3 files", counting only the files that give any. */
export function summaryWords(reports: readonly BringInFile[], into: "files" | "projects" | "answer" = "files"): string {
  const notes = notesIn(reports);
  if (notes === 0) {
    return reports.some((file) => file.why === "same" || file.already > 0) ? BRING_IN_NOTHING_NEW_TITLE : BRING_IN_NOTHING_TITLE;
  }
  const files = reports.filter((file) => file.notes > 0).length;
  return into === "answer" ? `${howMany(notes, "note", "notes")} in the answer` : into === "projects" ? `${howMany(notes, "note", "notes")} for ${howMany(files, "project", "projects")}` : `${howMany(notes, "note", "notes")} from ${howMany(files, "file", "files")}`;
}

const WHOLE: Record<BringInWhy, string> = {
  kind: "Left out, because it is not a text or Markdown file.",
  big: "Left out, because it is larger than 1 MB.",
  unreadable: "Left out, because it could not be read as text.",
  tangled: "Left out, because some of its lines are too long to read.",
  same: "Already here.",
};

/** What a file's row says under its name, or null when all of it comes in. */
export function fileWords(file: BringInFile): string | null {
  if (file.why !== null) return WHOLE[file.why] ?? WHOLE.unreadable;
  const parts: string[] = [];
  if (file.leftOut > 0) parts.push(`${howMany(file.leftOut, "line", "lines")} left out`);
  if (file.tooLong > 0) parts.push(`${howMany(file.tooLong, "note", "notes")} too long to keep`);
  if (file.already > 0) parts.push(`${howMany(file.already, "note", "notes")} already here`);
  if (file.elsewhere) parts.push(parts.length === 0 && file.elsewhere === file.notes ? "Also in another project" : `${grouped(file.elsewhere)} also in another project`);
  if (parts.length === 0) return file.notes === 0 ? "There is nothing written in it." : null;
  return parts.join(", ");
}

/** Said when some of it comes back by itself. */
export function promisesWords(reports: readonly BringInFile[]): string | null {
  const n = reports.reduce((sum, file) => sum + (file.promises ?? 0), 0);
  return n === 0 ? null : n === 1 ? "One is a promise with a day, and comes back on Today." : `${n} are promises with a day, and come back on Today.`;
}

/** Whether there is anything to say about a project: something comes in, or it is there already. */
export const knownIn = (reports: readonly BringInFile[]): boolean => reports.some((file) => file.notes > 0 || file.already > 0 || file.why === "same");

const dayWords = (key: string): string => { const [y, m, d] = key.split("-").map(Number); return dayMonth(new Date(y!, m! - 1, d)); };

/** The promises that stand here with another day: how many, and the first of them with both days. */
export function movedIn(reports: readonly BringInFile[]): { title: string; rows: { text: string; line: string }[]; rest: string | null } | null {
  const count = reports.reduce((sum, file) => sum + (file.moved?.count ?? 0), 0);
  if (count === 0) return null;
  const rows = reports.flatMap((file) => file.moved?.first ?? []).slice(0, BRING_IN_SHOWN)
    .map(({ text, from, to }) => ({ text, line: from === null ? `Now ${dayWords(to)}` : `Was ${dayWords(from)}, now ${dayWords(to)}` }));
  return {
    title: count === 1 ? "One promise has another day now" : `${grouped(count)} promises have another day now`,
    rows, rest: count > rows.length ? `And ${grouped(count - rows.length)} more.` : null,
  };
}

export function movedLine(count: number, keepBoth: boolean): string {
  return keepBoth ? "Both days stand, as two promises." : `The new day takes the place of the old one. The old ${count === 1 ? "promise stays in its" : "promises stay in their"} history.`;
}
export const movedCount = (reports: readonly BringInFile[]): number => reports.reduce((sum, file) => sum + (file.moved?.count ?? 0), 0);

/** Open tasks whose day has gone by, or null when there are none. */
export function overdueWords(reports: readonly BringInFile[]): string | null {
  const n = reports.reduce((sum, file) => sum + (file.overdue ?? 0), 0);
  return n === 0 ? null : n === 1 ? "One open to-do has a day that has gone by" : `${grouped(n)} open to-dos have a day that has gone by`;
}

/** Said once under the list: why lines stay behind, and that the files are not changed. */
export function leftOutWords(reports: readonly BringInFile[]): string | null {
  const lines = reports.reduce((sum, file) => sum + file.leftOut, 0);
  if (lines === 0) return null;
  return notesIn(reports) === 0 && reports.every((file) => file.tooLong === 0 && file.already === 0 && file.why !== "same")
    ? "There are only headings, code or pictures here, and those do not become notes."
    : `${lines === 1 ? "The line left out is part of code or a picture"
      : "The lines left out are code or pictures"}. Your files stay as they are.`;
}

export function bringInLabel(notes: number): string {
  return `Bring in ${howMany(notes, "note", "notes")}`;
}

export function savedWords(notes: number, projectName: string): string {
  return notes === 0 ? `${BRING_IN_NOTHING_NEW_TITLE}.` : `${howMany(notes, "note is", "notes are")} in ${projectName}.`;
}

export function savedLine(notes: number, confidential: boolean): string {
  if (notes === 0) return "These notes are there already.";
  return confidential
    ? "They are confidential, so search, lists and answers leave them out."
    : "Each one names the file it came from.";
}

/** The project an answer is about, when it names one. */
export const titleIn = (fileName: string): string => (fileName.replace(/\.md$/, "") === NO_NAME ? "" : fileName.replace(/, from another AI(?:\.md)?$/, ""));

/** A name to start from: the file's own when there is one file, and a plain one when there are more. */
export function suggestedName(reports: readonly BringInFile[], files: readonly { name: string; text: string }[] = []): string {
  const from = reports.filter((file) => knownIn([file]));
  if (from.length !== 1) return SEVERAL_NAME;
  // A file with one title over everything says better than its name what it is about.
  const titles = files.find((file) => fileLabel(file.name) === fileLabel(from[0]!.name))?.text.match(/^# +.+$/gm) ?? [];
  const name = (titles.length === 1 && !ASKED_FOR.test(titles[0]!.replace(/^# +/, "")) ? titles[0]!.replace(/^# +/, "") : titleIn(from[0]!.name).replace(/\.[^.]+$/, "")).trim();
  return name === "" ? SEVERAL_NAME : Array.from(name).slice(0, NAME_CHARACTERS).join("");
}

/** Where the notes go: a project that is there, or a new one's name and its part of life. */
export interface Place {
  projectId: number | null;
  name: string;
  life: Project["life"];
}

/** The project of that name, if there is one already. */
export function projectNamed(projects: readonly Project[], name: string): Project | null {
  const wanted = name.trim();
  return projects.find((project) => project.name === wanted) ?? null;
}

/** The same for a name that another AI wrote, which may have other capitals. */
export const projectCalled = (projects: readonly Project[], name: string): Project | null => projects.find((p) => p.name.toLowerCase() === name.toLowerCase()) ?? null;

/** Where the sheet starts: the project it was opened from, one with the suggested name, the one that has these files already, or a new one. */
export function firstPlace(from: number | null, name: string, projects: readonly Project[], seen: number | null = null): Place {
  const projectId = from ?? projectNamed(projects, name)?.id ?? projects.find((project) => project.id === seen)?.id ?? null;
  return { projectId, name, life: "work" };
}

/** Why the notes cannot be brought in yet, or null. */
export function placeWhy(place: Place): string | null {
  if (place.projectId !== null) return null;
  const name = place.name.trim();
  if (name === "") return BRING_IN_NAME_WHY;
  return Array.from(name).length > NAME_CHARACTERS ? BRING_IN_NAME_LONG_WHY : null;
}

export function lifeLine(life: Project["life"]): string {
  return life === "personal" ? "This is a Personal project." : "This is a Work project.";
}

// ------------------------------------------------------- What another AI knows

export const OTHER_AI_TAB = "Another AI";
export const FILES_TAB = "Files";
export const OTHER_AI_LINE = "The AI you use now remembers what you told it. Ask it for that, paste the answer here, and any AI can go on from it.";
export const OTHER_AI_COPY = "Copy the question";
export const OTHER_AI_COPIED = "Copied. Paste it into the other AI.";
export const OTHER_AI_COPY_FAILED = "It could not be copied. Select the question and copy it yourself.";
export const OTHER_AI_PASTE_LABEL = "Paste its answer";
export const OTHER_AI_SEE = "See what comes in";
export const OTHER_AI_EMPTY = "Paste the answer first";
export const OTHER_AI_CHECK = "Each one says that it came from another AI. An AI can remember wrongly, so read them through and correct what is not right.";
export const OTHER_AI_AGAIN = "Paste another answer";
const NO_NAME = "What another AI knows";

/** What the owner gives to the other AI. About one project when the sheet was opened from it, and about everything when not. */
export function questionFor(project: string | null): string {
  const about = project === null ? "my work" : `my project "${project}"`;
  const parts = project === null
    ? "Write one part for each project, venture or client. Start each part with its name as a heading, like this:\n\n# Name of the project\n\nIn each part use these headings, and leave out any that would be empty:"
    : "Use these headings, and leave out any that would be empty:";
  return `Write down what you know about ${about}, so that I can keep it in my own notes. Look in your memory and in our past chats. Use only what I told you or what we decided together. Do not guess, and leave out what you are not sure of.

${parts}

## What it is for
## Where it stands
## Decisions (with the reason and the date, where you know them)
## To do and promised (with the day it is due)
## Facts (people, amounts, names)

Put one thing on each line as a bullet point, in a full sentence that makes sense on its own, as if I had written it ("I", not "you"). Write dates in full. Leave out passwords, keys and account numbers. Put everything in one Markdown code block, so that I can copy it.`;
}

/** A heading or a point of a list. */
const SET_OUT = /^[ \t]*(?:#{1,6}|[-*+]|\d{1,9}[.)])[ \t]+\S/m;

/** The answer without what stands round it: the words before a code block, and the block's own marks. */
export function bareAnswer(text: string): string {
  const clean = text.replace(/\r\n?/g, "\n").trim();
  const lines = clean.split("\n");
  const last = new Map<string, number>();
  lines.forEach((line, at) => { const end = line.trimEnd(); if (/^(?:`{3,}|~{3,})$/.test(end)) last.set(end, at); });
  let mark = "";
  // The first block that is closed, up to the last line that can close it.
  const first = lines.findIndex((line, at) => { mark = /^(?:`{3,}|~{3,})/.exec(line)?.[0] ?? ""; return mark !== "" && (last.get(mark) ?? -1) > at; });
  if (first === -1) return clean;
  const end = last.get(mark)!;
  const block = lines.slice(first + 1, end).join("\n");
  // Only when the block is most of it, or all that is set out as notes: an answer can hold a small block of its own.
  const around = [...lines.slice(0, first), ...lines.slice(end + 1)].join("\n");
  return block.length > clean.length / 2 || (SET_OUT.test(block) && !SET_OUT.test(around)) ? oneBlock(block).trim() : clean;
}

/** Several blocks, such as one for each project, as one: what stands between the end of a block and the next is left out. */
function oneBlock(text: string): string {
  const lines = text.split("\n");
  const out: string[] = [];
  let next = -1;
  let between = false;
  // From the end, so that each mark knows the one after it.
  const opens = (line: string): boolean => /^(?:`{3,}|~{3,})(?:markdown|md)[ \t]*$/i.test(line);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!;
    if (/^(?:`{3,}|~{3,})[ \t]*$/.test(line) && next !== -1 && opens(lines[next]!)) { between = false; next = i; continue; }
    if (/^(?:`{3,}|~{3,})/.test(line)) { next = i; if (opens(line)) { between = true; out.push(""); continue; } }
    if (!between) out.push(line);
  }
  return between ? text : out.reverse().join("\n");
}

/** The headings that were asked for inside each project. */
const ASKED_FOR = /^(?:what it is for|where it stands|decisions?|to do|promised|facts?)\b/i;
const headingIn = (line: string): { level: number; words: string } | null => {
  const m = /^(#{1,6})\s+(\S.*)$/.exec(line.slice(0, 1_000).trimEnd());
  let end = m?.[2]!.length ?? 0;
  while (end > 0 && m![2]![end - 1] === "#") end--;
  const words = m?.[2]!.slice(0, end).replace(/[*_`]/g, "").replace(/^\d{1,3}[.)]\s+/, "").replace(/^(?:project|venture|client)\s*:\s*/i, "").trim() ?? "";
  return m && words !== "" ? { level: m[1]!.length, words } : null;
};

/** How deep the names of the projects stand: just above the headings that were asked for, wherever the AI put those. */
function nameLevel(lines: readonly string[]): number {
  const all = lines.flatMap((l) => headingIn(l) ?? []);
  const asked = all.reduce((least, h) => (ASKED_FOR.test(h.words) ? Math.min(least, h.level) : least), Infinity);
  return asked === Infinity ? 1 : all.reduce((most, h) => (h.level < asked ? Math.max(most, h.level) : most), 1);
}

export interface Part { title: string; text: string }

/** The answer cut into projects at the headings that name them. One part, with no name, when it has fewer than two. */
export function partsOf(answer: string): Part[] {
  const lines = bareAnswer(answer).split("\n");
  const parts: Part[] = [];
  let before = "";
  const level = nameLevel(lines);
  for (const line of lines) {
    const heading = headingIn(line);
    // A heading over all the projects, such as "What I know", names none of them.
    if (heading !== null && heading.level < level) continue;
    const title = heading?.level === level && !ASKED_FOR.test(heading.words) ? heading.words : null;
    if (title) {
      const same = parts.find((p) => p.title.toLowerCase() === title.toLowerCase());
      // The one being written to stands last.
      if (same) { parts.splice(parts.indexOf(same), 1); parts.push(same); } else parts.push({ title: Array.from(title).slice(0, NAME_CHARACTERS).join(""), text: "" });
    } else if (parts.length === 0) before += `${line}\n`;
    else parts.at(-1)!.text += `${line}\n`;
  }
  const full = parts.map((p) => ({ ...p, text: p.text.trim() })).filter((p) => p.text !== "");
  if (full.length < 2) return [{ title: full[0]?.title ?? "", text: [before.trim(), full[0]?.text ?? ""].filter((t) => t !== "").join("\n\n") }].filter((p) => p.text !== "");
  return before.trim() === "" ? full : [{ ...full[0]!, text: `${before.trim()}\n\n${full[0]!.text}` }, ...full.slice(1)];
}

/** The parts as files, so that they go the same way as notes chosen from a folder. */
export function asFiles(parts: readonly Part[]): PickedFile[] {
  return parts.map((p) => {
    const bytes = new TextEncoder().encode(p.text);
    return { name: `${p.title === "" ? NO_NAME : `${p.title.replace(/[\\/]+/g, " and ")}, from another AI`}.md`, size: bytes.length, arrayBuffer: async () => bytes.buffer as ArrayBuffer };
  });
}

export const severalLine = (n: number): string => `It wrote about ${n} projects. Each becomes a project here, and one you already have is added to.`;
