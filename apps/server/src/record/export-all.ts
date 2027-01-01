// Writes the whole record out as plain files: one Markdown page per project and one
// for items in no project by default, or one folder per project holding one note per
// item with `--as notes`, plus record.json with every item and every field.
// Reads the record only and never changes it. Opens no network connection.
import {
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Item, RecordStore } from "./record.ts";
import { SETTINGS, settingByName } from "../settings/registry.ts";
import { Conversations, restingOn, titleOf } from "../chat/conversations.ts";
import { RECORDED } from "../chat/second.ts";
import { clockOf, lengthWords } from "../../../../packages/shared/src/recording.ts";

export const EXPORT_FORMAT = 1;
/** The folder the pictures of Chat are written in. */
const CHAT_PICTURES = "conversation-pictures";

export interface ExportAllOptions {
  includeConfidential?: boolean;
  /** `record` is the default (one Markdown page per project); `notes` writes one note per item. */
  as?: "record" | "notes";
}

export interface ExportAllResult {
  folder: string;
  files: string[];
  items: number;
  confidentialLeftOut: number;
  format: number;
  schema: number;
}

type Row = Record<string, unknown>;

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const MAX_STEM_BYTES = 200;
const NOTE_HEAD_BYTES = 100;
const NOTE_WORDS = 5;
const RESERVED_STEM = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/** The day of a moment in plain words, on this computer's clock. A day without a time is that day everywhere. */
export function plainDate(iso: string | null): string {
  if (iso === null || iso === "") return "unknown date";
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `the ${ordinal(date.getDate())} of ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

function truncateUtf8(text: string, maxBytes: number): string {
  let out = "";
  let bytes = 0;
  for (const ch of text) {
    const size = Buffer.byteLength(ch, "utf8");
    if (bytes + size > maxBytes) break;
    out += ch;
    bytes += size;
  }
  return out;
}

/** A project name turned into a safe file name stem on every common filesystem. */
export function safeFileStem(name: string): string {
  let stem = "";
  for (const ch of String(name ?? "")) {
    stem += /[\p{L}\p{N} ._-]/u.test(ch) ? ch : "-";
  }
  stem = stem.replace(/^[.\s]+/, "").replace(/[.\s]+$/, "");
  stem = truncateUtf8(stem, MAX_STEM_BYTES).replace(/[.\s]+$/, "");
  if (stem === "") stem = "project";
  const base = stem.split(".")[0].replace(/[.\s]+$/u, "");
  if (RESERVED_STEM.test(base)) {
    const head = truncateUtf8(stem, MAX_STEM_BYTES - 1).replace(/[.\s]+$/, "");
    stem = `_${head}`;
  }
  return stem === "" ? "project" : stem;
}

/** The first words of an item's text, made safe and short, before its id is added. */
export function noteStem(text: string, id: number): string {
  const words = String(text ?? "").trim().split(/\s+/u).slice(0, NOTE_WORDS).join(" ");
  let clean = "";
  for (const ch of words) {
    clean += /[\p{L}\p{N} ._-]/u.test(ch) ? ch : " ";
  }
  const head = clean.trim().replace(/[.\s]+/gu, "-").replace(/-+/gu, "-").replace(/^-|-$/gu, "");
  return `${truncateUtf8(head, NOTE_HEAD_BYTES).replace(/-+$/u, "") || "item"}-${id}`;
}

const YAML_PLAIN_UNSAFE =
  /[:#\[\]{},&*!|>'"%@`\\\r\n\t]|(?:^\s)|(?:\s$)|^---$|^\.\.\.$|^-[ \t]|^\?[ \t]|^(?:true|false|null|~|yes|no|on|off)$|^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/i;
const YAML_PLAIN_SAFE = /^[\p{L}][\p{L}\p{N} ._/-]*$/u;
const YAML_ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const YAML_ESCAPE = /[\u007f-\u009f\u2028\u2029]/g;

