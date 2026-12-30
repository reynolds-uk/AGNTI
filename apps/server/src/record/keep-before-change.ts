// A newer AGNTI may store the record in a new way, and cannot change it back. So the record is copied before it is
// first opened by one, whoever starts it and however. The copy stays beside the record until its owner takes it away.
import { existsSync, readdirSync, rmSync, statSync, statfsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { stampHere } from "../../../../packages/shared/src/day.ts";
import { backupTo } from "./backup.ts";
import { MIGRATIONS } from "./schema.ts";

/** The number of the way the record is stored, read without changing anything. */
export function storedAs(db: DatabaseSync): number {
  return Number((db.prepare("PRAGMA user_version").get() as { user_version?: unknown } | undefined)?.user_version ?? -1);
}

/** Whether a copy is whole, whatever version it is of. */
export function wholeCopy(file: string, version: number): boolean {
  let copy: DatabaseSync | null = null;
  try {
    copy = new DatabaseSync(file, { readOnly: true });
    const said = copy.prepare("PRAGMA integrity_check").all() as Record<string, unknown>[];
    return storedAs(copy) === version && said.length === 1 && Object.values(said[0])[0] === "ok";
  } catch { return false; } finally { copy?.close(); }
}

/** When the record last changed: its newest words may still be in the file of late changes beside it. */
function changedAt(file: string): number {
  return Math.max(...[file, `${file}-wal`].map((f) => { try { const s = statSync(f); return s.size === 0 ? 0 : s.mtimeMs; } catch { return 0; } }));
}

/** Copies the record when this AGNTI is about to change how it is stored. Gives the copy's name, or null when there is nothing to do. */
export function keepBeforeChange(file: string, now: Date = new Date()): string | null {
  if (!existsSync(file) || statSync(file).size === 0) return null;
  const changed = changedAt(file);
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    const version = storedAs(db);
    if (!Number.isSafeInteger(version) || version < 1 || version >= MIGRATIONS.length) return null;
    const folder = dirname(file);
    const start = `record-before-update-from-${version}-`;
    // A start that failed is tried again and again. While the record is as it was, one whole copy of it is enough.
    const again = readdirSync(folder).filter((n) => n.startsWith(start) && n.endsWith(".sqlite")).sort().reverse()
      .find((n) => statSync(join(folder, n)).mtimeMs >= changed && wholeCopy(join(folder, n), version));
    if (again !== undefined) return again;
    const space = statfsSync(folder);
    if (space.bavail * space.bsize < statSync(file).size * 2) {
      throw new Error("There is not enough free space to copy your record, and this version changes how it is stored. Free some space and start AGNTI again. Your record was not changed");
    }
    const copy = join(folder, `${start}${stampHere(now)}${String(now.getSeconds()).padStart(2, "0")}.sqlite`);
    backupTo(db, copy);
    if (!wholeCopy(copy, version)) {
      // Nobody should come to rely on it.
      rmSync(copy, { force: true });
      throw new Error("The copy of your record made before this version changes it was not whole. Your record was not changed");
    }
    return basename(copy);
  } finally { db.close(); }
}
