// Imports a Project Pack into the record, keeping where each item came from.
import { passageOf } from "./from-folder.ts";
import { createHash } from "node:crypto";
import { RecordStore } from "../record/record.ts";
import type { Kind, Life } from "../record/record.ts";

export interface PackFileItem {
  line: number;
  kind: string;
  text: string;
}

export interface PackFile {
  path: string;
  fingerprint: string;
  items: PackFileItem[];
}

export interface Pack {
  name: string;
  project: string | null;
  life: Life;
  confidential: boolean;
  files: PackFile[];
}

const KINDS: readonly Kind[] = ["fact", "decision", "commitment", "note"];
const MAX_NAME = 80;
const MAX_PROJECT = 80;
const MAX_FILES = 500;
const MAX_PATH = 200;
const MAX_TEXT = 20_000;

function toKind(kind: string): Kind {
  return (KINDS as readonly string[]).includes(kind) ? (kind as Kind) : "note";
}

function fingerprintHash(fingerprint: string): string {
  return createHash("sha256").update(fingerprint).digest("hex");
}

class InvalidInput extends Error {}

function invalid(message: string): never {
  throw new InvalidInput(message);
}

function atMostChars(text: string, max: number): boolean {
  let count = 0;
  for (const _ of text) {
    count++;
    if (count > max) return false;
  }
  return true;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

interface NormalItem {
  line: number;
  kind: Kind;
  text: string;
}

interface NormalFile {
  path: string;
  fingerprint: string;
  items: NormalItem[];
}

interface NormalPack {
  name: string;
  project: string | null;
  life: Life;
  confidential: boolean;
  files: NormalFile[];
}

/** The pack as it is loaded, or an error that says why it cannot be. */
export function parsePack(pack: unknown): NormalPack {
  try {
    return parsePackInner(pack);
  } catch (error) {
    if (error instanceof InvalidInput) throw new Error(error.message);
    throw new Error("the pack cannot be read");
  }
}

function parsePackInner(input: unknown): NormalPack {
  if (!isObject(input)) invalid("the pack must be an object");
  const pack = input as Record<string, unknown>;

  const name = pack.name;
  if (typeof name !== "string") invalid("the pack name must be text");
  if (name.trim().length === 0 || !atMostChars(name, MAX_NAME)) {
    invalid("the pack name must be 1 to 80 characters");
  }
  // A null, a line break, a tab or an escape character: a name is shown on screens and printed in shells.
  if (/\p{Cc}/u.test(name)) invalid("the pack name is not valid");

  const rawProject = pack.project;
  let project: string | null;
  if (rawProject === null) {
    project = null;
  } else if (typeof rawProject === "string") {
    if (rawProject.trim().length === 0 || !atMostChars(rawProject, MAX_PROJECT)) {
      invalid("the pack project must be 1 to 80 characters");
    }
    if (rawProject.includes("\0")) invalid("the pack project is not valid");
    project = rawProject;
  } else {
    invalid("the pack project must be text or null");
  }

  const life = pack.life;
  if (life !== "work" && life !== "personal") {
    invalid('the pack life must be "work" or "personal"');
  }
  const confidential = pack.confidential;
  if (typeof confidential !== "boolean") {
    invalid("the pack confidential must be true or false");
  }

  const rawFiles = pack.files;
  if (!Array.isArray(rawFiles)) invalid("the pack files must be a list");
  if (rawFiles.length < 1 || rawFiles.length > MAX_FILES) {
    invalid("the pack must list 1 to 500 files");
  }

  const seen = new Set<string>();
  const files: NormalFile[] = [];
  for (let fi = 0; fi < rawFiles.length; fi++) {
    const rawFile = rawFiles[fi];
    const where = `file ${fi + 1}`;
    if (!isObject(rawFile)) invalid(`${where} must be an object`);
    const file = rawFile as Record<string, unknown>;

    const path = file.path;
    if (typeof path !== "string") invalid(`${where}: path must be text`);
    if (path.trim().length === 0) invalid(`${where}: path must not be empty`);
    if (!atMostChars(path, MAX_PATH)) invalid(`${where}: path must be at most 200 characters`);
    if (path.includes("\0")) invalid(`${where}: path is not valid`);
    if (path.startsWith("/")) invalid(`${where}: path must not start with "/"`);
    if (path.includes("\\")) invalid(`${where}: path must not contain "\\"`);
    if (path.includes("..")) invalid(`${where}: path must not contain ".."`);
    if (!path.endsWith(".md")) invalid(`${where}: path must end with ".md"`);
    if (seen.has(path)) invalid(`${where}: path appears more than once`);
    seen.add(path);

    const fingerprint = file.fingerprint;
    if (typeof fingerprint !== "string") invalid(`${where}: fingerprint must be text`);
    if (fingerprint.length === 0) invalid(`${where}: fingerprint must not be empty`);

    const rawItems = file.items;
    if (!Array.isArray(rawItems)) invalid(`${where}: items must be a list`);

    const items: NormalItem[] = [];
    for (let ii = 0; ii < rawItems.length; ii++) {
      const rawItem = rawItems[ii];
      const at = `${where}, item ${ii + 1}`;
      if (!isObject(rawItem)) invalid(`${at} must be an object`);
      const item = rawItem as Record<string, unknown>;

      const line = item.line;
      if (typeof line !== "number" || !Number.isSafeInteger(line) || line < 1) {
        invalid(`${at}: line must be a whole number of 1 or more`);
      }
      const kind = item.kind;
      if (typeof kind !== "string") invalid(`${at}: kind must be text`);
      if (kind.trim().length === 0) invalid(`${at}: kind must not be empty`);
      const text = item.text;
      if (typeof text !== "string") invalid(`${at}: text must be text`);
      if (text.trim().length === 0) invalid(`${at}: text must not be empty`);
      if (!atMostChars(text, MAX_TEXT)) invalid(`${at}: text must be at most 20000 characters`);

      items.push({ line, kind: toKind(kind), text });
    }

    files.push({ path, fingerprint, items });
  }

  return { name, project, life, confidential, files };
}

function requireStore(store: unknown): asserts store is RecordStore {
  let ok = false;
  try {
    if (store !== null && typeof store === "object") {
      const candidate = store as Record<string, unknown>;
      const db = candidate.db;
      if (db !== null && typeof db === "object") {
        const database = db as Record<string, unknown>;
        ok =
          typeof database.exec === "function" &&
          typeof database.prepare === "function" &&
          typeof candidate.listProjects === "function" &&
          typeof candidate.addProject === "function" &&
          typeof candidate.addSource === "function" &&
          typeof candidate.save === "function";
      }
    }
  } catch {
    ok = false;
  }
  if (!ok) throw new Error("the record is not available");
}

export function importPack(
  store: RecordStore,
  pack: Pack,
  /** `again` loads files the record already knows, under the same source. Only the sample asks for it, once it is taken out. */
  { again = false }: { again?: boolean } = {},
): { files: number; items: number; skipped: number } {
  requireStore(store);
  const safe = parsePack(pack);

  let files = 0;
  let items = 0;
  let skipped = 0;
  let open = false;

  try {
    store.db.exec("BEGIN IMMEDIATE");
    open = true;

    let projectId: number | undefined;
    if (safe.project !== null) {
      const existing = store.listProjects().find((project) => project.name === safe.project);
      projectId = existing ? existing.id : store.addProject(safe.project, safe.life);
    }

    const findSource = store.db.prepare(
      "SELECT id FROM sources WHERE kind = 'pack' AND title = ? AND content_hash = ? LIMIT 1",
    );

    for (const file of safe.files) {
      const title = `${safe.name}/${file.path}`;
      const hash = fingerprintHash(file.fingerprint);
      const previous = findSource.get(title, hash) as { id?: unknown } | undefined;
      if (previous && !again) {
        skipped++;
        continue;
      }

      const sourceId = previous ? Number(previous.id) : store.addSource({
        kind: "pack",
        title,
        content: file.fingerprint,
      });

      for (const item of file.items) {
        store.save({
          kind: item.kind,
          text: item.text,
          origin: "said",
          sourceId,
          passage: passageOf(file.path, item),
          ...(projectId === undefined ? {} : { projectId }),
          confidential: safe.confidential,
        });
        items++;
      }
      files++;
    }

    store.db.exec("COMMIT");
    open = false;
  } catch {
    if (open) {
      try {
        store.db.exec("ROLLBACK");
      } catch {
        // Keep the plain error below; the transaction is no longer open.
      }
    }
    throw new Error("the pack could not be saved to the record");
  }

  return { files, items, skipped };
}