function yamlQuote(text: string): string {
  return JSON.stringify(text).replace(
    YAML_ESCAPE,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/** A string as a plain YAML scalar, or double-quoted when plain would be ambiguous. */
function yamlScalar(value: string): string {
  const text = String(value ?? "");
  if (
    text === ""
    || text.trim() !== text
    || !YAML_PLAIN_SAFE.test(text)
    || YAML_PLAIN_UNSAFE.test(text)
  ) {
    return yamlQuote(text);
  }
  return text;
}

/** An ISO date stays plain; anything else is quoted so the front matter stays valid. */
function yamlDate(value: string): string {
  const text = String(value ?? "");
  return YAML_ISO_DATE.test(text) ? text : yamlScalar(text);
}

function nameKey(stem: string): string {
  return stem.normalize("NFC").toLowerCase();
}

function uniqueStem(base: string, id: number, used: Set<string>): string {
  if (!used.has(nameKey(base))) {
    used.add(nameKey(base));
    return base;
  }
  for (let n = 1; ; n++) {
    const tag = n === 1 ? `-${id}` : `-${id}-${n}`;
    const room = MAX_STEM_BYTES - Buffer.byteLength(tag, "utf8");
    const head = truncateUtf8(base, room).replace(/[.\s]+$/, "") || "project";
    const next = `${head}${tag}`;
    if (!used.has(nameKey(next))) {
      used.add(nameKey(next));
      return next;
    }
  }
}

function isDatabase(value: unknown): value is DatabaseSync {
  return value !== null
    && typeof value === "object"
    && typeof (value as { prepare?: unknown }).prepare === "function";
}

function recordDatabase(store: RecordStore | DatabaseSync | unknown): DatabaseSync {
  try {
    if (isDatabase(store)) return store;
    if (store !== null && typeof store === "object" && "db" in store) {
      const db = (store as { db?: unknown }).db;
      if (isDatabase(db)) return db;
    }
  } catch {
    throw new Error("The record is not open.");
  }
  throw new Error("The record is not open.");
}

type DbControl = {
  exec: (sql: string) => void;
  isTransaction?: boolean;
};

function dbControl(db: DatabaseSync): DbControl | null {
  try {
    const candidate = db as unknown as { exec?: unknown; isTransaction?: unknown };
    return typeof candidate.exec === "function" ? candidate as unknown as DbControl : null;
  } catch {
    return null;
  }
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function safeText(value: unknown, fallback = ""): string {
  const text = nullableText(value);
  return text === null ? fallback : text;
}

function safeNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "bigint") {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }
  return fallback;
}

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const number = safeNumber(value, Number.NaN);
  return Number.isNaN(number) ? null : number;
}

function rowToItem(r: Row): Item {
  if (r === null || typeof r !== "object") throw new Error("The record row is not readable.");
  const kind = (safeText(r.kind) || "note") as Item["kind"];
  const origin = (safeText(r.origin) || "said") as Item["origin"];
  const sourceKind = (safeText(r.source_kind) || "conversation") as Item["source"]["kind"];
  return {
    id: safeNumber(r.id),
    projectId: nullableNumber(r.project_id),
    kind,
    text: safeText(r.text),
    origin,
    passage: nullableText(r.passage),
    eventDate: nullableText(r.event_date),
    validFrom: safeText(r.valid_from),
    validUntil: nullableText(r.valid_until),
    lastChecked: nullableText(r.last_checked),
    importedAt: safeText(r.imported_at),
    supersededBy: nullableNumber(r.superseded_by),
    confidential: safeNumber(r.confidential) === 1,
    retractedAt: nullableText(r.retracted_at),
    source: {
      id: safeNumber(r.source_id),
      kind: sourceKind,
      title: nullableText(r.source_title) ?? "",
      locator: nullableText(r.source_locator),
      contentHash: nullableText(r.source_hash),
      sourceDate: nullableText(r.source_date),
      importedAt: safeText(r.source_imported_at),
    },
  };
}

