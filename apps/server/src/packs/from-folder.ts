// Turns an existing folder of Markdown notes into a Project Pack manifest.
// Reads local files only and changes none of them.
import { closeSync, lstatSync, openSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";

export const MAX_FILES = 500;
export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
export const MAX_PATH_CHARS = 200;
export const MAX_NAME_CHARS = 80;
export const MAX_PROJECT_CHARS = 80;

export type Life = "work" | "personal";

/** How notes from another tool are read: their list items, or their paragraphs as well. */
export type ReadAs = "notes" | "paragraphs";

export interface PackFileEntry {
  path: string;
  kind: "note";
}

export interface PackManifest {
  packVersion: 1;
  name: string;
  project?: string;
  life: Life;
  confidential: boolean;
  /** T82-01: tells the loader these files are notes from another tool; "paragraphs" reads their prose too. */
  readAs: ReadAs;
  files: PackFileEntry[];
}

export interface SkippedFile {
  path: string;
  reason: string;
}

export interface PackFromFolder {
  manifest: PackManifest;
  skipped: SkippedFile[];
  bytes: number;
}

export interface FromFolderOptions {
  name?: string;
  project?: string | null;
  life: Life;
  confidential: boolean;
  /** Read paragraphs as notes too. Off unless asked for. */
  paragraphs?: boolean;
}

export interface NoteParts {
  properties: Record<string, string | string[]>;
  tags: string[];
  aliases: string[];
  body: string;
  bodyStartLine: number;
}

export interface FoundItem {
  line: number;
  kind: string;
  text: string;
  /** The headings it stands under, or null at the top of a file. */
  heading: string | null;
}

function safeNoteText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function ownValue(
  record: Record<string, string | string[]>,
  key: string,
): string | string[] | undefined {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

function setOwnValue(
  record: Record<string, string | string[]>,
  key: string,
  value: string | string[],
): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function clipName(text: string, max: number): string {
  let out = "";
  let size = 0;
  for (const char of text) {
    if (size + char.length > max) break;
    out += char;
    size += char.length;
  }
  return out;
}

function unquote(value: string): string {
  const text = value.trim();
  if (
    text.length >= 2 &&
    ((text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith("'") && text.endsWith("'")))
  ) {
    return text.slice(1, -1);
  }
  return text;
}

function parseInlineList(value: string): string[] {
  const out: string[] = [];
  let current = "";
  let quote: string | null = null;
  for (const char of value) {
    if (quote !== null) {
      if (char === quote) quote = null;
      else current += char;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === ",") {
      const item = current.trim();
      if (item !== "") out.push(item);
      current = "";
      continue;
    }
    current += char;
  }
  const item = current.trim();
  if (item !== "") out.push(item);
  return out;
}

function splitAliases(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  const values = Array.isArray(value) ? value : value.split(",");
  const out: string[] = [];
  for (const entry of values) {
    const alias = entry.trim();
    if (alias !== "") out.push(alias);
  }
  return out;
}

function splitTagList(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  const values = Array.isArray(value) ? value : [value];
  const out: string[] = [];
  for (const entry of values) {
    for (const part of entry.split(/[,\s]+/)) {
      const tag = part.trim().replace(/^#/, "");
      if (tag !== "") out.push(tag);
    }
  }
  return out;
}

/**
 * Reads a YAML-like front-matter block at the top of a note. The block itself
 * is skipped from the body; tags and aliases are returned when present.
 */
export function parseFrontMatter(text: string): NoteParts {
  const source = safeNoteText(text);
  const lines = source.split(/\r?\n/);
  const first = (lines[0] ?? "").replace(/^\uFEFF/, "").trim();
  if (first !== "---") {
    return {
      properties: {},
      tags: [],
      aliases: [],
      body: source,
      bodyStartLine: 1,
    };
  }

  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === "---" || line === "...") {
      end = i;
      break;
    }
  }
  if (end === -1) {
    return {
      properties: {},
      tags: [],
      aliases: [],
      body: source,
      bodyStartLine: 1,
    };
  }

  const properties: Record<string, string | string[]> = {};
  let currentKey: string | null = null;
  for (let i = 1; i < end; i++) {
    const line = lines[i];
    if (line.trim() === "" || line.trim().startsWith("#")) continue;

    const listItem = /^\s*-\s*(.*)$/.exec(line);
    if (listItem && currentKey !== null) {
      const value = unquote(listItem[1]);
      const existing = ownValue(properties, currentKey);
      if (Array.isArray(existing)) existing.push(value);
      else if (existing === undefined || existing === "") {
        setOwnValue(properties, currentKey, [value]);
      } else {
        setOwnValue(properties, currentKey, [existing, value]);
      }
      continue;
    }

    const pair = /^([\p{L}\p{M}\p{N}_-]+)\s*:\s*(.*)$/u.exec(line);
    if (pair) {
      const key = pair[1];
      const raw = pair[2].trim();
      currentKey = key;
      if (raw === "") {
        setOwnValue(properties, key, []);
      } else if (raw.startsWith("[") && raw.endsWith("]")) {
        setOwnValue(properties, key, parseInlineList(raw.slice(1, -1)));
      } else {
        setOwnValue(properties, key, unquote(raw));
      }
      continue;
    }
    currentKey = null;
  }

  const tags = splitTagList(ownValue(properties, "tags"));
  const aliases = splitAliases(
    ownValue(properties, "aliases") ?? ownValue(properties, "alias"),
  );
  const body = lines.slice(end + 1).join("\n");
  return {
    properties,
    tags,
    aliases,
    body,
    bodyStartLine: end + 2,
  };
}

function mapOutsideInlineCode(text: string, change: (part: string) => string): string {
  const out: string[] = [];
  const pattern = /(`+)([^`]*?)\1/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    out.push(change(text.slice(last, match.index)));
    out.push(match[0]);
    last = match.index + match[0].length;
  }
  out.push(change(text.slice(last)));
  return out.join("");
}

