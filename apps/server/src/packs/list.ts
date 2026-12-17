// Lists the Project Packs the record holds, by name, counts and latest import.
import type { RecordStore } from "../record/record.ts";

export interface PackSummary {
  name: string;
  files: number;
  items: number;
  lastImported: string;
}

type Row = Record<string, unknown>;

export function listPacks(store: RecordStore): PackSummary[] {
  const rows = store.db.prepare(`
    SELECT
      CASE
        WHEN instr(s.title, '/') > 0 THEN substr(s.title, 1, instr(s.title, '/') - 1)
        ELSE s.title
      END AS name,
      COUNT(DISTINCT s.id) AS files,
      COUNT(r.id) AS items,
      MAX(s.imported_at) AS lastImported
    FROM sources s
    LEFT JOIN records r
      ON r.source_id = s.id
     AND r.retracted_at IS NULL
     AND r.superseded_by IS NULL
    WHERE s.kind = 'pack'
    GROUP BY name
    ORDER BY lastImported DESC, name ASC
  `).all() as Row[];

  return rows.map((row) => ({
    name: String(row.name),
    files: Number(row.files),
    items: Number(row.items),
    lastImported: String(row.lastImported),
  }));
}
