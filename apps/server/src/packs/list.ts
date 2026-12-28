// Lists the Project Packs the record holds, by name, counts and latest import.
import type { RecordStore } from "../record/record.ts";

export interface PackSummary {
  name: string;
  files: number;
  items: number;
  lastImported: string;
}

type Row = Record<string, unknown>;

const QUERY = `
  SELECT s.id AS id, s.title AS title, s.imported_at AS imported_at,
         COUNT(CASE WHEN r.id IS NOT NULL
                     AND r.retracted_at IS NULL
                     AND r.superseded_by IS NULL THEN 1 END) AS items,
         MIN(CASE WHEN r.passage IS NOT NULL THEN r.passage END) AS passage
  FROM sources s
  LEFT JOIN records r ON r.source_id = s.id
  WHERE s.kind = 'pack'
  GROUP BY s.id
  ORDER BY s.imported_at DESC, s.id DESC
`;

function requireStore(store: unknown): asserts store is RecordStore {
  if (store === null || typeof store !== "object") {
    throw new Error("the record is not available");
  }
  let db: unknown;
  try {
    db = (store as { db?: unknown }).db;
  } catch {
    throw new Error("the record is not available");
  }
  if (db === null || typeof db !== "object") {
    throw new Error("the record is not available");
  }
  let prepare: unknown;
  try {
    prepare = (db as { prepare?: unknown }).prepare;
  } catch {
    throw new Error("the record is not available");
  }
  if (typeof prepare !== "function") {
    throw new Error("the record is not available");
  }
}

function readProp(row: Row, key: string): unknown {
  try {
    return row[key];
  } catch {
    return undefined;
  }
}

function textValue(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function countValue(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : 0;
}

function pathFromPassage(passage: unknown): string | null {
  if (typeof passage !== "string") return null;
  const at = passage.lastIndexOf(":");
  if (at <= 0) return null;
  const line = passage.slice(at + 1);
  if (!/^[0-9]+$/.test(line)) return null;
  return passage.slice(0, at);
}

// A source title is `<pack name>/<file path>`. The file path recorded on its items says where
// the name ends, so a pack name with '/' is not cut short. Null when no item says.
function nameFromItems(title: string, filePath: string | null): string | null {
  if (filePath === null || filePath.length === 0) return null;
  const suffix = `/${filePath}`;
  return title.length > suffix.length && title.endsWith(suffix)
    ? title.slice(0, -suffix.length)
    : null;
}

// A file with no items: the longest pack name the record's other files give that the title starts
// with, so the file stays with its own pack; else what is before the first slash.
function nameFromTitle(title: string, known: ReadonlySet<string>): string {
  for (let at = title.lastIndexOf("/"); at > 0; at = title.lastIndexOf("/", at - 1)) {
    const before = title.slice(0, at);
    if (known.has(before)) return before;
  }
  const slash = title.indexOf("/");
  return slash >= 0 ? title.slice(0, slash) : title;
}

function compareBytes(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

function collect(rows: unknown): PackSummary[] {
  if (!Array.isArray(rows)) return [];
  const byName = new Map<string, PackSummary>();

  const merge = (name: string, files: number, items: number, lastImported: string): void => {
    const existing = byName.get(name);
    if (existing) {
      existing.files += files;
      existing.items += items;
      if (compareBytes(lastImported, existing.lastImported) > 0) {
        existing.lastImported = lastImported;
      }
      return;
    }
    byName.set(name, { name, files, items, lastImported });
  };

  const known = new Set<string>();
  for (const raw of rows) {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) continue;
    const title = textValue(readProp(raw as Row, "title"));
    if (title === null) continue;
    const name = nameFromItems(title, pathFromPassage(readProp(raw as Row, "passage")));
    if (name !== null) known.add(name);
  }

  for (const raw of rows) {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) continue;
    const row = raw as Row;
    const title = textValue(readProp(row, "title"));
    if (title !== null) {
      const name = nameFromItems(title, pathFromPassage(readProp(row, "passage")))
        ?? nameFromTitle(title, known);
      const items = countValue(readProp(row, "items"));
      const imported = textValue(readProp(row, "imported_at")) ?? "";
      merge(name, 1, items, imported);
      continue;
    }
    const name = textValue(readProp(row, "name"));
    if (name === null) continue;
    const files = countValue(readProp(row, "files"));
    const items = countValue(readProp(row, "items"));
    const imported = textValue(readProp(row, "lastImported")) ?? "";
    merge(name, files, items, imported);
  }

  return [...byName.values()].sort((a, b) => {
    const byTime = compareBytes(b.lastImported, a.lastImported);
    if (byTime !== 0) return byTime;
    return compareBytes(a.name, b.name);
  });
}

export function listPacks(store: RecordStore): PackSummary[] {
  requireStore(store);
  const statement = store.db.prepare(QUERY) as unknown;
  if (
    statement === null ||
    typeof statement !== "object" ||
    typeof (statement as { all?: unknown }).all !== "function"
  ) {
    throw new Error("the record is not available");
  }
  const rows = (statement as { all: () => unknown }).all();
  return collect(rows);
}
