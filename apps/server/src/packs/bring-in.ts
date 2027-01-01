// Notes brought in from the screen. The words come in the request body; no name in it is ever opened
// as a file. The Markdown is read by the same rules as a folder of notes (from-folder.ts), with its paragraphs as well as its lists.
import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { BRING_IN_LIMITS, fileLabel, isNotesFile, kindOf } from "../../../../packages/shared/src/bring-in.ts";
import type { BringInFile, BringInWhy } from "../../../../packages/shared/src/bring-in.ts";
import { dayKey } from "../../../../packages/shared/src/day.ts";
import { dueDate } from "../../../../packages/shared/src/due.ts";
import { projectName } from "../http/input-limits.ts";
import { activePromiseActions } from "../record/promise-actions.ts";
import { withoutNull } from "../record/record.ts";
import type { Life, RecordStore } from "../record/record.ts";
import { passageOf, scanNote, tangled } from "./from-folder.ts";
import { onlyTheDay, startOf } from "./moved-day.ts";

/** Room for the words at their limit, written as JSON. */
export const BRING_IN_MAX_BODY = 12 * 1024 * 1024;
export const BRING_IN_TOO_LARGE = "Those files are too much to bring in at once. Choose fewer and bring in the rest afterwards.";
export const BRING_IN_NOT_SAVED = "The notes could not be saved, so nothing was added.";

type Row = Record<string, unknown>;
type Reply = { status: number; body: object };

export class Refused extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface ReadFile {
  label: string;
  /** The words as sent, whose fingerprint marks the source. */
  text: string;
  notes: { line: number; text: string; heading: string | null; overdue?: true; moves?: number; settled?: true }[];
  report: BringInFile;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const count = (n: number) => n.toLocaleString("en-GB");

/** `lines` are those of the notes that are meant, when a file's notes go to several projects. Without them, all of them are. */
export interface SentFile { name: string; text: string; lines?: ReadonlySet<number> }
export function sentFiles(value: unknown): SentFile[] {
  if (!Array.isArray(value) || value.length === 0) throw new Refused(400, "Choose at least one file.");
  if (value.length > BRING_IN_LIMITS.files) {
    throw new Refused(413, `Up to ${count(BRING_IN_LIMITS.files)} files come in at a time. Choose fewer and bring in the rest afterwards.`);
  }
  let bytes = 0;
  return value.map((file) => {
    if (!isObject(file) || typeof file.name !== "string" || typeof file.text !== "string"
      || Object.keys(file).length !== (file.lines === undefined ? 2 : 3)) {
      throw new Refused(400, "Each file needs its name and its words, and nothing else.");
    }
    const { lines } = file;
    if (lines !== undefined && (!Array.isArray(lines) || lines.length > BRING_IN_LIMITS.notes || !lines.every((n) => Number.isSafeInteger(n) && n > 0))) {
      throw new Refused(400, "The lines of a file must be numbers.");
    }
    bytes += Buffer.byteLength(file.text);
    if (bytes > BRING_IN_LIMITS.bytes) throw new Refused(413, BRING_IN_TOO_LARGE);
    return { name: file.name, text: file.text, ...(lines === undefined ? {} : { lines: new Set(lines as number[]) }) };
  });
}

export const sha = (text: string) => createHash("sha256").update(text).digest("hex");

/** What the record has from a file: the words in the project the notes go to, and those in the other projects. */
export interface Known { here: Set<string>; others: Map<number, Set<string>> }

/**
 * The notes the record already has from files of this name or with exactly these words, taken-back ones
 * aside. A file loaded with the folder command counts too: a pack keeps the fingerprint of a fingerprint.
 * Two projects can hold the same words, so only what went to this one counts as there already. A note that was
 * moved to another project afterwards still belongs to the file, and the file to the project that has most of it.
 */
export function wordsFrom(db: DatabaseSync, label: string, hash: string, projectId: number | null): Known {
  const known: Known = { here: new Set(), others: new Map() };
  const rows = db.prepare(
    // A task that was ticked and is open again is new: what took its place says otherwise. One that the owner corrected or moved here is known.
    `SELECT text, kind, project_id, source_id, retracted_at IS NULL AND (superseded_by IS NULL OR (kind <> 'commitment' AND text NOT LIKE 'To do: %' AND text NOT LIKE 'Done: %')
       OR EXISTS (SELECT 1 FROM records n JOIN sources t ON t.id = n.source_id WHERE n.id = records.superseded_by AND t.locator LIKE 'record:%:corrected')) AS stands
     FROM records WHERE source_id IN (SELECT id FROM sources WHERE (kind = 'file' AND (title = ? OR content_hash = ?)) OR (kind = 'pack' AND content_hash = ?))`,
  ).all(label, hash, sha(hash)) as Row[];
  const counts = new Map<number, Map<number, number>>();
  for (const row of rows) {
    if (row.project_id === null) continue;
    const of = counts.get(Number(row.source_id)) ?? new Map<number, number>();
    counts.set(Number(row.source_id), of.set(Number(row.project_id), (of.get(Number(row.project_id)) ?? 0) + 1));
  }
  const homes = new Map([...counts].map(([source, of]) => [source, [...of].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0]]));
  for (const row of rows) {
    if (row.stands !== 1) continue;
    const words = row.kind === "commitment" ? promised(String(row.text)) : String(row.text);
    const home = homes.get(Number(row.source_id)), at = row.project_id === null ? home : Number(row.project_id);
    // Kept with no project, as the folder command may do: it is no other client's, and a second copy would only stand beside it.
    if (at === undefined || (projectId !== null && (at === projectId || home === projectId))) known.here.add(words);
    else known.others.set(at, (known.others.get(at) ?? new Set()).add(words));
  }
  return known;
}

