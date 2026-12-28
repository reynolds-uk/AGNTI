// Bringing in notes: reading the chosen files, and every word the sheet says. No React here, so the rules can
// be tested on their own. The words of a file stay in memory; nothing here writes to the browser's storage.
import { BRING_IN_LIMITS, fileLabel, isNotesFile } from "../../../packages/shared/src/bring-in.ts";
import type { BringInFile, BringInWhy } from "../../../packages/shared/src/bring-in.ts";
import type { NotesFile, Project } from "./api.ts";
import { countWords } from "./count-words.ts";

export { BRING_IN_TITLE } from "./start-words.ts";
export const BRING_IN_LINE =
  "Choose text or Markdown files. Each bullet point or numbered line becomes a note that names the file it came from.";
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
export const BRING_IN_OFFLINE_WHY = "You're offline";
export const BRING_IN_OFFLINE_LINE = "You're offline. Notes can't be brought in until you're back online.";
export const BRING_IN_TOO_MUCH_TITLE = "That is too much at once";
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
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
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
export function summaryWords(reports: readonly BringInFile[]): string {
  const notes = notesIn(reports);
  if (notes === 0) {
    return reports.some((file) => file.why === "same" || file.already > 0) ? BRING_IN_NOTHING_NEW_TITLE : BRING_IN_NOTHING_TITLE;
  }
  const files = reports.filter((file) => file.notes > 0).length;
  return `${howMany(notes, "note", "notes")} from ${howMany(files, "file", "files")}`;
}

const WHOLE: Record<BringInWhy, string> = {
  kind: "Left out, because it is not a text or Markdown file.",
  big: "Left out, because it is larger than 1 MB.",
  unreadable: "Left out, because it could not be read as text.",
  tangled: "Left out, because some of its lines are too long to read.",
  same: "Already in your record.",
};

/** What a file's row says under its name, or null when all of it comes in. */
export function fileWords(file: BringInFile): string | null {
  if (file.why !== null) return WHOLE[file.why] ?? WHOLE.unreadable;
  const parts: string[] = [];
  if (file.leftOut > 0) parts.push(`${howMany(file.leftOut, "line", "lines")} left out`);
  if (file.tooLong > 0) parts.push(`${howMany(file.tooLong, "note", "notes")} too long to keep`);
  if (file.already > 0) parts.push(`${howMany(file.already, "note", "notes")} already in your record`);
  if (parts.length === 0) return file.notes === 0 ? "There is nothing written in it." : null;
  return parts.join(", ");
}

/** Said once under the list: why lines stay behind, and that the files are not changed. */
export function leftOutWords(reports: readonly BringInFile[]): string | null {
  const lines = reports.reduce((sum, file) => sum + file.leftOut, 0);
  if (lines === 0) return null;
  const they = lines === 1 ? "The line left out is not a bullet point or a numbered line"
    : "The lines left out are not bullet points or numbered lines";
  return notesIn(reports) === 0
    ? "AGNTI reads bullet points and numbered lines, and there are none here. Put a dash and a space before each line you want to keep, then choose the file again."
    : `${they}, such as headings and paragraphs. Your files stay as they are.`;
}

export function bringInLabel(notes: number): string {
  return `Bring in ${howMany(notes, "note", "notes")}`;
}

export function savedWords(notes: number, projectName: string): string {
  return notes === 0 ? `${BRING_IN_NOTHING_NEW_TITLE}.` : `${howMany(notes, "note is", "notes are")} in ${projectName}.`;
}

export function savedLine(notes: number, confidential: boolean): string {
  if (notes === 0) return "These notes are already in your record.";
  return confidential
    ? "They are confidential, so search, lists and answers leave them out."
    : "Each one names the file it came from.";
}

/** A name to start from: the file's own when there is one file, and a plain one when there are more. */
export function suggestedName(reports: readonly BringInFile[]): string {
  const from = reports.filter((file) => file.notes > 0);
  if (from.length !== 1) return SEVERAL_NAME;
  const name = from[0]!.name.replace(/\.[^.]+$/, "").trim();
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

/** Where the sheet starts: the project it was opened from, one with the suggested name, or a new one. */
export function firstPlace(from: number | null, name: string, projects: readonly Project[]): Place {
  const projectId = from ?? projectNamed(projects, name)?.id ?? null;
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
