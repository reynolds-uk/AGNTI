// C4: read a pack folder from disk. A pack is a folder with pack.json and
// Markdown files listed in it. Every file is read as bytes, fingerprinted,
// and scanned for list items.

import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
import { hasWords, leftOutLine, scanNote, tangled } from "./from-folder.ts";
import type { ReadAs } from "./from-folder.ts";

export interface ReadItem { file: string; line: number; kind: string; text: string; /** The headings it stands under, in notes from another tool. */ heading?: string }
export interface ReadPack {
  name: string;
  project: string | null;
  life: "work" | "personal";
  confidential: boolean;
  /** "notes" or "paragraphs" when the files were read by the notes rules, null when read as written. */
  readAs: ReadAs | null;
  /** leftOut counts the lines with words in them that became no part of an item. */
  files: { path: string; fingerprint: string; items: ReadItem[]; leftOut: number }[];
}

/** One plain line for each file that lost lines, with counts and never the words themselves. */
export function leftOutLines(pack: ReadPack): string[] {
  return pack.files
    .map((file) => leftOutLine(file.path, file.items.length, file.leftOut, pack.readAs))
    .filter((line): line is string => line !== null);
}

const ONE_MB = 1024 * 1024;
const TWENTY_MB = 20 * 1024 * 1024;

interface PackFileEntry {
  path: string;
  kind: string;
}

interface PackManifest {
  name: string;
  project: string | null;
  life: "work" | "personal";
  confidential: boolean;
  /** T82-01: "notes" or "paragraphs" when pack.json asks for the notes rules; null reads the files as written. */
  readAs: ReadAs | null;
  files: PackFileEntry[];
}

function isInside(dir: string, file: string): boolean {
  return file === dir || file.startsWith(dir + sep);
}

function readManifest(dir: string): PackManifest {
  const manifestPath = resolve(dir, "pack.json");
  let manifestInfo;
  try {
    manifestInfo = lstatSync(manifestPath);
  } catch {
    throw new Error("the pack has no readable pack.json");
  }
  if (manifestInfo.size > ONE_MB) {
    throw new Error("pack.json is not valid JSON: it is over 1 MB");
  }

  let raw: string;
  try {
    raw = readFileSync(manifestPath, "utf8");
  } catch {
    throw new Error("the pack has no readable pack.json");
  }

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("pack.json is not valid JSON");
  }

  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("pack.json must be a JSON object");
  }
  const obj = data as Record<string, unknown>;

  if (typeof obj.name !== "string" || obj.name.trim() === "") {
    throw new Error("pack.json is missing a name");
  }
  if (obj.life !== "work" && obj.life !== "personal") {
    throw new Error('pack.json life must be "work" or "personal"');
  }
  if (typeof obj.confidential !== "boolean") {
    throw new Error("pack.json is missing confidential");
  }
  let project: string | null = null;
  if (obj.project !== undefined && obj.project !== null) {
    if (typeof obj.project !== "string") {
      throw new Error("pack.json project must be a string");
    }
    project = obj.project;
  }
  let readAs: ReadAs | null = null;
  if (obj.readAs !== undefined) {
    if (obj.readAs !== "notes" && obj.readAs !== "paragraphs") {
      throw new Error('pack.json readAs must be "notes" or "paragraphs"');
    }
    readAs = obj.readAs;
  }
  if (!Array.isArray(obj.files)) {
    throw new Error("pack.json is missing files");
  }

  const files: PackFileEntry[] = [];
  for (const entry of obj.files) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error("pack.json has an invalid file entry");
    }
    const file = entry as Record<string, unknown>;
    if (typeof file.path !== "string" || file.path.trim() === "") {
      throw new Error("pack.json has a file entry without a path");
    }
    if (typeof file.kind !== "string" || file.kind.trim() === "") {
      throw new Error("pack.json has a file entry without a kind");
    }
    files.push({ path: file.path, kind: file.kind });
  }

  return {
    name: obj.name,
    project,
    life: obj.life,
    confidential: obj.confidential,
    readAs,
    files,
  };
}

