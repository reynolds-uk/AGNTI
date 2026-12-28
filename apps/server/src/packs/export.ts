// Writes a project back out as a pack: one manifest and one Markdown file per kind.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { RecordStore } from "../record/record.ts";

type Row = Record<string, unknown>;

const MAX_PACK_NAME = 80;

const KIND_FILES = [
  { kind: "note", key: "notes", file: "notes.md" },
  { kind: "decision", key: "decisions", file: "decisions.md" },
  { kind: "fact", key: "facts", file: "facts.md" },
  { kind: "commitment", key: "promises", file: "promises.md" },
] as const;

function errorCode(error: unknown): string | undefined {
  if (error === null || typeof error !== "object" || !("code" in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

function requireStore(store: unknown): asserts store is RecordStore {
  if (store === null || typeof store !== "object") {
    throw new Error("the record is not available");
  }
  try {
    const db = (store as { db?: unknown }).db;
    if (db === null || typeof db !== "object") {
      throw new Error("the record is not available");
    }
    if (typeof (db as { prepare?: unknown }).prepare !== "function") {
      throw new Error("the record is not available");
    }
  } catch {
    throw new Error("the record is not available");
  }
}

function requireProjectName(project: unknown): string {
  if (typeof project !== "string") throw new Error("project name must be text");
  if (project.includes("\0")) throw new Error("project name is not valid");
  return project;
}

function requireFolder(dir: unknown): string {
  if (typeof dir !== "string") throw new Error("the export folder must be text");
  if (dir.trim() === "") throw new Error("the export folder must be a non-empty path");
  if (dir.includes("\0")) throw new Error("the export folder path is not valid");
  return dir;
}

function readIncludeConfidential(opts: unknown): boolean {
  if (opts === null || typeof opts !== "object") {
    throw new Error("export options must be an object");
  }
  let has = false;
  let value: unknown;
  try {
    if (Array.isArray(opts)) throw new Error("export options must be an object");
    has = Object.prototype.hasOwnProperty.call(opts, "includeConfidential");
    value = (opts as Record<string, unknown>).includeConfidential;
  } catch (error) {
    if (error instanceof Error && error.message === "export options must be an object") {
      throw error;
    }
    throw new Error("export options cannot be read");
  }
  if (!has || typeof value !== "boolean") {
    throw new Error("includeConfidential must be true or false");
  }
  return value;
}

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
  let info;
  try {
    info = lstatSync(dir);
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") return;
    throw new Error("the export folder cannot be written");
  }

  if (info.isSymbolicLink()) {
    let target;
    try {
      target = statSync(dir);
    } catch {
      throw new Error("the export folder cannot be written");
    }
    if (!target.isDirectory()) {
      throw new Error("the export path exists and is not a folder");
    }
    throw new Error("the export folder must not be a symbolic link");
  }

  if (!info.isDirectory()) throw new Error("the export path exists and is not a folder");

  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    throw new Error("the export folder cannot be read");
  }
  if (entries.length > 0) throw new Error("the export folder is not empty");
}

function rowText(row: Row): string {
  const value = row.text;
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  if (typeof value === "number" || typeof value === "bigint" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}

function isConfidential(row: Row): boolean {
  const value = row.confidential;
  return value === 1 || value === 1n || value === true || value === "1";
}

function markdown(rows: Row[]): string {
  const lines: string[] = [];
  for (const row of rows) {
    const parts = rowText(row).split(/\r?\n/);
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
  requireStore(store);
  const projectName = requireProjectName(project);
  const includeConfidential = readIncludeConfidential(opts);
  const folder = requireFolder(dir);

  assertUsableDir(folder);

  let projectRow: Row | undefined;
  try {
    projectRow = store.db
      .prepare("SELECT id, name, life FROM projects WHERE name = ?")
      .get(projectName) as Row | undefined;
  } catch {
    throw new Error("the record cannot be read");
  }
  if (!projectRow || typeof projectRow !== "object") {
    throw new Error(`no project "${projectName}"`);
  }

  const id = Number(projectRow.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("the project has no usable number");

  const name = typeof projectRow.name === "string" ? projectRow.name : "";
  if (name === "") throw new Error("the project has no usable name");
  if (name.trim() === "") throw new Error("the project name must not be blank in a pack");
  if (name.length > MAX_PACK_NAME) {
    throw new Error("the project name is too long for a pack (at most 80 characters)");
  }

  const life = projectRow.life;
  if (life !== "work" && life !== "personal") {
    throw new Error("the project life must be work or personal");
  }

  const confidentialClause = includeConfidential ? "" : " AND r.confidential = 0";
  const sections: { key: string; file: string; content: string }[] = [];
  let items = 0;
  let includedConfidential = false;

  for (const entry of KIND_FILES) {
    let rawRows: unknown;
    try {
      rawRows = store.db.prepare(
        `SELECT r.text, r.confidential FROM records r
         WHERE r.project_id = ? AND r.kind = ?
           AND r.retracted_at IS NULL AND r.superseded_by IS NULL${confidentialClause}
         ORDER BY r.id ASC`,
      ).all(id, entry.kind);
    } catch {
      throw new Error("the record cannot be read");
    }
    const rows = (Array.isArray(rawRows) ? rawRows : [])
      .map((row) => (row !== null && typeof row === "object" ? (row as Row) : {}));
    if (rows.some(isConfidential)) includedConfidential = true;
    items += rows.length;
    sections.push({ key: entry.key, file: entry.file, content: markdown(rows) });
  }

  const manifest = {
    packVersion: 1,
    name,
    life,
    confidential: includedConfidential,
    files: Object.fromEntries(sections.map((section) => [section.key, section.file])),
  };

  try {
    mkdirSync(folder, { recursive: true });
  } catch {
    throw new Error("the export folder cannot be written");
  }

  const written: string[] = [];
  const writeNew = (file: string, content: string): void => {
    try {
      writeFileSync(join(folder, file), content, { mode: 0o600, flag: "wx" });
    } catch (error) {
      if (errorCode(error) === "EEXIST") {
        throw new Error("the export folder is not empty");
      }
      try {
        unlinkSync(join(folder, file));
      } catch {
        // The file was not created, so there is nothing to take back.
      }
      throw new Error("the export folder cannot be written");
    }
    written.push(file);
  };

  try {
    for (const section of sections) {
      writeNew(section.file, section.content);
    }
    writeNew("pack.json", `${JSON.stringify(manifest, null, 2)}\n`);
  } catch (error) {
    for (const file of written) {
      try {
        unlinkSync(join(folder, file));
      } catch {
        // Leave anything that cannot be removed for the owner to see.
      }
    }
    throw error;
  }

  return { files: KIND_FILES.length + 1, items };
}
