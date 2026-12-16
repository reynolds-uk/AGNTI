// Writes a project back out as a pack: one manifest and one Markdown file per kind.
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Life, RecordStore } from "../record/record.ts";

type Row = Record<string, unknown>;

const KIND_FILES = [
  { kind: "note", key: "notes", file: "notes.md" },
  { kind: "decision", key: "decisions", file: "decisions.md" },
  { kind: "fact", key: "facts", file: "facts.md" },
  { kind: "commitment", key: "promises", file: "promises.md" },
] as const;

function assertOutsideRepository(dir: string): void {
  let at = resolve(dir);
  for (;;) {
    if (existsSync(join(at, ".git"))) {
      throw new Error("the export folder must not sit inside a git working copy");
    }
    const parent = dirname(at);
    if (parent === at) break;
    at = parent;
  }
}

function assertUsableDir(dir: string): void {
  assertOutsideRepository(dir);
  if (existsSync(dir)) {
    if (!statSync(dir).isDirectory()) throw new Error("the export path exists and is not a folder");
    if (readdirSync(dir).length > 0) throw new Error("the export folder is not empty");
  }
}

function markdown(rows: Row[]): string {
  const lines: string[] = [];
  for (const row of rows) {
    const parts = String(row.text).split(/\r?\n/);
    lines.push(`- ${parts[0]}`);
    for (let i = 1; i < parts.length; i++) lines.push(`  ${parts[i]}`);
  }
  return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}

export function exportPack(
  store: RecordStore,
  project: string,
  dir: string,
  opts: { includeConfidential: boolean },
): { files: number; items: number } {
  assertUsableDir(dir);

  const projectRow = store.db
    .prepare("SELECT id, name, life FROM projects WHERE name = ?")
    .get(project) as Row | undefined;
  if (!projectRow) throw new Error(`no project "${project}"`);

  const confidentialClause = opts.includeConfidential ? "" : " AND r.confidential = 0";

  mkdirSync(dir, { recursive: true });

  const files: Record<string, string> = {};
  let items = 0;
  let includedConfidential = false;

  for (const entry of KIND_FILES) {
    const rows = store.db.prepare(
      `SELECT r.text, r.confidential FROM records r
       WHERE r.project_id = ? AND r.kind = ?
         AND r.retracted_at IS NULL AND r.superseded_by IS NULL${confidentialClause}
       ORDER BY r.id ASC`,
    ).all(Number(projectRow.id), entry.kind) as Row[];
    if (rows.some((r) => Number(r.confidential) === 1)) includedConfidential = true;
    items += rows.length;
    writeFileSync(join(dir, entry.file), markdown(rows), { mode: 0o600 });
    files[entry.key] = entry.file;
  }

  const manifest = {
    packVersion: 1,
    name: String(projectRow.name),
    life: projectRow.life as Life,
    confidential: includedConfidential,
    files,
  };
  writeFileSync(join(dir, "pack.json"), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });

  return { files: KIND_FILES.length + 1, items };
}