function embedName(inner: string): string {
  const target = inner.split("|")[0].split("#")[0].trim();
  if (target === "") return "";
  const parts = target.split(/[\\/]/);
  return parts[parts.length - 1] ?? target;
}

function wikiWords(inner: string): string {
  const pipe = inner.indexOf("|");
  if (pipe !== -1) {
    const shown = inner.slice(pipe + 1).trim();
    if (shown !== "") return shown;
  }
  const target = inner.split("|")[0].split("#")[0].trim();
  return target.replace(/\.md$/i, "");
}

function plainInline(text: string): string {
  return mapOutsideInlineCode(text, (part) => {
    const visible = part
      // T86-01: a comment is hidden on purpose, so its marks and words are dropped.
      .replace(/%%[\s\S]*?%%/g, "")
      .replace(/!\[\[([^\]]+)\]\]/g, (_whole, inner: string) => embedName(inner))
      .replace(/\[\[([^\]]+)\]\]/g, (_whole, inner: string) => wikiWords(inner))
      // T86-01: Markdown pictures, links and footnotes read as their words.
      .replace(/!\[([^\]]*)\]\(([^)]*)\)/g, (_whole, alt: string, target: string) => {
        const shown = alt.trim();
        if (shown !== "") return shown;
        const url = target.trim().split(/[ \t]+/)[0] ?? "";
        return embedName(url);
      })
      .replace(/\[([^\]]*)\]\(([^)]*)\)/g, (_whole, label: string) => label)
      .replace(/\[\^[^\]]*\]/g, "")
      // T86-01: highlights and emphasis lose their marks; marks inside a word stay.
      .replace(/==([^=\n]+)==/g, "$1")
      .replace(/\*\*([^*\n]+)\*\*/g, "$1")
      .replace(/__([^_\n]+)__/g, "$1")
      .replace(/(?<![\p{L}\p{N}_])\*([^*\n]+)\*(?![\p{L}\p{N}_])/gu, "$1")
      .replace(/(?<![\p{L}\p{N}_])_([^_\n]+)_(?![\p{L}\p{N}_])/gu, "$1");
    return visible.replace(/[ \t]{2,}/g, " ");
  });
}