const SELECT_ITEMS = `
  SELECT r.id AS id, r.project_id AS project_id, r.kind AS kind, r.text AS text,
         r.origin AS origin, r.passage AS passage, r.event_date AS event_date,
         r.valid_from AS valid_from, r.valid_until AS valid_until,
         r.last_checked AS last_checked, r.imported_at AS imported_at,
         r.superseded_by AS superseded_by, r.confidential AS confidential,
         r.retracted_at AS retracted_at,
         s.id AS source_id, s.kind AS source_kind, s.title AS source_title,
         s.locator AS source_locator, s.content_hash AS source_hash,
         s.source_date AS source_date, s.imported_at AS source_imported_at
  FROM records r JOIN sources s ON s.id = r.source_id`;

interface ProjectRow {
  id: number;
  name: string;
  life: string;
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function clip(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? `${chars.slice(0, max).join("")}...` : value;
}

function renderItem(item: Item, byId: Map<number, Item>): string {
  const said = oneLine(plainDate(item.eventDate ?? item.validFrom));
  const superseded = item.supersededBy !== null;
  const undone = item.retractedAt !== null;
  const status = superseded && undone
    ? `superseded by item ${item.supersededBy} and undone`
    : superseded
      ? `superseded by item ${item.supersededBy}`
      : undone
        ? "undone"
        : "current";
  const kind = oneLine(item.kind);
  const origin = oneLine(item.origin);
  const sourceKind = oneLine(item.source.kind);
  const lines: string[] = [];
  lines.push(`## ${kind} — said ${said} — ${oneLine(item.source.title)} — ${status}`);
  lines.push("");
  lines.push(`Kind: ${kind}`);
  lines.push(`Said: ${said}`);
  const locator = item.source.locator ? `, ${oneLine(item.source.locator)}` : "";
  lines.push(`Source: ${oneLine(item.source.title)} (${sourceKind}, #${item.source.id}${locator})`);
  lines.push(`Origin: ${origin}`);

  if (!superseded && !undone) lines.push("Status: current");
  if (superseded) {
    lines.push("Status: superseded");
    const next = byId.get(item.supersededBy as number);
    const what = next ? ` (${oneLine(next.kind)}: ${clip(oneLine(next.text), 80)})` : "";
    lines.push(`Superseded by: item ${item.supersededBy}${what}`);
  }
  if (undone) {
    lines.push("Status: undone");
    lines.push(`Undone: ${oneLine(plainDate(item.retractedAt))}`);
  }
  if (item.passage !== null) lines.push(`Passage: ${oneLine(item.passage)}`);
  lines.push("");
  const textLines = item.text.split(/\r\n|[\r\n\u0085\u2028\u2029]/);
  if (superseded || undone) {
    // Not current: keep the text readable but out of the pack's list items.
    for (const line of textLines) lines.push(`> ${line}`);
  } else {
    // Current: one pack list item, with continuation lines indented two spaces.
    lines.push(`- ${textLines[0] ?? ""}`);
    for (let i = 1; i < textLines.length; i++) lines.push(`  ${textLines[i]}`);
  }
  return lines.join("\n");
}

function renderProject(project: ProjectRow, items: Item[], byId: Map<number, Item>): string {
  const lines = [
    `# ${oneLine(project.name)}`,
    "",
    `Life: ${oneLine(project.life)}`,
    `Items: ${items.length}`,
    "",
  ];
  if (items.length === 0) {
    lines.push("No items in this project.");
    return lines.join("\n") + "\n";
  }
  lines.push(items.map((item) => renderItem(item, byId)).join("\n\n"));
  return lines.join("\n") + "\n";
}

function renderLoose(items: Item[], byId: Map<number, Item>): string {
  const lines = ["# No project", "", `Items: ${items.length}`, ""];
  if (items.length === 0) {
    lines.push("No items without a project.");
    return lines.join("\n") + "\n";
  }
  lines.push(items.map((item) => renderItem(item, byId)).join("\n\n"));
  return lines.join("\n") + "\n";
}

export interface Output {
  path: string;
  content: string | Buffer;
}

interface NotesLayout {
  outputs: Output[];
  folders: string[];
}

function renderNote(
  item: Item,
  projectName: string,
  noteNames: Map<number, string>,
  previousOf: Map<number, number[]>,
): string {
  const said = item.eventDate ?? item.validFrom;
  const status = item.supersededBy !== null
    ? "superseded"
    : item.retractedAt !== null
      ? "undone"
      : "current";
  const lines = [
    "---",
    `kind: ${yamlScalar(item.kind)}`,
    `said: ${yamlDate(said)}`,
    `project: ${yamlScalar(projectName)}`,
    `source: ${yamlScalar(item.source.title)}`,
    `status: ${status}`,
    `agnti-id: ${item.id}`,
    "---",
    item.text,
  ];
  const links: string[] = [];
  if (item.supersededBy !== null) {
    const next = noteNames.get(item.supersededBy);
    if (next) links.push(`Superseded by [[${next}.md]]`);
  }
  for (const prevId of previousOf.get(item.id) ?? []) {
    const prev = noteNames.get(prevId);
    if (prev) links.push(`Supersedes [[${prev}.md]]`);
  }
  if (links.length > 0) lines.push("", links.join("\n"));
  return lines.join("\n");
}

/** One folder per project (plus no-project), with one Markdown note per item. */
function notesLayout(
  projects: ProjectRow[],
  groups: Map<number | null, Item[]>,
): NotesLayout {
  const used = new Set<string>([
    nameKey("no-project"),
    nameKey("record.json"),
    nameKey("settings.json"),
    nameKey("conversations.md"),
    nameKey("conversations.json"),
    nameKey(CHAT_PICTURES),
  ]);
  const folderNames = new Map<number | null, string>();
  for (const project of projects) {
    folderNames.set(project.id, uniqueStem(safeFileStem(project.name), project.id, used));
  }
  folderNames.set(null, "no-project");

  const noteNames = new Map<number, string>();
  const previousOf = new Map<number, number[]>();
  for (const items of groups.values()) {
    const usedNotes = new Set<string>();
    for (const item of items) {
      noteNames.set(item.id, uniqueStem(noteStem(item.text, item.id), item.id, usedNotes));
      if (item.supersededBy !== null) {
        const list = previousOf.get(item.supersededBy) ?? [];
        list.push(item.id);
        previousOf.set(item.supersededBy, list);
      }
    }
  }

  const folders: string[] = [];
  const outputs: Output[] = [];
  const keys: (number | null)[] = [...projects.map((p) => p.id), null];
  for (const key of keys) {
    const folder = folderNames.get(key)!;
    folders.push(folder);
    const projectName = key === null ? "no-project" : projects.find((p) => p.id === key)!.name;
    for (const item of groups.get(key) ?? []) {
      outputs.push({
        path: `${folder}/${noteNames.get(item.id)!}.md`,
        content: renderNote(item, projectName, noteNames, previousOf),
      });
    }
  }
  return { outputs, folders };
}

function requireTarget(dir: unknown): string {
  if (typeof dir !== "string" || dir.trim() === "") {
    throw new Error("The export folder must be a folder path.");
  }
  if (dir.includes("\0")) throw new Error("The export folder path is not valid.");
  return resolve(dir);
}

function insideRepository(folder: string): boolean {
  let current = folder;
  for (;;) {
    try {
      lstatSync(join(current, ".git"));
      return true;
    } catch {
      // No .git here, or this folder cannot be read; checkTarget reports that.
    }
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

function checkTarget(folder: string): boolean {
  let info;
  try {
    info = lstatSync(folder);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "ENOENT" || code === "ENOTDIR") return false;
    throw new Error("The export folder cannot be read.");
  }
  if (info.isSymbolicLink()) throw new Error("The export folder is a symbolic link.");
  if (!info.isDirectory()) throw new Error("The export folder is not a folder.");
  let entries: string[];
  try {
    entries = readdirSync(folder);
  } catch {
    throw new Error("The export folder cannot be read.");
  }
  if (entries.length > 0) throw new Error("The export folder is not empty.");
  return true;
}

let partNumber = 0;

function writeNewOutput(folder: string, relative: string, content: string | Buffer): void {
  const part = join(folder, `.agnti-part-${++partNumber}`);
  try {
    writeFileSync(part, content, {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx",
    });
    linkSync(part, join(folder, relative));
  } finally {
    try {
      unlinkSync(part);
    } catch {
      // The part was never made, or has already been linked and removed.
    }
  }
}

/** What went with a question. A picture is written as a file of its own, and named here. */
/** A record made before recordings were kept has no place for them. */
const holdsRecordings = (db: DatabaseSync): boolean => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'recordings'").get() !== undefined;
/** The recordings, with their words: the sound is in no export. */
function readRecordings(db: DatabaseSync, includeConfidential: boolean): { all: ExportedRecording[]; leftOut: number } {
  if (!holdsRecordings(db)) return { all: [], leftOut: 0 };
  const rows = db.prepare(`SELECT r.*, p.name AS project FROM recordings r LEFT JOIN projects p ON p.id = r.project_id ORDER BY r.begun_at ASC, r.id ASC`).all() as Row[];
  const open = rows.filter((r) => includeConfidential || safeNumber(r.confidential) === 0);
  const list = (v: unknown): Record<string, unknown>[] => { try { const all: unknown = JSON.parse(safeText(v)); return Array.isArray(all) ? all as Record<string, unknown>[] : []; } catch { return []; } };
  return { leftOut: rows.length - open.length, all: open.map((r) => ({
    id: safeText(r.id), title: safeText(r.title), project: r.project === null ? null : safeText(r.project), recordedAt: safeText(r.begun_at), seconds: Math.round(Number(r.seconds)), language: safeText(r.language), confidential: safeNumber(r.confidential) === 1,
    cameOfIt: list(r.outcomes).map((o) => ({ kind: safeText(o.part), text: safeText(o.text), kept: o.item !== null })), said: list(r.paragraphs).map((x) => ({ at: Number(x.at), text: safeText(x.text) })),
  })) };
}
interface ExportedRecording { id: string; title: string; project: string | null; recordedAt: string; seconds: number; language: string; confidential: boolean; cameOfIt: { kind: string; text: string; kept: boolean }[]; said: { at: number; text: string }[] }
const PART_NAMES: Record<string, string> = { about: "About", decided: "Decided", promised: "Promised", open: "Still open" };
function renderRecordings(all: ExportedRecording[]): string {
  return all.map((r) => [`# ${oneLine(r.title)}`, `Recorded ${plainDate(r.recordedAt)}, ${lengthWords(r.seconds)}${r.project === null ? "" : `, in ${oneLine(r.project)}`}${r.confidential ? ", confidential" : ""}`,
    ...(r.cameOfIt.length === 0 ? [] : [r.cameOfIt.map((o) => `- ${PART_NAMES[o.kind] ?? "About"}: ${oneLine(o.text)}`).join("\n")]),
    ...r.said.map((p) => `${clockOf(p.at)} ${oneLine(p.text)}`)].join("\n\n")).join("\n\n");
}

interface ExportedFile { name: string; words?: string; picture?: string }
interface ExportedTurn { at: string; asked: string; files?: ExportedFile[]; answer: string; answeredBy: string; fromTheWeb?: true; fromTheCode?: true; /** The question before it, put to another AI. */ secondOpinion?: true; ended: string }
interface ExportedChat { id: string; title: string; startedAt: string; turns: ExportedTurn[] }

/** The conversations in Chat. A turn that rests on an item that is confidential now is left out, as the item is, with those that read it. */
function readChats(db: DatabaseSync, includeConfidential: boolean): { chats: ExportedChat[]; leftOut: number; pictures: { path: string; data: Buffer }[] } {
  const items = new Map((db.prepare("SELECT id, superseded_by, confidential FROM records").all() as Row[])
    .map((r) => [safeNumber(r.id), { next: nullableNumber(r.superseded_by), confidential: safeNumber(r.confidential) === 1 }]));
  const hidden = (id: number): boolean => {
    for (let at: number | null = id, i = 0; at !== null && i < 1_000; i++) {
      const item = items.get(at);
      if (!item) return false;
      if (item.confidential) return true;
      at = item.next;
    }
    return false;
  };
  const kept = new Conversations(db);
  const chats: ExportedChat[] = [];
  const pictures: { path: string; data: Buffer }[] = [];
  const filesOf = (turnId: number): ExportedFile[] => kept.filesOf(turnId).map((f, i) => {
    if (f.type === "text") return { name: f.name, words: f.words };
    const path = `${CHAT_PICTURES}/${turnId}-${i + 1}.${f.type === "image/jpeg" ? "jpg" : f.type.slice(6)}`;
    pictures.push({ path, data: f.picture });
    return { name: f.name, picture: path };
  });
  // What was told of a recording that is confidential now goes as the recording does.
  // Of one that was deleted nobody can tell any more whether it was, so it counts as if.
  const open = new Set(!holdsRecordings(db) ? [] : (db.prepare("SELECT id FROM recordings WHERE confidential = 0").all() as Row[]).map((r) => `${RECORDED}${safeText(r.id)}`));
  let leftOut = 0;
  for (const r of db.prepare("SELECT id, title, created_at FROM chats ORDER BY created_at ASC, id ASC").all() as Row[]) {
    const all = kept.turns(safeText(r.id));
    const out = includeConfidential ? new Set<number>() : restingOn(all, hidden);
    if (!includeConfidential) for (const t of all) if (t.calendars.some((c) => c.startsWith(RECORDED) && !open.has(c))) out.add(t.id);
    leftOut += out.size;
    const turns = all.filter((t) => !out.has(t.id));
    if (turns.length === 0) continue;
    const title = safeText(r.title);
    chats.push({
      id: safeText(r.id),
      // A conversation is named by a question. When that question is left out, so is the name.
      title: all.some((t) => out.has(t.id) && titleOf(t.asked) === title) ? "A conversation" : title,
      startedAt: safeText(r.created_at),
      turns: turns.map((t) => ({ at: t.askedAt, asked: t.asked, ...(t.files.length > 0 ? { files: filesOf(t.id) } : {}), answer: t.answer, answeredBy: t.by.name || "Local AI", ...(t.by.web ? { fromTheWeb: true as const } : {}), ...(t.by.code ? { fromTheCode: true as const } : {}), ...(!turns.some((f) => f.id === t.also) ? {} : { secondOpinion: true as const }), ended: t.state })),
    });
  }
  return { chats, leftOut, pictures };
}

function renderChats(chats: ExportedChat[]): string {
  const quoted = (text: string): string => text.split("\n").map((line) => (line === "" ? ">" : `> ${line}`)).join("\n");
  return chats.map((chat) => [`# ${oneLine(chat.title)}`, `Started ${plainDate(chat.startedAt)}`,
    ...chat.turns.flatMap((t) => [t.secondOpinion ? "The same question, put to another AI:" : quoted(t.asked), ...(t.secondOpinion ? [] : t.files ?? []).map((f) => (f.picture === undefined ? `With the file: ${oneLine(f.name)} (its words are in conversations.json)` : `With the picture: ${oneLine(f.name)} (${f.picture})`)), `${t.answeredBy}${t.fromTheWeb ? ", from the web" : t.fromTheCode ? ", from the code" : ""}, ${plainDate(t.at)}:`, t.answer === "" ? "(no answer)" : t.answer])].join("\n\n")).join("\n\n---\n\n") + "\n";
}

/** All that is taken out, before it is written anywhere. */
export interface Everything {
  outputs: Output[];
  folders: string[];
  items: number;
  chats: number;
  confidentialLeftOut: number;
  schema: number;
}

function shapeOf(opts: ExportAllOptions): "record" | "notes" {
  const as = opts?.as ?? "record";
  if (as !== "record" && as !== "notes") throw new Error("The export shape must be record or notes.");
  return as;
}

/** Reads the whole record in one go, as it was at one moment. The folder and the .zip file are both written from this. */
export function everything(store: RecordStore | DatabaseSync, opts: ExportAllOptions = {}): Everything {
  const includeConfidential = opts?.includeConfidential === true;
  const as = shapeOf(opts);

  const db = recordDatabase(store);
  let projects: ProjectRow[];
  let items: Item[];
  let confidentialLeftOut: number;
  let schema: number;
  let changedSettings: Array<{ name: string; value: string; changedAt: string }> = [];
  let spoken: ReturnType<typeof readRecordings> = { all: [], leftOut: 0 };
  let talk: ReturnType<typeof readChats> = { chats: [], leftOut: 0, pictures: [] };
  const control = dbControl(db);
  let inRead = false;
  try {
    if (control && control.isTransaction === false) {
      control.exec("BEGIN DEFERRED");
      inRead = true;
    }
    const schemaRow = db.prepare("PRAGMA user_version").get() as Row | undefined;
    schema = safeNumber(schemaRow?.user_version);
    projects = (db.prepare("SELECT id, name, life FROM projects ORDER BY id ASC").all() as Row[])
      .map((row) => {
        if (row === null || typeof row !== "object") {
          throw new Error("The project row is not readable.");
        }
        return {
          id: safeNumber(row.id),
          name: safeText(row.name),
          life: safeText(row.life) || "work",
        };
      });
    const where = includeConfidential ? "" : " WHERE r.confidential = 0";
    items = (db.prepare(`${SELECT_ITEMS}${where} ORDER BY r.id ASC`).all() as Row[])
      .map(rowToItem);
    if (includeConfidential) {
      confidentialLeftOut = 0;
    } else {
      const countRow = db.prepare("SELECT COUNT(*) AS n FROM records WHERE confidential = 1").get() as Row | undefined;
      confidentialLeftOut = safeNumber(countRow?.n);
    }
    try {
      const rows = db.prepare(
        "SELECT name, value, changed_at FROM settings ORDER BY name ASC",
      ).all() as Row[];
      changedSettings = [];
      for (const row of rows) {
        if (row === null || typeof row !== "object") continue;
        const name = safeText(row.name);
        if (settingByName(name)?.secret === true) continue;
        changedSettings.push({
          name,
          value: safeText(row.value),
          changedAt: safeText(row.changed_at),
        });
      }
    } catch {
      // A record made before the settings table has no settings kept in the app.
      changedSettings = [];
    }
    try {
      talk = readChats(db, includeConfidential);
      spoken = readRecordings(db, includeConfidential);
    } catch {
      // A record made before conversations were kept has none.
    }
    if (inRead) {
      control!.exec("COMMIT");
      inRead = false;
    }
  } catch {
    if (inRead) {
      try {
        control!.exec("ROLLBACK");
      } catch {
        // The read has already failed.
      }
    }
    throw new Error("The record could not be read.");
  }

  const byId = new Map(items.map((item) => [item.id, item]));
  const groups = new Map<number | null, Item[]>();
  groups.set(null, []);
  for (const project of projects) groups.set(project.id, []);
  for (const item of items) {
    const key = item.projectId !== null && groups.has(item.projectId) ? item.projectId : null;
    groups.get(key)!.push(item);
  }

  let outputs: Output[];
  let subfolders: string[] = [];
  if (as === "notes") {
    const layout = notesLayout(projects, groups);
    outputs = layout.outputs;
    subfolders = layout.folders;
  } else {
    const used = new Set<string>([nameKey("no-project"), nameKey("conversations")]);
    outputs = [];
    for (const project of projects) {
      const stem = uniqueStem(safeFileStem(project.name), project.id, used);
      outputs.push({
        path: `${stem}.md`,
        content: renderProject(project, groups.get(project.id) ?? [], byId),
      });
    }
    outputs.push({ path: "no-project.md", content: renderLoose(groups.get(null) ?? [], byId) });
  }
  outputs.push({
    path: "record.json",
    content: `${JSON.stringify({ format: EXPORT_FORMAT, schema, items }, null, 2)}\n`,
  });
  outputs.push({
    path: "settings.json",
    content: `${JSON.stringify({
      changed: changedSettings,
      registry: SETTINGS.filter((setting) => !setting.secret).map((setting) => ({
        name: setting.name,
        group: setting.group,
        default: setting.default,
      })),
    }, null, 2)}\n`,
  });

  if (spoken.all.length > 0) {
    outputs.push({ path: "recordings.md", content: renderRecordings(spoken.all) });
    outputs.push({ path: "recordings.json", content: `${JSON.stringify({ format: EXPORT_FORMAT, recordings: spoken.all, leftOut: spoken.leftOut }, null, 2)}\n` });
  }
  if (talk.chats.length > 0) {
    outputs.push({ path: "conversations.md", content: renderChats(talk.chats) });
    outputs.push({ path: "conversations.json", content: `${JSON.stringify({ format: EXPORT_FORMAT, conversations: talk.chats, turnsLeftOut: talk.leftOut }, null, 2)}\n` });
    if (talk.pictures.length > 0) subfolders = [...subfolders, CHAT_PICTURES];
    for (const p of talk.pictures) outputs.push({ path: p.path, content: p.data });
  }

  return { outputs, folders: subfolders, items: items.length, chats: talk.chats.length, confidentialLeftOut, schema };
}

export function exportAll(
  store: RecordStore | DatabaseSync,
  dir: string,
  opts: ExportAllOptions = {},
): ExportAllResult {
  shapeOf(opts);
  const folder = requireTarget(dir);
  if (insideRepository(folder)) {
    throw new Error("The export folder is inside a repository.");
  }
  const existed = checkTarget(folder);
  const { outputs, folders, items, confidentialLeftOut, schema } = everything(store, opts);

  let created = false;
  if (!existed) {
    try {
      created = mkdirSync(folder, { recursive: true, mode: 0o700 }) !== undefined;
    } catch {
      throw new Error("The export folder cannot be written.");
    }
  }

  const written: string[] = [];
  const madeFolders: string[] = [];
  try {
    for (const name of folders) {
      mkdirSync(join(folder, name), { mode: 0o700 });
      madeFolders.push(name);
    }
    for (const output of outputs) {
      writeNewOutput(folder, output.path, output.content);
      written.push(output.path);
    }
  } catch (error) {
    for (const path of written) {
      try {
        unlinkSync(join(folder, path));
      } catch {
        // Leave anything that cannot be removed for the owner to see.
      }
    }
    for (const name of madeFolders.reverse()) {
      try {
        rmSync(join(folder, name), { recursive: true, force: true });
      } catch {
        // Nothing more can be done without hiding the original error.
      }
    }
    if (created) {
      try {
        rmSync(folder, { recursive: true, force: true });
      } catch {
        // Nothing more can be done without hiding the original error.
      }
    }
    if ((error as { code?: string }).code === "EEXIST") {
      throw new Error("The export folder is not empty.");
    }
    throw new Error("The export folder cannot be written.");
  }

  return {
    folder,
    files: outputs.map((output) => output.path),
    items,
    confidentialLeftOut,
    format: EXPORT_FORMAT,
    schema,
  };
}
