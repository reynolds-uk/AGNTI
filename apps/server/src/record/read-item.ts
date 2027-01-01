// One item of the record read whole: its fields, where it came from, its
// project and the items either side of a replacement.
import type { DatabaseSync } from "node:sqlite";
import type { Item, Kind, Life, Source, RecordStore } from "./record.ts";
import { promiseState } from "./promise-actions.ts";

export interface ReadItemProject {
  id: number;
  name: string;
  life: Life;
}

export interface ReadItemRef {
  id: number;
  kind: Kind;
  text: string;
  importedAt: string;
}

export interface ReadItemItem extends Item {
  /** A short plain title taken from the first line of the text. */
  title: string;
  project: ReadItemProject | null;
  /** The older item this one replaced, when there is one. */
  supersedes: ReadItemRef | null;
  /** The newer item that replaced this one, when there is one. */
  replacedBy: ReadItemRef | null;
}

export interface ReadItem {
  item: ReadItemItem;
  /** A short plain title taken from the first line of the text. */
  title: string;
  project: ReadItemProject | null;
  source: Source;
  /** The older item this one replaced, when there is one. */
  supersedes: ReadItemRef | null;
  /** The newer item that replaced this one, when there is one. */
  supersededBy: ReadItemRef | null;
  /** For a promise that still stands: whether it was kept, and its day. */
  promise: { done: boolean; due: string | null } | null;
}

type Row = Record<string, unknown>;

function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function titleFrom(text: string): string {
  const line = text.split(/\r?\n/).map((part) => part.trim()).find((part) => part.length > 0) ?? "";
  const clean = line.replace(/\s+/g, " ");
  if (clean.length <= 120) return clean;
  return `${clean.slice(0, 117).trimEnd()}…`;
}

function fromRow(row: Row): Item {
  return {
    id: Number(row.id),
    projectId: row.project_id == null ? null : Number(row.project_id),
    kind: row.kind as Kind,
    text: String(row.text),
    origin: row.origin as Item["origin"],
    passage: (row.passage as string | null) ?? null,
    eventDate: (row.event_date as string | null) ?? null,
    validFrom: String(row.valid_from),
    validUntil: (row.valid_until as string | null) ?? null,
    lastChecked: (row.last_checked as string | null) ?? null,
    importedAt: String(row.imported_at),
    supersededBy: row.superseded_by == null ? null : Number(row.superseded_by),
    confidential: Number(row.confidential) === 1,
    retractedAt: (row.retracted_at as string | null) ?? null,
    source: {
      id: Number(row.s_id),
      kind: row.s_kind as Source["kind"],
      title: String(row.s_title),
      locator: (row.s_locator as string | null) ?? null,
      contentHash: (row.s_hash as string | null) ?? null,
      sourceDate: (row.s_date as string | null) ?? null,
      importedAt: String(row.s_imported),
    },
  };
}

const SELECT_ONE = `
  SELECT r.*, s.id AS s_id, s.kind AS s_kind, s.title AS s_title, s.locator AS s_locator,
         s.content_hash AS s_hash, s.source_date AS s_date, s.imported_at AS s_imported
  FROM records r JOIN sources s ON s.id = r.source_id
  WHERE r.id = ?`;

function itemOf(source: DatabaseSync | RecordStore, id: number): { db: DatabaseSync; item: Item | null } {
  const maybeStore = source as Partial<RecordStore>;
  if (maybeStore && typeof maybeStore.get === "function" && maybeStore.db) {
    return { db: maybeStore.db, item: maybeStore.get(id) ?? null };
  }
  const db = source as DatabaseSync;
  const row = db.prepare(SELECT_ONE).get(id) as Row | undefined;
  return { db, item: row ? fromRow(row) : null };
}

function projectOf(db: DatabaseSync, projectId: number | null): ReadItemProject | null {
  if (projectId === null || !isId(projectId)) return null;
  const row = db.prepare("SELECT id, name, life FROM projects WHERE id = ?").get(projectId) as Row | undefined;
  if (!row) return null;
  return {
    id: Number(row.id),
    name: String(row.name),
    life: row.life === "personal" ? "personal" : "work",
  };
}

function refOf(db: DatabaseSync, id: number | null): ReadItemRef | null {
  if (id === null || !isId(id)) return null;
  const row = db
    .prepare("SELECT id, kind, text, imported_at FROM records WHERE id = ?")
    .get(id) as Row | undefined;
  if (!row) return null;
  return {
    id: Number(row.id),
    kind: row.kind as Kind,
    text: String(row.text),
    importedAt: String(row.imported_at),
  };
}

/** The older item directly replaced by this one, if any. */
function previousOf(db: DatabaseSync, id: number): ReadItemRef | null {
  const row = db
    .prepare("SELECT id FROM records WHERE superseded_by = ? ORDER BY id DESC LIMIT 1")
    .get(id) as Row | undefined;
  if (!row) return null;
  return refOf(db, Number(row.id));
}

/** Reads one item whole, or null when no item has that number. */
export function readItem(source: DatabaseSync | RecordStore, id: number): ReadItem | null {
  if (!isId(id)) return null;
  const { db, item } = itemOf(source, id);
  if (item === null) return null;
  const project = projectOf(db, item.projectId);
  const supersedes = previousOf(db, item.id);
  const supersededBy = item.supersededBy === null ? null : refOf(db, item.supersededBy);
  const title = titleFrom(item.text);
  const fullItem: ReadItemItem = {
    ...item,
    title,
    project,
    supersedes,
    replacedBy: supersededBy,
  };
  return {
    item: fullItem,
    title,
    project,
    source: item.source,
    supersedes,
    supersededBy,
    promise: item.kind !== "commitment" || item.supersededBy !== null || item.retractedAt !== null ? null : promiseState(db, item),
  };
}