function fenceMarker(line: string): { char: string; length: number } | null {
  const match = /^ {0,3}(`{3,}|~{3,})/.exec(line);
  if (!match) return null;
  return { char: match[1][0], length: match[1].length };
}

function closesFence(line: string, fence: { char: string; length: number }): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  return (
    match !== null &&
    match[1][0] === fence.char &&
    match[1].length >= fence.length
  );
}

/**
 * Plain text of a note for a pack: front matter is dropped, wikilinks show
 * their words, embeds show their file's name, and task boxes lose their box.
 * Code blocks and inline code are left as written.
 */
export function cleanNoteText(text: string): string {
  const parts = parseFrontMatter(text);
  const lines = parts.body.split(/\r?\n/);
  const out: string[] = [];
  let fence: { char: string; length: number } | null = null;

  for (const line of lines) {
    if (fence !== null) {
      out.push(line);
      if (closesFence(line, fence)) fence = null;
      continue;
    }
    const marker = fenceMarker(line);
    if (marker !== null) {
      fence = marker;
      out.push(line);
      continue;
    }
    let processed = mapOutsideInlineCode(line, plainInline);
    processed = processed.replace(/^(\s*[-*+]\s+)\[[ xX]\]\s+/, "$1");
    out.push(processed);
  }

  return out.join("\n");
}

/** All tags in a note: front-matter tags plus inline #tags outside code. */
export function tagsFromNote(text: string): string[] {
  const parts = parseFrontMatter(text);
  const found = new Set(parts.tags);
  const lines = parts.body.split(/\r?\n/);
  let fence: { char: string; length: number } | null = null;
  for (const line of lines) {
    if (fence !== null) {
      if (closesFence(line, fence)) fence = null;
      continue;
    }
    const marker = fenceMarker(line);
    if (marker !== null) {
      fence = marker;
      continue;
    }
    const outside = line.replace(/(`+)([^`]*?)\1/g, " ");
    for (const match of outside.matchAll(/(^|\s)#([A-Za-z0-9_/-]+)/g)) {
      found.add(match[2]);
    }
  }
  return [...found];
}

export interface ScannedNote {
  items: FoundItem[];
  /** Lines with words in them that became no part of an item. */
  leftOut: number;
}

/** Whether a line holds a letter or a number, so blank lines, rule lines and lone marks are not counted. */
export function hasWords(line: string): boolean {
  return /[\p{L}\p{N}]/u.test(line);
}

/** Why a line is left out, by how the pack asks for its files to be read. */
const LEFT_OUT_WHY = {
  notes: {
    one: "because it is not a bullet point or a numbered line",
    many: "because they are not bullet points or numbered lines",
  },
  paragraphs: {
    one: "because it is part of code or a picture, or a link's address",
    many: "because they are code, pictures or the addresses of links",
  },
  written: {
    one: 'because it does not start with "- "',
    many: 'because they do not start with "- "',
  },
};

/** One plain line for a file that lost lines, or null when it lost none. Never the words themselves. */
export function leftOutLine(
  path: string,
  items: number,
  leftOut: number,
  readAs: ReadAs | null = "notes",
): string | null {
  if (!(leftOut > 0)) return null;
  const name = path.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();
  const why = LEFT_OUT_WHY[readAs ?? "written"];
  return `${name}: ${items} ${items === 1 ? "item" : "items"}, ${leftOut} ${
    leftOut === 1 ? `line left out ${why.one}` : `lines left out ${why.many}`
  }`;
}

/**
 * Finds list items in a note. Front matter, fenced code blocks, rule lines and
 * callout lines are never scanned. Task boxes become plain items.
 */
export function findListItems(text: string, kind = "note"): FoundItem[] {
  return scanNote(text, kind).items;
}

const QUOTE = /^ {0,3}(?:>[ \t]?)+/;
const HEADING_WORDS = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const MAX_HEADING = 200;
const LINK_ADDRESS = /^ {0,3}\[[^\]]+\]:[ \t]*<?[a-z][a-z0-9+.-]*:\/\//i;
/** A one-line paragraph longer than this, with a rule straight under it, is a paragraph and not a title. */
const TITLE_CHARS = 100;

/** The words of a quoted line, without its marks or a callout's name. Other lines come back as they are. */
function unquoted(line: string): string {
  return QUOTE.test(line) ? line.replace(QUOTE, "").replace(/^\[![^\]]*\][+-]?[ \t]*/, "") : line;
}

/** The row of dashes under a table's first row. */
function isTableRule(line: string): boolean {
  return line.includes("|") && line.includes("-") && /^[ \t|:-]+$/.test(line);
}

/** The cells of one row of a table. A bar inside code, or one written \\|, is a part of its cell. */
function tableCells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return (inner.match(/(?:`[^`]*`|\\.|[^|])+|(?<=\||^)(?=\||$)/g) ?? []).map((cell) => plainInline(cell.replace(/\\\|/g, "|")).trim());
}

