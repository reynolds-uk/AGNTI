import type { DatabaseSync } from "node:sqlite";
import { checkRecord } from "./integrity.ts";
import { TABLES } from "./schema.ts";

type Row = Record<string, unknown>;

export interface RecordHealth {
  schema: number;
  rows: Record<string, number>;
  ok: boolean;
  problems: string[];
}

const UNREADABLE = "the record could not be read";

function emptyRows(): Record<string, number> {
  return Object.fromEntries(TABLES.map((name) => [name, 0]));
}

function toSchema(value: unknown): number {
  if (typeof value === "bigint") {
    return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(value)
      : -1;
  }
  if (typeof value === "number") return Number.isSafeInteger(value) ? value : -1;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : -1;
  }
  return -1;
}

function toCount(value: unknown): number | null {
  if (typeof value === "bigint") {
    return value >= 0n && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
  }
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }
  return null;
}

function errorText(error: unknown): string {
  try {
    if (error instanceof Error) return error.message;
    return String(error ?? "");
  } catch {
    return "";
  }
}

function readProblem(error: unknown): string {
  const text = errorText(error);
  if (/not a database/i.test(text)) return "the record is not a database";
  if (/locked|busy/i.test(text)) return "the record is locked";
  if (/unable to open/i.test(text)) return "the record could not be opened";
  if (/readonly|read-only/i.test(text)) return "the record is read-only";
  if (/malformed|corrupt/i.test(text)) return "the record is damaged";
  if (/no such table/i.test(text)) return "a table is missing";
  return UNREADABLE;
}

function addProblem(problems: string[], problem: string): void {
  if (!problems.includes(problem)) problems.push(problem);
}

export function recordHealth(db: DatabaseSync): RecordHealth {
  const rows = emptyRows();
  const problems: string[] = [];

  let schema = -1;
  let readable = false;
  try {
    if (
      db === null ||
      (typeof db !== "object" && typeof db !== "function") ||
      typeof (db as { prepare?: unknown }).prepare !== "function"
    ) {
      return { schema, rows, ok: false, problems: [UNREADABLE] };
    }
    const versionRow = db.prepare("PRAGMA user_version").get() as Row | null | undefined;
    schema = toSchema(versionRow?.user_version ?? -1);
    readable = true;
  } catch (error) {
    addProblem(problems, readProblem(error));
  }

  if (readable) {
    for (const name of TABLES) {
      try {
        const quoted = `"${name.replaceAll('"', '""')}"`;
        const row = db.prepare(`SELECT count(*) AS count FROM ${quoted}`).get() as Row | null | undefined;
        const count = toCount(row?.count ?? 0);
        if (count === null) {
          addProblem(problems, UNREADABLE);
        } else {
          rows[name] = count;
        }
      } catch (error) {
        if (/no such table/i.test(errorText(error))) {
          addProblem(problems, `table ${name} is missing`);
        } else {
          addProblem(problems, readProblem(error));
        }
      }
    }
  }

  let ok = false;
  if (readable) {
    try {
      const checked = checkRecord(db);
      ok = checked.ok;
      // What the database says of itself can hold a path or words from the record. It is not repeated.
      for (const problem of checked.problems) addProblem(problems, problem.startsWith("integrity check failed") ? "the record is damaged" : problem);
    } catch (error) {
      addProblem(problems, readProblem(error));
    }
  }

  return { schema, rows, ok: ok && problems.length === 0, problems };
}