/** A promise among the words that are there already. It was kept without "To do", and the line that says it is done is a new one. */
const promised = (text: string): string => `To do: ${text.replace(/^To do: /, "")}`;

const TASK = /^(To do|Done): /;
const taskKey = (label: string, text: string): string => `${label}\n${text}`;

/** The open tasks a project has from files of these names, by the file and the words, the newest last. */
function tasksIn(db: DatabaseSync, projectId: number, labels: string[]): Map<string, number[]> {
  const tasks = new Map<string, number[]>();
  const rows = db.prepare(`SELECT r.id, r.kind, r.text, s.title FROM records r JOIN sources s ON s.id = r.source_id
    WHERE r.project_id = ? AND r.retracted_at IS NULL AND r.superseded_by IS NULL AND s.title IN (SELECT value FROM json_each(?))
      AND (r.kind = 'commitment' OR r.text LIKE 'To do: %' OR r.text LIKE 'Done: %') ORDER BY r.id`).all(projectId, JSON.stringify(labels)) as Row[];
  for (const r of rows) addTask(tasks, String(r.title), r.kind === "commitment" ? promised(String(r.text)) : String(r.text), Number(r.id));
  return tasks;
}

function addTask(tasks: Map<string, number[]>, label: string, text: string, id: number): void {
  if (!TASK.test(text)) return;
  const key = taskKey(label, text), ids = tasks.get(key);
  if (ids === undefined) tasks.set(key, [id]); else ids.push(id);
}

/** Takes out the task that was there from the same file with the other mark, or null. */
function taskBefore(tasks: Map<string, number[]>, label: string, text: string): number | null {
  const task = TASK.exec(text);
  return task === null ? null : tasks.get(taskKey(label, `${task[1] === "Done" ? "To do" : "Done"}: ${text.slice(task[0].length)}`))?.pop() ?? null;
}

/** Whether these words stand in the record as confidential, in any project. Brought in again from another file, they stay so. */
export function closedWords(db: DatabaseSync): (text: string) => boolean {
  const plain = (text: string): string => text.replace(TASK, "").replace(/\s+/g, " ").trim().toLowerCase();
  const known = new Set((db.prepare("SELECT text FROM records WHERE confidential = 1 AND retracted_at IS NULL").all() as Row[]).map((r) => plain(String(r.text))));
  return (text) => known.size > 0 && known.has(plain(text));
}

/** Whether a line is there already. A task brought in by an earlier version was kept without the word that says whether it is done. */
export const has = (known: Set<string> | undefined, words: string): boolean => known !== undefined
  && (known.has(words) || known.has(words.replace(TASK, "")) || (!words.startsWith("Done: ") && known.has(promised(words))));