/** A row in words: its first cell, then each of the others under the name of its column. */
function rowWords(columns: string[] | null, cells: string[]): string {
  return cells.map((cell, i) => {
    if (cell === "") return "";
    const name = i === 0 ? "" : columns?.[i] ?? "";
    return `${name === "" ? "" : `${name}: `}${cell}`.replace(/[.;,]$/, "");
  }).filter((words) => words !== "").join(". ");
}

/** The headings over an item, the widest first. The one title over a whole file says nothing about a part of it. */
function headingPath(headings: string[]): string | null {
  const named = headings.filter((h) => h !== "");
  const path = (named.length > 1 && headings[0] !== "" ? named.slice(1) : named).join(" › ");
  return path === "" ? null : clipName(path, MAX_HEADING);
}

/** Where an item was found, as it is kept with it: the file, the headings it stands under, and the line. */
export function passageOf(file: string, item: { line: number; heading?: string | null }): string {
  return `${file.replace(/ › /g, " > ")}${item.heading ? ` › ${item.heading}` : ""}:${item.line}`;
}

/** The file's name out of a place, without its headings and its line. Null when it is no such place. */
export function fileOfPassage(passage: string): string | null {
  const place = /^(.*?)(?: › .*)?:\d+$/s.exec(passage);
  return place === null || place[1] === "" ? null : place[1];
}

/** A line that holds pictures and nothing else, whether or not they are links. */
function isPictures(line: string): boolean {
  if (!line.includes("![")) return false;
  const rest = line.replace(/!\[\[[^\]]*\]\]/g, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[[ \t]*\]\([^)]*\)/g, "");
  return !hasWords(rest);
}

/** A paragraph's wrapped lines as one, read by the same rules for links and marks as a list item. */
function paragraphText(lines: string[]): string {
  const joined = lines.join(" ");
  // The rules look from each "[" to the end, so a long run of them is read line by line, as a list is.
  const brackets = joined.split("[").length - 1;
  return (brackets * joined.length <= 100_000 ? plainInline(joined) : lines.map(plainInline).join(" ")).trim();
}

/**
 * Whether reading a file would take minutes. The reading rules look from each "[" to the end of
 * its line, so a line with thousands of them costs far more than its length. No real note comes near this.
 */
export function tangled(text: string): boolean {
  let work = 0;
  for (const line of text.split("\n")) {
    let brackets = 0;
    for (let at = line.indexOf("["); at !== -1; at = line.indexOf("[", at + 1)) brackets++;
    // An ordinary line, even one full of links, costs too little to count.
    const cost = brackets * line.length;
    if (cost > 20_000) work += cost;
    if (work > 20_000_000) return true;
  }
  return false;
}

