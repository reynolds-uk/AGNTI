import type { DatabaseSync } from "node:sqlite";
import { MIGRATIONS, TABLES } from "./schema.ts";

type Row = Record<string, unknown>;

export function checkRecord(db: DatabaseSync): { ok: boolean; problems: string[] } {
  const problems: string[] = [];

  const integrity = db.prepare("PRAGMA integrity_check").all() as Row[];
  const lines = integrity.map((row) => String(Object.values(row)[0] ?? ""));
  if (lines.length !== 1 || lines[0] !== "ok") {
    const shown = lines.length > 0 ? lines.slice(0, 5) : ["no result"];
    problems.push(`integrity check failed: ${shown.join("; ")}`);
  }

  const keys = db.prepare("PRAGMA foreign_key_check").all() as Row[];
  if (keys.length > 0) {
    const counts = new Map<string, number>();
    for (const row of keys) {
      const table = String(row.table ?? "unknown");
      counts.set(table, (counts.get(table) ?? 0) + 1);
    }
    for (const [table, count] of counts) {
      problems.push(`foreign key problem in ${table}: ${count} row${count === 1 ? "" : "s"}`);
    }
  }

  const versionRow = db.prepare("PRAGMA user_version").get() as Row | undefined;
  const version = Number(versionRow?.user_version ?? -1);
  if (version !== MIGRATIONS.length) {
    problems.push(`database version is ${version}, expected ${MIGRATIONS.length}`);
  }

  const master = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Row[];
  const present = new Set(master.map((row) => String(row.name)));
  for (const name of TABLES) {
    if (!present.has(name)) {
      problems.push(`table ${name} is missing`);
    }
  }

  return { ok: problems.length === 0, problems };
}
