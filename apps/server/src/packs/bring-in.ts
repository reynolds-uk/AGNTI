// Notes brought in from the screen. The words come in the request body; no name in it is ever opened
// as a file. The Markdown is read by the same rules as a folder of notes (from-folder.ts), with its paragraphs as well as its lists.
import type { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { BRING_IN_LIMITS, fileLabel, isNotesFile, kindOf } from "../../../../packages/shared/src/bring-in.ts";
import type { BringInFile, BringInWhy } from "../../../../packages/shared/src/bring-in.ts";
import { projectName } from "../http/input-limits.ts";
import { withoutNull } from "../record/record.ts";
import type { Life, RecordStore } from "../record/record.ts";
import { passageOf, scanNote, tangled } from "./from-folder.ts";

/** Room for the words at their limit, written as JSON. */
export const BRING_IN_MAX_BODY = 12 * 1024 * 1024;
export const BRING_IN_TOO_LARGE = "Those files are too much to bring in at once. Choose fewer and bring in the rest afterwards.";
export const BRING_IN_NOT_SAVED = "The notes could not be saved, so nothing was added.";

type Row = Record<string, unknown>;
type Reply = { status: number; body: object };

class Refused extends Error {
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
  notes: { line: number; text: string; heading: string | null }[];
  report: BringInFile;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const count = (n: number) => n.toLocaleString("en-GB");

function sentFiles(value: unknown): { name: string; text: string }[] {
  if (!Array.isArray(value) || value.length === 0) throw new Refused(400, "Choose at least one file.");
  if (value.length > BRING_IN_LIMITS.files) {
    throw new Refused(413, `Up to ${count(BRING_IN_LIMITS.files)} files come in at a time. Choose fewer and bring in the rest afterwards.`);
  }
  let bytes = 0;
  return value.map((file) => {
    if (!isObject(file) || typeof file.name !== "string" || typeof file.text !== "string"
      || Object.keys(file).length !== 2) {
      throw new Refused(400, "Each file needs its name and its words, and nothing else.");
    }
    bytes += Buffer.byteLength(file.text);
    if (bytes > BRING_IN_LIMITS.bytes) throw new Refused(413, BRING_IN_TOO_LARGE);
    return { name: file.name, text: file.text };
  });
}

const sha = (text: string) => createHash("sha256").update(text).digest("hex");

/**
 * The notes the record already has from files of this name or with exactly these words, taken-back ones
 * aside. A file loaded with the folder command counts too: a pack keeps the fingerprint of a fingerprint.
 */
function wordsFrom(db: DatabaseSync, label: string, hash: string): Set<string> {
  const sources = db.prepare(`
    SELECT id FROM sources
    WHERE (kind = 'file' AND (title = ? OR content_hash = ?)) OR (kind = 'pack' AND content_hash = ?)
  `).all(label, hash, sha(hash)) as Row[];
  if (sources.length === 0) return new Set();
  const rows = db.prepare(
    // A task that was ticked and is open again is new: what took its place says otherwise.
    `SELECT text, kind FROM records WHERE retracted_at IS NULL AND (superseded_by IS NULL OR (kind <> 'commitment' AND text NOT LIKE 'To do: %' AND text NOT LIKE 'Done: %')) AND source_id IN (${sources.map(() => "?").join(", ")})`,
  ).all(...sources.map((row) => Number(row.id))) as Row[];
  return new Set(rows.map((row) => (row.kind === "commitment" ? promised(String(row.text)) : String(row.text))));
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

function readFiles(db: DatabaseSync, value: unknown, now: Date): ReadFile[] {
  // What this request brings in already, under each file name and under each file's own words.
  const brought = new Map<string, string[]>();
  let total = 0;
  return sentFiles(value).map(({ name, text: raw }) => {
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
    const before = wordsFrom(db, label, hash);
    for (const key of keys) for (const words of brought.get(key) ?? []) before.add(words);
    const note = scanNote(text, "note", { paragraphs: true });
    report.leftOut = note.leftOut;
    const notes: ReadFile["notes"] = [];
    for (const item of note.items) {
      const words = item.text.trim();
      if (words === "") continue;
      if (words.length > BRING_IN_LIMITS.noteCharacters) report.tooLong++;
      // A task brought in by an earlier version was kept without the word that says whether it is done.
      else if (before.has(words) || before.has(words.replace(/^(?:To do|Done): /, "")) || (!words.startsWith("Done: ") && before.has(promised(words)))) report.already++;
      else notes.push({ line: item.line, text: words, heading: item.heading });
    }
    // Added after the file is read: the same words twice in one file are two notes, as they were written.
    for (const key of keys) brought.set(key, [...(brought.get(key) ?? []), ...notes.map((item) => item.text)]);
    if (notes.length === 0 && report.already > 0 && report.tooLong === 0) return whole("same");
    report.notes = notes.length;
    const promises = notes.filter((item) => kindOf(item, now) === "commitment").length;
    if (promises > 0) report.promises = promises;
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

/** What would come in, file by file. Nothing is saved. */
export function checkNotes(store: RecordStore, body: Record<string, unknown>): Reply {
  try {
    return { status: 200, body: reports(readFiles(store.db, body.files, new Date())) };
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
    db.exec("BEGIN IMMEDIATE");
    open = true;
    const project = chosenProject(store, body);
    const now = new Date();
    const files = readFiles(db, body.files, now);
    const read = reports(files);
    let projectId = project.id;
    let firstId: number | null = null;
    let tasks: Map<string, number[]> | null = null;
    const replaced = db.prepare("UPDATE records SET superseded_by = ?, valid_until = ? WHERE id = ?");
    for (const file of files) {
      if (file.notes.length === 0) continue;
      projectId ??= store.addProject(project.name, project.life);
      tasks ??= tasksIn(db, projectId, files.map((f) => f.label));
      const added: { text: string; id: number }[] = [];
      const sourceId = store.addSource({ kind: "file", title: file.label, content: file.text });
      for (const note of file.notes) {
        const kind = kindOf(note, now);
        const words = {
          kind, text: kind === "commitment" ? note.text.replace(/^To do: /, "") : note.text, origin: "said" as const, sourceId, passage: passageOf(file.label, note), projectId, confidential: body.confidential,
        };
        // A task that was ticked, or opened again, takes the place of what it was. Both would stand side by side otherwise.
        const was = taskBefore(tasks, file.label, note.text);
        const item = store.save({ ...words, confidential: body.confidential || (was !== null && store.get(was)?.confidential === true) });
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