/**
 * The same items, with a count of the lines left out: headings, paragraphs, quoted blocks and
 * lines inside a code block. Lines with no words in them, code fences and front matter are not counted.
 *
 * With `paragraphs`, each paragraph is an item too, its wrapped lines joined, and so are the words of a
 * quoted block and each row of a table, with the names of its columns. A task keeps whether it is done.
 * Code, pictures on their own and link addresses are still left out. Every item knows the headings it stands under.
 */
export function scanNote(text: string, kind = "note", { paragraphs = false }: { paragraphs?: boolean } = {}): ScannedNote {
  const source = safeNoteText(text).replace(/^\uFEFF/, "");
  const itemKind = typeof kind === "string" ? kind : "note";
  const parts = parseFrontMatter(source);
  const lines = source.split(/\r?\n/);
  const items: FoundItem[] = [];
  let leftOut = 0;
  let current: { line: number; parts: string[] } | null = null;
  let fence: { char: string; length: number } | null = null;
  let prose: { line: number; parts: string[] } | null = null;
  let inTable = false;
  let columns: string[] | null = null;
  let inQuote = false;
  const headings: string[] = [];
  const add = (line: number, words: string): void => { items.push({ line, kind: itemKind, text: words, heading: headingPath(headings) }); };
  /** A title stands over what follows it, until one of its own size or larger. */
  const under = (level: number, words: string): void => {
    headings.length = Math.min(headings.length, level - 1);
    while (headings.length < level - 1) headings.push("");
    headings.push(plainInline(words).replace(/[ \t]+#+[ \t]*$/, "").trim());
  };

  const flush = () => {
    if (prose !== null) {
      const words = paragraphText(prose.parts);
      if (hasWords(words)) add(prose.line, words);
      else leftOut += prose.parts.length;
      prose = null;
    }
    if (current === null) return;
    const joined = current.parts.join(" ").trim();
    if (joined !== "") add(current.line, joined);
    current = null;
  };

  /** At an underline: one short line straight above it was a title. True when it was. */
  const dropTitle = (longest: number, level: number): boolean => {
    if (prose === null || prose.parts.length !== 1 || prose.parts[0].length > longest) return false;
    under(level, prose.parts[0]);
    prose = null;
    return true;
  };

  const readProse = (raw: string, at: number) => {
    const quoted = QUOTE.test(raw);
    let line = unquoted(raw);
    if (quoted !== inQuote) {
      flush();
      inTable = false;
      inQuote = quoted;
    }
    if (line.trim() === "") {
      flush();
      inTable = false;
      return;
    }
    if (!hasWords(line)) {
      if (!/^ {0,3}=+[ \t]*$/.test(line) || !dropTitle(Infinity, 1)) flush();
      return;
    }
    if (line.includes("|") && (inTable || /^[ \t]*\|/.test(line) || isTableRule(unquoted(lines[at + 1] ?? "")))) {
      flush();
      const cells = tableCells(line);
      if (!inTable && isTableRule(unquoted(lines[at + 1] ?? ""))) columns = cells;
      else {
        const row = rowWords(columns, cells);
        if (hasWords(row)) add(at + 1, row);
        else leftOut += 1;
      }
      inTable = true;
      return;
    }
    inTable = false;
    columns = null;
    const title = HEADING_WORDS.exec(line);
    if (title) {
      flush();
      under(title[1].length, title[2]);
      return;
    }
    if (isPictures(line) || LINK_ADDRESS.test(line)) {
      flush();
      leftOut += 1;
      return;
    }
    // A list inside a quoted block: each of its lines starts a note of its own.
    const quotedItem = quoted ? /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[^\]]\][ \t]+)?(.*)$/.exec(line) : null;
    if (quotedItem) {
      flush();
      line = quotedItem[1];
    }
    const words = line.replace(/^ {0,3}\[\^[^\]]+\]:/, "").replace(/\\$/, "").trim();
    if (prose === null) prose = { line: at + 1, parts: [words] };
    else prose.parts.push(words);
  };

  for (let i = parts.bodyStartLine - 1; i < lines.length; i++) {
    const line = lines[i];
    if (fence !== null) {
      if (closesFence(line, fence)) fence = null;
      else if (hasWords(line)) leftOut += 1;
      continue;
    }
    const marker = fenceMarker(line);
    if (marker !== null) {
      flush();
      fence = marker;
      continue;
    }

    if (/^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line)) {
      if (!/^ {0,3}-+[ \t]*$/.test(line) || !dropTitle(TITLE_CHARS, 2)) flush();
      continue;
    }

    const item = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(.*)$/.exec(line);
    if (item) {
      flush();
      let first = item[1].trim();
      // A link whose words are one letter, "[a](...)", is no box.
      const box = /^\[[^\]]\](?![(\[])\s*(.*)$/.exec(first);
      if (box) first = `${paragraphs && hasWords(box[1]) ? (/^\[ \]/.test(first) ? "To do: " : /^\[x\]/i.test(first) ? "Done: " : "") : ""}${box[1].trim()}`;
      current = {
        line: i + 1,
        parts: first === "" ? [] : [plainInline(first)],
      };
      continue;
    }

    if (current !== null && /^(?: {2,}|\t)/.test(line)) {
      const continuation = line.trim();
      if (continuation !== "") current.parts.push(plainInline(continuation));
      continue;
    }

    if (paragraphs) {
      if (current !== null) flush();
      readProse(line, i);
      continue;
    }
    flush();
    if (hasWords(line)) leftOut += 1;
    const title = HEADING_WORDS.exec(line);
    if (title) under(title[1].length, title[2]);
  }
  flush();
  return { items, leftOut };
}

