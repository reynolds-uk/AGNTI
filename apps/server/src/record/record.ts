// The record: what the owner knows, decided and promised, each with its source.
// Plain software. No model is involved in saving or finding.
import { questionWords } from "../chat/question-words.ts";
import { DatabaseSync } from "node:sqlite";
import type { StatementSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { LOOKUPS, MIGRATIONS } from "./schema.ts";

export type Kind = "fact" | "decision" | "commitment" | "note";
export type Origin = "said" | "inferred" | "checked";
export type SourceKind = "conversation" | "file" | "web" | "pack" | "job" | "person";
export type Life = "work" | "personal";

export interface SourceInput {
  kind: SourceKind;
  title: string;
  locator?: string;
  /** The source's content, to fingerprint. It is not stored. */
  content?: string;
  sourceDate?: string;
}

export interface SaveInput {
  kind: Kind;
  text: string;
  origin: Origin;
  sourceId: number;
  passage?: string;
  projectId?: number;
  eventDate?: string;
  validFrom?: string;
  confidential?: boolean;
}

export interface Source {
  id: number;
  kind: SourceKind;
  title: string;
  locator: string | null;
  contentHash: string | null;
  sourceDate: string | null;
  importedAt: string;
}

export interface Item {
  id: number;
  projectId: number | null;
  kind: Kind;
  text: string;
  origin: Origin;
  passage: string | null;
  eventDate: string | null;
  validFrom: string;
  validUntil: string | null;
  lastChecked: string | null;
  importedAt: string;
  supersededBy: number | null;
  confidential: boolean;
  /** When the owner took it back with Undo; null if never. */
  retractedAt: string | null;
  source: Source;
}

export interface Hit {
  item: Item;
  /** How it was found: the exact words first, then full-text. */
  match: "exact" | "words";
}

export interface SearchOptions {
  projectId?: number;
  /** Only these projects, and nothing that is in none. */
  projectIds?: readonly number[];
  /** Only items of these kinds. */
  kinds?: readonly Kind[];
  /**
   * For somebody who may not know what else is in the record. The ranking of the full-text index weighs a word by how many
   * notes hold it, hidden ones too, so here it is by how many of the words a note has, and then the newest.
   */
  alone?: boolean;
  includeSuperseded?: boolean;
  includeConfidential?: boolean;
  limit?: number;
}

export interface ProjectCounts {
  fact: number;
  decision: number;
  commitment: number;
  note: number;
}

export interface ProjectSummary {
  id: number;
  name: string;
  life: Life;
  counts: ProjectCounts;
  /** Current items in the project: the counts added together. */
  total: number;
}

export interface ProjectItemOptions {
  includeSuperseded?: boolean;
  includeConfidential?: boolean;
  /** At most this many items; all current items when absent. */
  limit?: number;
}

/** The most projects one list call returns. */
export const PROJECTS_LIMIT = 2_000;

export interface RecordOptions {
  /** A file path, or ":memory:" for tests. */
  path: string;
  /** The clock, as an ISO 8601 string. Replaced in tests. */
  now?: () => string;
}

type Row = Record<string, unknown>;

const KINDS = new Set<string>(["fact", "decision", "commitment", "note"]);
export const isKind = (value: string): value is Kind => KINDS.has(value);
const ORIGINS = new Set<string>(["said", "inferred", "checked"]);
const SOURCE_KINDS = new Set<string>(["conversation", "file", "web", "pack", "job", "person"]);

/** A whole, positive row number, as used by SQLite's integer primary keys. */
function isId(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 1;
}

/**
 * SQLite text can stop at a null character on some Node versions, so no kept
 * text may carry one; removing it keeps the same words on every version.
 */
export function withoutNull(text: string): string {
  return text.replace(/\u0000/g, "");
}

/** Plain text from a caller; anything else is a plain error, never a binding crash. */
function requireText(v: unknown, what: string): string {
  if (typeof v !== "string") throw new Error(`${what} must be text`);
  return withoutNull(v);
}

function optionalText(v: unknown, what: string): string | undefined {
  if (v === undefined || v === null) return undefined;
  return requireText(v, what);
}

function requireEnum(v: unknown, allowed: Set<string>, what: string): string {
  if (typeof v !== "string" || !allowed.has(v)) throw new Error(`${what} is not a known value`);
  return v;
}

function requireId(v: unknown, what: string): number {
  if (!isId(v)) throw new Error(`${what} must be a whole number`);
  return v;
}

const SELECT_ITEM = `
  SELECT r.*, s.id AS s_id, s.kind AS s_kind, s.title AS s_title, s.locator AS s_locator,
         s.content_hash AS s_hash, s.source_date AS s_date, s.imported_at AS s_imported
  FROM records r JOIN sources s ON s.id = r.source_id`;

function toItem(r: Row): Item {
  return {
    id: Number(r.id),
    projectId: r.project_id == null ? null : Number(r.project_id),
    kind: r.kind as Kind,
    text: String(r.text),
    origin: r.origin as Origin,
    passage: (r.passage as string | null) ?? null,
    eventDate: (r.event_date as string | null) ?? null,
    validFrom: String(r.valid_from),
    validUntil: (r.valid_until as string | null) ?? null,
    lastChecked: (r.last_checked as string | null) ?? null,
    importedAt: String(r.imported_at),
    supersededBy: r.superseded_by == null ? null : Number(r.superseded_by),
    confidential: Number(r.confidential) === 1,
    retractedAt: (r.retracted_at as string | null) ?? null,
    source: {
      id: Number(r.s_id),
      kind: r.s_kind as SourceKind,
      title: String(r.s_title),
      locator: (r.s_locator as string | null) ?? null,
      contentHash: (r.s_hash as string | null) ?? null,
      sourceDate: (r.s_date as string | null) ?? null,
      importedAt: String(r.s_imported),
    },
  };
}

/**
 * The words of a text, in small letters. An accent that is a character of its own is part of its letter, as it is in the
 * full-text index: "İ" in small letters is two characters, and so is "é" when it comes from some keyboards and file names.
 */
export function wordsIn(text: string): string[] {
  return text.toLowerCase().replace(/[\u0300-\u0331]/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** One character that says something by itself: a letter of a script without capitals, such as Chinese, or a sign that is on few keys. */
const TELLS_ALONE = /^(?:\p{Lo}|[^\p{L}\p{N}\p{ASCII}])/u;

/** Turns what a person typed into a safe full-text query: words only, no operators. */
export function toFtsQuery(text: string, join: "AND" | "OR"): string | null {
  if (typeof text !== "string") return null;
  const op = join === "OR" ? "OR" : "AND";
  const unique = [...new Set(wordsIn(text))].slice(0, 16);
  if (unique.length === 0) return null;
  return unique.map((w) => `"${w}"`).join(` ${op} `);
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
/** Full-text ranking looks at a bounded pool of the newest matches, not a whole huge record. */
const FTS_CANDIDATES = 5000;

// T98-01: the longest phrase the exact pass of a search will try, in characters.
const MAX_EXACT_PHRASE = 1000;

export class RecordStore {
  readonly db: DatabaseSync;
  private readonly now: () => string;
  /** Made once: a question in Chat looks up thousands of items by their number. */
  private one: StatementSync | undefined;

  constructor(opts: RecordOptions) {
    this.db = new DatabaseSync(opts.path);
    this.now = opts.now ?? (() => new Date().toISOString());
    // The wait comes first: the next one needs the record to itself for a moment.
    this.db.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
    this.migrate();
  }

  private migrate(): void {
    const row = this.db.prepare("PRAGMA user_version").get() as Row | undefined;
    const at = Number(row?.user_version ?? 0);
    if (!Number.isSafeInteger(at) || at < 0) {
      this.db.close();
      throw new Error(`This record has an unknown schema (${String(at)}).`);
    }
    if (at > MIGRATIONS.length) {
      this.db.close();
      throw new Error(`This record was made by a newer AGNTI (schema ${at}; this one knows ${MIGRATIONS.length}). Use that version or a newer one.`);
    }
    for (let v = at; v < MIGRATIONS.length; v++) {
      this.inTransaction(() => {
        this.db.exec(MIGRATIONS[v]);
        this.db.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
    // A disk that is full, or may only be read, leaves the record slower and no less right.
    try { this.inTransaction(() => this.db.exec(LOOKUPS)); } catch { /* The next start tries again. */ }
  }

  /** All of it or none. Inside one that is open already, it is part of that one. */
  inTransaction<T>(fn: () => T): T {
    if (this.db.isTransaction) return fn();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (e) {
      // A disk that is full has ended it already, and that is what is told then.
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
  }

  schemaVersion(): number {
    return Number((this.db.prepare("PRAGMA user_version").get() as Row).user_version);
  }

  addProject(name: string, life: Life = "work"): number {
    const text = requireText(name, "project name");
    if (life !== "work" && life !== "personal") throw new Error("life must be work or personal");
    const r = this.db.prepare("INSERT INTO projects (name, life, created_at) VALUES (?, ?, ?)")
      .run(text, life, this.now());
    return Number(r.lastInsertRowid);
  }

  /**
   * T72-01: gives a project a new name. Its items, jobs and schedules name the project by its
   * number, so nothing else changes. Returns false when there is no such project. A name
   * another project already has is refused by the table itself (the name is unique).
   */
  renameProject(id: number, name: string): boolean {
    if (!isId(id)) return false;
    const text = requireText(name, "project name");
    const r = this.db.prepare("UPDATE projects SET name = ? WHERE id = ?").run(text, id);
    return Number(r.changes) > 0;
  }

  addSource(s: SourceInput): number {
    if (!s || typeof s !== "object") throw new Error("source must be an object");
    const kind = requireEnum(s.kind, SOURCE_KINDS, "source kind");
    const title = requireText(s.title, "source title");
    const locator = optionalText(s.locator, "source locator");
    const content = optionalText(s.content, "source content");
    const sourceDate = optionalText(s.sourceDate, "source date");
    const hash = content == null ? null : createHash("sha256").update(content).digest("hex");
    const r = this.db.prepare(
      "INSERT INTO sources (kind, title, locator, content_hash, source_date, imported_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(kind, title, locator ?? null, hash, sourceDate ?? null, this.now());
    return Number(r.lastInsertRowid);
  }

  private insert(s: SaveInput): number {
    if (!s || typeof s !== "object") throw new Error("item must be an object");
    const kind = requireEnum(s.kind, KINDS, "kind");
    const text = requireText(s.text, "text");
    const origin = requireEnum(s.origin, ORIGINS, "origin");
    const sourceId = requireId(s.sourceId, "sourceId");
    const projectId = s.projectId == null ? undefined : requireId(s.projectId, "projectId");
    const passage = optionalText(s.passage, "passage");
    const eventDate = optionalText(s.eventDate, "event date");
    const validFrom = optionalText(s.validFrom, "valid from");
    if (s.confidential != null && typeof s.confidential !== "boolean") {
      throw new Error("confidential must be true or false");
    }
    const now = this.now();
    const r = this.db.prepare(`
      INSERT INTO records (project_id, kind, text, origin, source_id, passage, event_date,
                           valid_from, imported_at, confidential)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      projectId ?? null, kind, text, origin, sourceId, passage ?? null,
      eventDate ?? null, validFrom ?? now, now, s.confidential ? 1 : 0,
    );
    return Number(r.lastInsertRowid);
  }

  /** Saves one item. It is kept for good. */
  save(s: SaveInput): Item {
    return this.get(this.insert(s))!;
  }

  /** Replaces an item with a newer one. The old one is kept, marked as superseded. */
  supersede(oldId: number, s: SaveInput): Item {
    return this.inTransaction(() => {
      if (!isId(oldId)) throw new Error(`no record ${String(oldId)}`);
      const old = this.get(oldId);
      if (!old) throw new Error(`no record ${String(oldId)}`);
      if (old.supersededBy !== null) throw new Error("this record is already superseded");
      if (old.retractedAt !== null) throw new Error("this record is already taken back");
      // One moment: the old item stops being true exactly when the new one starts.
      const at = s.validFrom ?? this.now();
      const newId = this.insert({
        ...s,
        projectId: s.projectId ?? old.projectId ?? undefined,
        validFrom: at,
      });
      // T90-01: the old item's end is the new item's start as it was kept, not as it was given
      // (the two differed when the given moment held a character the record strips).
      const startKept = this.get(newId)!.validFrom;
      this.db.prepare("UPDATE records SET superseded_by = ?, valid_until = ? WHERE id = ?").run(newId, startKept, oldId);
      return this.get(newId)!;
    });
  }

  /**
   * Undo: takes back an item the owner saved, within `withinSeconds` of saving it.
   * The item is kept and marked; search leaves it out. Returns false if too late.
   * One that was corrected since is taken back as it is now: its corrections go with it, or their words would stay.
   */
  retract(id: number, withinSeconds: number): boolean {
    if (!isId(id)) throw new Error(`no record ${String(id)}`);
    const item = this.get(id);
    if (!item) throw new Error(`no record ${String(id)}`);
    const all = [item];
    for (let next = item.supersededBy; next !== null && all.every((i) => i.id !== next);) {
      const newer = this.get(next);
      if (!newer) break;
      all.push(newer);
      next = newer.supersededBy;
    }
    const left = all.filter((i) => i.retractedAt === null);
    if (left.length === 0) return true;
    if (typeof withinSeconds !== "number" || !Number.isFinite(withinSeconds) || withinSeconds < 0) return false;
    const now = this.now();
    const savedAt = Date.parse(item.importedAt);
    const current = Date.parse(now);
    if (!Number.isFinite(savedAt) || !Number.isFinite(current)) return false;
    if (current - savedAt > withinSeconds * 1000) return false;
    const mark = this.db.prepare("UPDATE records SET retracted_at = ? WHERE id = ?");
    this.inTransaction(() => { for (const i of left) mark.run(now, i.id); });
    return true;
  }

  /** How many notes there are, without what was taken back or replaced. */
  count(): number { return Number((this.db.prepare("SELECT COUNT(*) AS n FROM records WHERE superseded_by IS NULL AND retracted_at IS NULL").get() as Row).n); }

  listProjects(): { id: number; name: string; life: Life }[] {
    return (this.db.prepare("SELECT id, name, life FROM projects ORDER BY name").all() as Row[])
      .map((r) => ({ id: Number(r.id), name: String(r.name), life: r.life as Life }));
  }

  private projectSummaries(where: string, args: (string | number)[]): ProjectSummary[] {
    const rows = this.db.prepare(`
      SELECT p.id AS id, p.name AS name, p.life AS life,
             SUM(CASE WHEN r.kind = 'fact' THEN 1 ELSE 0 END) AS fact,
             SUM(CASE WHEN r.kind = 'decision' THEN 1 ELSE 0 END) AS decision,
             SUM(CASE WHEN r.kind = 'commitment' THEN 1 ELSE 0 END) AS commitment,
             SUM(CASE WHEN r.kind = 'note' THEN 1 ELSE 0 END) AS note,
             COUNT(r.id) AS total
      FROM projects p
      LEFT JOIN records r
        ON r.project_id = p.id
       AND r.retracted_at IS NULL
       AND r.superseded_by IS NULL
       AND r.confidential = 0
      ${where}
      GROUP BY p.id
      ORDER BY p.name`).all(...args) as Row[];
    return rows.map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      life: r.life as Life,
      counts: {
        fact: Number(r.fact),
        decision: Number(r.decision),
        commitment: Number(r.commitment),
        note: Number(r.note),
      },
      total: Number(r.total),
    }));
  }

  /** Projects with counts of their current items (not taken back, superseded or confidential). */
  listProjectSummaries(limit = PROJECTS_LIMIT): ProjectSummary[] {
    const max = typeof limit === "number" && Number.isFinite(limit)
      ? Math.min(Math.max(Math.trunc(limit), 1), PROJECTS_LIMIT)
      : PROJECTS_LIMIT;
    const projects = this.db.prepare(
      "SELECT id, name, life FROM projects ORDER BY name LIMIT ?",
    ).all(max) as Row[];
    // One sequential pass over current records is faster than joining every
    // record to a project row, and the index cannot help with the filters.
    const grouped = this.db.prepare(`
      SELECT project_id, kind, COUNT(*) AS n
      FROM records NOT INDEXED
      WHERE project_id IS NOT NULL
        AND retracted_at IS NULL
        AND superseded_by IS NULL
        AND confidential = 0
      GROUP BY project_id, kind
    `).all() as Row[];
    const byProject = new Map<number, ProjectCounts>();
    for (const row of grouped) {
      const pid = Number(row.project_id);
      let counts = byProject.get(pid);
      if (!counts) {
        counts = { fact: 0, decision: 0, commitment: 0, note: 0 };
        byProject.set(pid, counts);
      }
      const kind = String(row.kind);
      if (kind === "fact" || kind === "decision" || kind === "commitment" || kind === "note") {
        counts[kind] = Number(row.n);
      }
    }
    return projects.map((r) => {
      const counts = byProject.get(Number(r.id)) ?? { fact: 0, decision: 0, commitment: 0, note: 0 };
      return {
        id: Number(r.id),
        name: String(r.name),
        life: r.life as Life,
        counts,
        total: counts.fact + counts.decision + counts.commitment + counts.note,
      };
    });
  }

  /** One project with its current item counts, or null when no project has that number. */
  getProject(id: number): ProjectSummary | null {
    return isId(id) ? this.projectSummaries("WHERE p.id = ?", [id])[0] ?? null : null;
  }

  /** One project's current items, newest first, each with its source. */
  listProjectItems(projectId: number, opts: ProjectItemOptions = {}): Item[] {
    if (!isId(projectId)) return [];
    const o = opts && typeof opts === "object" ? opts : {};
    const where = ["r.project_id = ?", "r.retracted_at IS NULL"];
    const args: (string | number)[] = [projectId];
    // T98-01: only a real `true` asks for the hidden; a wrong-type value such as the text "false"
    // is not a yes.
    if (o.includeSuperseded !== true) where.push("r.superseded_by IS NULL");
    if (o.includeConfidential !== true) where.push("r.confidential = 0");
    const limit = typeof o.limit === "number" && Number.isFinite(o.limit)
      ? Math.max(Math.trunc(o.limit), 1)
      : null;
    const sql = `${SELECT_ITEM} WHERE ${where.join(" AND ")} ORDER BY r.imported_at DESC, r.id DESC` +
      (limit === null ? "" : " LIMIT ?");
    const rows = (limit === null
      ? this.db.prepare(sql).all(...args)
      : this.db.prepare(sql).all(...args, limit)) as Row[];
    return rows.map(toItem);
  }

  /** Records that the item was checked against its source again. */
  markChecked(id: number): void {
    if (!isId(id)) return;
    this.db.prepare("UPDATE records SET last_checked = ? WHERE id = ?").run(this.now(), id);
  }

  get(id: number): Item | null {
    if (!isId(id)) return null;
    const r = (this.one ??= this.db.prepare(`${SELECT_ITEM} WHERE r.id = ?`)).get(id) as Row | undefined;
    return r ? toItem(r) : null;
  }

  /** Every version of an item, oldest first. */
  history(id: number): Item[] {
    if (!isId(id)) return [];
    let first = id;
    const before = new Set<number>();
    for (;;) {
      if (before.has(first)) return [];
      before.add(first);
      const prev = this.db.prepare("SELECT id FROM records WHERE superseded_by = ?").get(first) as Row | undefined;
      if (!prev || !isId(Number(prev.id))) break;
      first = Number(prev.id);
    }
    const out: Item[] = [];
    const seen = new Set<number>();
    for (let at: number | null = first; at !== null;) {
      if (seen.has(at)) break;
      seen.add(at);
      const item = this.get(at);
      if (!item) break;
      out.push(item);
      at = item.supersededBy;
    }
    return out;
  }

  /** Loads items for a short, ordered list of ids, keeping the same order. */
  private itemsInOrder(ids: number[]): Item[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => "?").join(", ");
    const rows = this.db.prepare(
      `${SELECT_ITEM} WHERE r.id IN (${placeholders})`,
    ).all(...ids) as Row[];
    const byId = new Map<number, Item>();
    for (const row of rows) {
      const item = toItem(row);
      byId.set(item.id, item);
    }
    const out: Item[] = [];
    for (const id of ids) {
      const item = byId.get(id);
      if (item) out.push(item);
    }
    return out;
  }

  /** Finds items: the exact words first, then full-text, best first. */
  search(query: string, opts: SearchOptions = {}): Hit[] {
    const o = opts && typeof opts === "object" ? opts : {};
    const limit = typeof o.limit === "number" && Number.isFinite(o.limit)
      ? Math.min(Math.max(Math.trunc(o.limit), 1), 200)
      : 20;
    const where: string[] = [];
    const args: (string | number)[] = [];
    where.push("r.retracted_at IS NULL");
    // T98-01: only a real `true` asks for the hidden; a wrong-type value such as the text "false"
    // is not a yes.
    if (o.includeSuperseded !== true) where.push("r.superseded_by IS NULL");
    if (o.includeConfidential !== true) where.push("r.confidential = 0");
    if (o.projectId != null) {
      if (!isId(o.projectId)) return [];
      where.push("r.project_id = ?");
      args.push(o.projectId);
    }
    if (o.projectIds !== undefined) {
      const ids = o.projectIds.filter(isId);
      where.push(`r.project_id IN (${ids.map(() => "?").join(", ")})`);
      args.push(...ids);
    }
    if (o.kinds !== undefined) {
      where.push(`r.kind IN (${o.kinds.map(() => "?").join(", ")})`);
      args.push(...o.kinds);
    }
    const filter = where.length ? ` AND ${where.join(" AND ")}` : "";

    const hits: Hit[] = [];
    const seen = new Set<number>();
    const take = (items: Item[], match: Hit["match"]) => {
      for (const item of items) {
        if (seen.has(item.id) || hits.length >= limit) continue;
        seen.add(item.id);
        hits.push({ item, match });
      }
    };

    // T98-01: null characters are taken out before anything is matched (one database build cuts a
    // pattern at the first null, which made a query of nulls match everything), and a phrase too
    // long to be a real question skips the exact pass, whose pattern the database would refuse.
    const cleaned = typeof query === "string" ? query.replace(/\u0000/g, "") : "";
    const typed = cleaned.trim();
    // Words in quotes are wanted as they stand, side by side.
    const phrase = /^["“”]([^"“”]+)["“”]$/.exec(typed)?.[1]!.trim() || typed;
    if ((phrase.length >= 2 || TELLS_ALONE.test(phrase)) && phrase.length <= MAX_EXACT_PHRASE) {
      // Find ids first: ordering on the table scan avoids joining sources and
      // loading every row just to keep the newest few. NOT INDEXED stops the
      // planner looking up each row through the partial index for a full scan.
      const rows = this.db.prepare(
        `SELECT r.id AS id FROM records r NOT INDEXED
         WHERE r.text LIKE ? ESCAPE '\\' COLLATE NOCASE${filter}
         ORDER BY r.imported_at DESC, r.id DESC LIMIT ?`,
      ).all(`%${escapeLike(phrase)}%`, ...args, limit) as Row[];
      take(this.itemsInOrder(rows.map((r) => Number(r.id))), "exact");
      if (phrase !== typed && hits.length > 0) return hits;
    }

    // The match stands in the query that ranks: beside a list of ids from another query, bm25() gives 0 for every one.
    const from = `FROM records_fts f CROSS JOIN records r ON r.id = f.rowid WHERE f.records_fts MATCH ?${filter}`;
    const byWords = (words: string[]): Item[] => {
      const each = words.map(() => `SELECT f.rowid AS id ${from}`).join(" UNION ALL ");
      const rows = this.db.prepare(`SELECT id, COUNT(*) AS n FROM (${each}) GROUP BY id ORDER BY n DESC, id DESC LIMIT ?`).all(...words.flatMap((w) => [w, ...args]), limit) as Row[];
      return this.itemsInOrder(rows.map((r) => Number(r.id)));
    };
    const matched = (match: string): Item[] => {
      if (o.alone === true) return byWords(match.split(" OR "));
      const last = this.db.prepare(`SELECT f.rowid AS id ${from} ORDER BY f.rowid DESC LIMIT 1 OFFSET ?`).get(match, ...args, FTS_CANDIDATES - 1) as Row | undefined;
      const rows = this.db.prepare(`SELECT f.rowid AS id ${from} AND f.rowid >= ? ORDER BY bm25(f.records_fts), f.rowid DESC LIMIT ?`).all(match, ...args, Number(last?.id ?? 0), limit) as Row[];
      return this.itemsInOrder(rows.map((r) => Number(r.id)));
    };
    const allWords = toFtsQuery(cleaned, "AND");
    if (allWords && hits.length < limit) take(matched(allWords), "words");
    // When all the words together find nothing, the ones that tell something are tried together, and then any of them,
    // so a set of word forms still matches while a two-word search narrows. "The" and "by" alone find nothing worth reading.
    if (hits.length === 0) {
      const telling = questionWords(cleaned).join(" ") || cleaned;
      for (const join of ["AND", "OR"] as const) {
        const some = hits.length === 0 ? toFtsQuery(telling, join) : null;
        if (some) take(matched(some), "words");
      }
    }
    return hits;
  }

  close(): void {
    this.db.close();
  }
}