/** An open task whose day has gone by. It comes in as a note, unless the owner asks for it on Today. */
function isOverdue(item: { text: string; heading: string | null }, now: Date): boolean {
  if (kindOf(item, now) !== "note") return false;
  const due = dueDate(item.text, now);
  // Read as if it were long ago, it would have been a promise.
  return due !== null && due < dayKey(now) && kindOf(item, new Date(0)) === "commitment";
}

/** The most days that have moved that are shown before the notes come in. */
const MOVED_SHOWN = 5;

/**
 * Marks the promises that stand in the project already with another day, when the file no longer holds the old line. Where it is not
 * plain which line became which, both stand: two reviews with two days are two promises.
 */
function markMoved(db: DatabaseSync, projectId: number, label: string, all: ReadonlySet<string>, notes: ReadFile["notes"], now: Date): NonNullable<BringInFile["moved"]> | null {
  const fresh = notes.flatMap((note) => {
    const text = note.text.replace(/^To do: /, ""), due = kindOf(note, now) === "commitment" ? dueDate(text, now) : null;
    return due === null ? [] : [{ note, text, due }];
  });
  if (fresh.length === 0) return null;
  const actions = activePromiseActions(db);
  const open = (db.prepare(`SELECT r.id, r.text, r.imported_at, r.confidential FROM records r JOIN sources s ON s.id = r.source_id
    WHERE r.project_id = ? AND s.title = ? AND r.kind = 'commitment' AND r.retracted_at IS NULL AND r.superseded_by IS NULL ORDER BY r.id`).all(projectId, label) as Row[])
    .filter((r) => actions.get(Number(r.id))?.done !== true && !all.has(promised(String(r.text))))
    .flatMap((r) => {
      const text = String(r.text).replace(/^To do: /, ""), saved = Date.parse(String(r.imported_at));
      const written = dueDate(text, Number.isFinite(saved) ? new Date(saved) : now);
      return written === null ? [] : [{ id: Number(r.id), text, written, due: actions.get(Number(r.id))?.due ?? written, confidential: r.confidential === 1 }];
    });
  // By the words before the day, so that a long file is not compared line by line with a long list.
  const byStart = new Map<string, typeof open>();
  for (const was of open) byStart.set(startOf(was.text), [...(byStart.get(startOf(was.text)) ?? []), was]);
  const pairs = fresh.flatMap((f) => (byStart.get(startOf(f.text)) ?? []).filter((was) => was.written !== f.due && onlyTheDay(was.text, f.text)).map((was) => ({ ...f, was })));
  const times = <T,>(of: (p: typeof pairs[number]) => T) => pairs.reduce((m, p) => m.set(of(p), (m.get(of(p)) ?? 0) + 1), new Map<T, number>());
  const olds = times((p) => p.was.id), news = times((p) => p.note);
  const shown: NonNullable<BringInFile["moved"]> = { count: 0, first: [] };
  for (const { note, text, due, was } of pairs) {
    if (olds.get(was.id) !== 1 || news.get(note) !== 1) continue;
    note.moves = was.id;
    // The owner moved it to that day here already: there is nothing to ask.
    if (was.due === due) { note.settled = true; continue; }
    shown.count++;
    // What was kept as confidential does not come back in a preview.
    if (shown.first.length < MOVED_SHOWN) shown.first.push({ text, from: was.confidential ? null : was.due, to: due });
  }
  return shown.count === 0 ? null : shown;
}