function expectedText(value: unknown, field: string, max: number): string {
  if (typeof value !== "string") throw new Error(`${field} must be text`);
  if (value.trim() === "") throw new Error(`${field} must not be empty`);
  if (value.includes("\0")) throw new Error(`${field} is not valid`);
  if (value.length > max) {
    throw new Error(`${field} must be at most ${max} characters`);
  }
  return value;
}

function folderName(root: string, chosen: unknown): string {
  if (chosen !== undefined) {
    const text = expectedText(chosen, "pack name", MAX_NAME_CHARS).trim();
    if (text === "") throw new Error("pack name must not be empty");
    return text;
  }
  const raw = basename(root).replace(/[\r\n]+/g, " ").trim();
  const name = raw === "" ? "Notes" : raw;
  return clipName(name, MAX_NAME_CHARS);
}

function pathValidForPack(path: string): boolean {
  return (
    path.length > 0 &&
    path.length <= MAX_PATH_CHARS &&
    path.endsWith(".md") &&
    !path.startsWith("/") &&
    !/^[A-Za-z]:/.test(path) &&
    !path.includes("\\") &&
    !path.includes("..") &&
    !path.includes("\0")
  );
}

/**
 * Lists the Markdown files under a folder and returns the pack.json content
 * the pack format needs. Hidden folders and links are not followed. Files over
 * the pack's count or size limits are left out and listed in skipped.
 */
