import type { DatabaseSync } from "node:sqlite";
import { checkRecord } from "./integrity.ts";
import { TABLES } from "./schema.ts";

type Row = Record<string, unknown>;

export function recordHealth(db: DatabaseSync): { schema: number; rows: Record<string, number>; ok: boolean; problems: string[] } {
  const versionRow = db.prepare("PRAGMA user_version").get() as Row | undefined;
  const schema = Number(versionRow?.user_version ?? -1);

  const rows: Record<string, number> = {};
  for (const name of TABLES) {
    const quoted = `"${name.replaceAll('"', '""')}"`;
    const row = db.prepare(`SELECT count(*) AS count FROM ${quoted}`).get() as Row | undefined;
    rows[name] = Number(row?.count ?? 0);
  }

  const { ok, problems } = checkRecord(db);
  return { schema, rows, ok, problems };
}