function parseItems(file: string, kind: string, text: string): { items: ReadItem[]; leftOut: number } {
  const items: ReadItem[] = [];
  let leftOut = 0;
  const lines = text.split(/\r?\n/);
  let current: { line: number; parts: string[] } | null = null;

  const flush = () => {
    if (current === null) return;
    const joined = current.parts.join(" ").trim();
    if (joined !== "") {
      items.push({ file, line: current.line, kind, text: joined });
    }
    current = null;
  };

  let start = 0;
  if (lines.length > 0 && /^---[ \t]*$/.test(lines[0])) {
    for (let j = 1; j < lines.length; j++) {
      if (/^(---|\.\.\.)[ \t]*$/.test(lines[j])) {
        start = j + 1;
        break;
      }
    }
  }

  let fence: string | null = null;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    if (fence !== null) {
      flush();
      if (line.startsWith(fence)) fence = null;
      else if (hasWords(line)) leftOut += 1;
      continue;
    }
    if (line.startsWith("```")) {
      flush();
      fence = "```";
      continue;
    }
    if (line.startsWith("~~~")) {
      flush();
      fence = "~~~";
      continue;
    }
    if (line.startsWith("- ")) {
      flush();
      const first = line.slice(2).trim();
      current = { line: i + 1, parts: first === "" ? [] : [first] };
      continue;
    }
    if (current !== null && /^ {2,}/.test(line)) {
      const continuation = line.trim();
      if (continuation !== "") current.parts.push(continuation);
      continue;
    }
    flush();
    if (hasWords(line)) leftOut += 1;
  }
  flush();

  return { items, leftOut };
}

export function readPack(dir: string): ReadPack {
  const manifest = readManifest(dir);
  let root: string;
  try {
    root = realpathSync(resolve(dir));
  } catch {
    throw new Error("the pack folder cannot be read");
  }

  let total = 0;
  const files: ReadPack["files"] = [];
  const seen = new Set<string>();

  for (const entry of manifest.files) {
    const path = entry.path;
    if (path.includes("\0")) {
      throw new Error(`pack file path contains an invalid character: ${path}`);
    }
    if (path.startsWith("/")) {
      throw new Error(`pack file path must not start with "/": ${path}`);
    }
    if (path.includes("\\")) {
      throw new Error(`pack file path must not contain "\\": ${path}`);
    }
    if (/^[A-Za-z]:/.test(path)) {
      throw new Error(`pack file path must not start with a drive letter: ${path}`);
    }
    if (path.split("/").includes("..")) {
      throw new Error(`pack file resolves outside the pack folder: ${path}`);
    }

    const resolved = resolve(root, path);
    if (!isInside(root, resolved)) {
      throw new Error(`pack file resolves outside the pack folder: ${path}`);
    }
    if (seen.has(resolved)) {
      throw new Error(`pack file is listed more than once: ${path}`);
    }
    seen.add(resolved);

    let info;
    try {
      info = lstatSync(resolved);
    } catch {
      throw new Error(`pack file is missing: ${entry.path}`);
    }
    if (info.isSymbolicLink()) {
      throw new Error(`pack file is a symbolic link: ${entry.path}`);
    }
    if (!info.isFile()) {
      throw new Error(`pack file is not a regular file: ${entry.path}`);
    }

    let actual: string;
    try {
      actual = realpathSync(resolved);
    } catch {
      throw new Error(`pack file cannot be read: ${entry.path}`);
    }
    if (!isInside(root, actual)) {
      throw new Error(`pack file resolves outside the pack folder: ${entry.path}`);
    }

    if (info.size > ONE_MB) {
      throw new Error(`pack file is over 1 MB: ${entry.path}`);
    }
    total += info.size;
    if (total > TWENTY_MB) {
      throw new Error("the pack is over 20 MB in all");
    }

    const bytes = readFileSync(resolved);
    if (bytes.length > ONE_MB) {
      throw new Error(`pack file is over 1 MB: ${entry.path}`);
    }
    const fingerprint = createHash("sha256").update(bytes).digest("hex");
    const text = bytes.toString("utf8");
    // T82-01: notes written in another tool are read by the notes rules: a task box is
    // dropped, a wikilink and an embed read as plain words, "*" and "+" start an item too.
    // A pack without the key is read exactly as before, so a pack AGNTI wrote reads back the same.
    if (manifest.readAs !== null) {
      if (tangled(text)) throw new Error(`a line in this file has thousands of brackets, so it can't be read: ${entry.path}`);
      const note = scanNote(text, entry.kind, { paragraphs: manifest.readAs === "paragraphs" });
      const items = note.items.map((item) => ({
        file: entry.path, line: item.line, kind: item.kind, text: item.text, ...(item.heading === null ? {} : { heading: item.heading }),
      }));
      files.push({ path: entry.path, fingerprint, items, leftOut: note.leftOut });
    } else {
      const { items, leftOut } = parseItems(entry.path, entry.kind, text);
      files.push({ path: entry.path, fingerprint, items, leftOut });
    }
  }

  return {
    name: manifest.name,
    project: manifest.project,
    life: manifest.life,
    confidential: manifest.confidential,
    readAs: manifest.readAs,
    files,
  };
}