export function packFromFolder(folder: string, options: FromFolderOptions): PackFromFolder {
  if (typeof folder !== "string" || folder.trim() === "") {
    throw new Error("the notes folder path must be text");
  }
  if (folder.includes("\0")) throw new Error("the notes folder path is not valid");
  if (options === null || typeof options !== "object") {
    throw new Error("the pack options must be an object");
  }
  let lifeValue: unknown;
  let confidentialValue: unknown;
  let projectValue: unknown;
  let nameValue: unknown;
  let paragraphsValue: unknown;
  try {
    if (Array.isArray(options)) throw new Error("the pack options must be an object");
    const opts = options as unknown as Record<string, unknown>;
    const read = (key: string): unknown =>
      Object.prototype.hasOwnProperty.call(opts, key) ? opts[key] : undefined;
    lifeValue = read("life");
    confidentialValue = read("confidential");
    projectValue = read("project");
    nameValue = read("name");
    paragraphsValue = read("paragraphs");
  } catch (error) {
    if (error instanceof Error && error.message === "the pack options must be an object") {
      throw error;
    }
    throw new Error("the pack options cannot be read");
  }
  if (lifeValue !== "work" && lifeValue !== "personal") {
    throw new Error('life must be "work" or "personal"');
  }
  if (typeof confidentialValue !== "boolean") {
    throw new Error("confidential must be true or false");
  }
  if (paragraphsValue !== undefined && typeof paragraphsValue !== "boolean") {
    throw new Error("paragraphs must be true or false");
  }
  let project: string | null = null;
  if (projectValue !== undefined && projectValue !== null) {
    project = expectedText(projectValue, "project", MAX_PROJECT_CHARS);
  }

  const root = resolve(folder);
  let rootInfo;
  try {
    rootInfo = lstatSync(root);
  } catch {
    throw new Error("the notes folder cannot be read");
  }
  if (rootInfo.isSymbolicLink()) {
    throw new Error("the notes folder is a symbolic link");
  }
  if (!rootInfo.isDirectory()) throw new Error("the notes folder is not a folder");

  const name = folderName(root, nameValue);
  const entries: PackFileEntry[] = [];
  const skipped: SkippedFile[] = [];
  let bytes = 0;

  const walk = (dir: string, prefix: string): void => {
    let children;
    try {
      children = readdirSync(dir, { withFileTypes: true });
    } catch {
      throw new Error("the notes folder cannot be read");
    }
    children.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const child of children) {
      if (child.name.startsWith(".")) continue;
      const relative = prefix === "" ? child.name : `${prefix}/${child.name}`;
      const full = join(dir, child.name);

      if (child.isSymbolicLink()) {
        skipped.push({ path: relative, reason: "symbolic link not followed" });
        continue;
      }
      if (child.isDirectory()) {
        walk(full, relative);
        continue;
      }
      if (!child.isFile()) continue;
      if (!child.name.endsWith(".md")) continue;

      if (!pathValidForPack(relative)) {
        skipped.push({ path: relative, reason: "path is not valid for a pack" });
        continue;
      }

      let info;
      try {
        info = lstatSync(full);
      } catch {
        skipped.push({ path: relative, reason: "cannot be read" });
        continue;
      }
      if (info.isSymbolicLink()) {
        skipped.push({ path: relative, reason: "symbolic link not followed" });
        continue;
      }
      if (!info.isFile()) continue;
      if (info.size > MAX_FILE_BYTES) {
        skipped.push({ path: relative, reason: "over 1 MB" });
        continue;
      }
      if (entries.length >= MAX_FILES) {
        skipped.push({ path: relative, reason: "over the 500 file limit" });
        continue;
      }
      if (bytes + info.size > MAX_TOTAL_BYTES) {
        skipped.push({ path: relative, reason: "over the 20 MB pack limit" });
        continue;
      }
      try {
        const handle = openSync(full, "r");
        try {
          closeSync(handle);
        } catch {
          // The file was opened for reading; closing is all that is left.
        }
      } catch {
        skipped.push({ path: relative, reason: "cannot be read" });
        continue;
      }

      entries.push({ path: relative, kind: "note" });
      bytes += info.size;
    }
  };

  walk(root, "");

  if (entries.length === 0) {
    throw new Error("no Markdown files were found in the folder");
  }

  const manifest: PackManifest = {
    packVersion: 1,
    name,
    ...(project === null ? {} : { project }),
    life: lifeValue as Life,
    confidential: confidentialValue,
    readAs: paragraphsValue === true ? "paragraphs" : "notes",
    files: entries,
  };
  return { manifest, skipped, bytes };
}

export const fromFolder = packFromFolder;