/** `projectId` is where the notes go, or null for a project that is still to be made. */
function readFiles(db: DatabaseSync, value: unknown, now: Date, projectId: number | null): ReadFile[] {
  // What this request brings in already, under each file name and under each file's own words.
  const brought = new Map<string, string[]>();
  let total = 0;
  return sentFiles(value).map(({ name, text: raw, lines }) => {
    const label = fileLabel(name);
    const text = withoutNull(raw);
    const report: BringInFile = { name: label, notes: 0, leftOut: 0, tooLong: 0, already: 0, why: null };
    const whole = (why: BringInWhy): ReadFile => ({ label, text, notes: [], report: { ...report, why } });
    // A name that is longer than a label has lost its ending there.
    if (!isNotesFile(label) && !isNotesFile(name)) return whole("kind");
    if (Buffer.byteLength(raw) > BRING_IN_LIMITS.fileBytes) return whole("big");
    if (tangled(text)) return whole("tangled");
    const hash = sha(text);
    const keys = [`name:${label}`, `words:${hash}`];
    const { here: before, others } = wordsFrom(db, label, hash, projectId);
    const elsewhere = new Set([...others.values()].flatMap((words) => [...words]));
    let also = 0;
    for (const key of keys) for (const words of brought.get(key) ?? []) before.add(words);
    const note = scanNote(text, "note", { paragraphs: true });
    // What is left out is said once, by whoever sorted the file.
    report.leftOut = lines === undefined ? note.leftOut : 0;
    const notes: ReadFile["notes"] = [];
    const all = new Set(note.items.map((item) => promised(item.text.trim())));
    for (const item of note.items) {
      const words = item.text.trim();
      if (words === "" || lines?.has(item.line) === false) continue;
      if (words.length > BRING_IN_LIMITS.noteCharacters) report.tooLong++;
      else if (has(before, words)) report.already++;
      else {
        if (has(elsewhere, words)) also++;
        const one = { line: item.line, text: words, heading: item.heading };
        notes.push(isOverdue(one, now) ? { ...one, overdue: true } : one);
      }
    }
    if (also > 0) report.elsewhere = also;
    // Added after the file is read: the same words twice in one file are two notes, as they were written.
    for (const key of keys) brought.set(key, [...(brought.get(key) ?? []), ...notes.map((item) => item.text)]);
    if (notes.length === 0 && report.already > 0 && report.tooLong === 0) return { ...whole("same"), report: { ...report, why: "same" } };
    report.notes = notes.length;
    const promises = notes.filter((item) => kindOf(item, now) === "commitment").length;
    if (promises > 0) report.promises = promises;
    const overdue = notes.filter((item) => item.overdue === true).length;
    if (overdue > 0) report.overdue = overdue;
    const moved = projectId === null ? null : markMoved(db, projectId, label, all, notes, now);
    if (moved !== null) report.moved = moved;
    total += notes.length;
    if (total > BRING_IN_LIMITS.notes) {
      throw new Refused(413, `Those files hold more than ${count(BRING_IN_LIMITS.notes)} notes, which is the most that comes in at a time. Choose fewer files.`);
    }
    return { label, text, notes, report };
  });
}

const reports = (files: ReadFile[]) => ({
  files: files.map((file) => file.report),
  notes: files.reduce((sum, file) => sum + file.notes.length, 0),
});

/** The most projects that are looked at to find where some files are already. */
const LOOKED_AT = 5;

/** The project that has at least half of what these files hold, the lines whose day has moved among it. For when no other place was named. */
function whereItIs(db: DatabaseSync, value: unknown, now: Date): number | null {
  const files = readFiles(db, value, now, null);
  const total = files.reduce((sum, file) => sum + file.notes.length + file.report.already, 0);
  const found = new Map<number, number>();
  for (const file of files) for (const [project, words] of file.notes.length === 0 ? [] : wordsFrom(db, file.label, sha(file.text), null).others) {
    found.set(project, (found.get(project) ?? 0) + file.notes.filter((note) => has(words, note.text)).length);
  }
  const scored = [...found].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, LOOKED_AT).map(([project]) => {
    const there = readFiles(db, value, now, project);
    return { project, known: there.reduce((sum, file) => sum + file.report.already + file.notes.filter((note) => note.moves !== undefined).length, 0) };
  });
  const best = scored.sort((a, b) => b.known - a.known)[0];
  return best !== undefined && best.known > 0 && best.known * 2 >= total ? best.project : null;
}

/** Where a check is made for: a project by its number or its name, null for a new one, or undefined when none is named yet. */
function placeAsked(store: RecordStore, body: Record<string, unknown>): number | null | undefined {
  if (body.projectId !== undefined && body.projectName !== undefined) throw new Refused(400, "Choose one project for the notes.");
  if (body.projectId === null) return null;
  if (body.projectId !== undefined) return chosenProject(store, body).id;
  if (body.projectName === undefined) return undefined;
  return store.listProjects().find((project) => project.name === String(body.projectName).trim())?.id ?? null;
}

/**
 * What would come in, file by file. Nothing is saved. With no project named, it is read for the one that has these files already,
 * and the reply says which that is.
 */
export function checkNotes(store: RecordStore, body: Record<string, unknown>): Reply {
  try {
    const now = new Date(), asked = placeAsked(store, body);
    const projectId = asked === undefined ? whereItIs(store.db, body.files, now) : asked;
    return { status: 200, body: { ...reports(readFiles(store.db, body.files, now, projectId)), projectId } };
  } catch (error) {
    if (error instanceof Refused) return { status: error.status, body: { error: error.message } };
    throw error;
  }
}

/** The project the notes go to: one that is there, by its number, or a name for a new one. */
function chosenProject(store: RecordStore, body: Record<string, unknown>): { id: number | null; name: string; life: Life } {
  if ((body.projectId === undefined) === (body.projectName === undefined)) {
    throw new Refused(400, "Choose one project for the notes.");
  }
  if (body.projectId !== undefined) {
    const project = typeof body.projectId === "number" ? store.getProject(body.projectId) : null;
    if (project === null) throw new Refused(404, "That project is no longer there. Choose another.");
    return project;
  }
  const name = projectName(body.projectName);
  if (!name.ok) throw new Refused(400, name.error);
  if (body.life !== "work" && body.life !== "personal") throw new Refused(400, "life must be work or personal");
  // A name that is taken means that project, so the same request sent twice still adds nothing twice.
  return store.listProjects().find((project) => project.name === name.value)
    ?? { id: null, name: name.value, life: body.life };
}

/** Saves the notes, all of them or none, each with its file's name and line. */
export function bringInNotes(store: RecordStore, body: Record<string, unknown>): Reply {
  const { db } = store;
  let open = false;
  try {
    // A plain yes or no, so a slip can never save a confidential note as open.
    if (typeof body.confidential !== "boolean") throw new Refused(400, "confidential must be true or false");
    for (const key of ["overdue", "keepBoth"]) if (body[key] !== undefined && typeof body[key] !== "boolean") throw new Refused(400, `${key} must be true or false`);
    db.exec("BEGIN IMMEDIATE");
    open = true;
    const project = chosenProject(store, body);
    const now = new Date();
    const files = readFiles(db, body.files, now, project.id);
    const read = reports(files);
    let projectId = project.id;
    let firstId: number | null = null;
    let tasks: Map<string, number[]> | null = null;
    const closed = closedWords(db);
    const replaced = db.prepare("UPDATE records SET superseded_by = ?, valid_until = ? WHERE id = ?");
    for (const file of files) {
      if (file.notes.length === 0) continue;
      projectId ??= store.addProject(project.name, project.life);
      tasks ??= tasksIn(db, projectId, files.map((f) => f.label));
      const added: { text: string; id: number }[] = [];
      const sourceId = store.addSource({ kind: "file", title: file.label, content: file.text });
      for (const note of file.notes) {
        const kind = note.overdue === true && body.overdue === true ? "commitment" as const : kindOf(note, now);
        const words = {
          kind, text: kind === "commitment" ? note.text.replace(/^To do: /, "") : note.text, origin: "said" as const, sourceId, passage: passageOf(file.label, note), projectId, confidential: body.confidential,
        };
        // A task that was ticked, or opened again, takes the place of what it was. Both would stand side by side otherwise.
        // So does one whose day has moved, unless the owner keeps both.
        const was = taskBefore(tasks, file.label, note.text) ?? (note.settled === true || body.keepBoth !== true ? note.moves ?? null : null);
        const item = store.save({ ...words, confidential: body.confidential || closed(note.text) || (was !== null && store.get(was)?.confidential === true) });
        if (was !== null) replaced.run(item.id, item.validFrom, was);
        firstId ??= item.id;
        added.push({ text: note.text, id: item.id });
      }
      // Two lines of one file stand side by side; only another file of the same name can replace them.
      for (const { text, id } of added) addTask(tasks, file.label, text, id);
    }
    db.exec("COMMIT");
    return {
      status: read.notes > 0 ? 201 : 200,
      body: { ...read, projectId, projectName: project.name, firstId },
    };
  } catch (error) {
    if (open) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // The plain reply below still stands.
      }
    }
    if (error instanceof Refused) return { status: error.status, body: { error: error.message } };
    return { status: 500, body: { error: BRING_IN_NOT_SAVED } };
  }
}
