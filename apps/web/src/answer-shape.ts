// The shape of a written answer: headings, paragraphs, lists, tables, quotes and code, and the marks inside a line.
// Plain functions with no React. Nothing here ever makes a picture or runs what an answer holds: an answer is words.

/** Words that are drawn one way. */
export interface Run {
  text: string;
  strong?: true;
  em?: true;
  struck?: true;
  code?: true;
  /** A web or mail address the words stand for. */
  href?: string;
}

export type Align = "left" | "right" | "center";

export type Block =
  | { kind: "paragraph"; text: string }
  | { kind: "heading"; level: number; text: string }
  | { kind: "list"; start: number | null; items: Block[][] }
  | { kind: "code"; language: string; text: string }
  | { kind: "table"; head: string[]; align: Align[]; rows: string[][] }
  | { kind: "quote"; blocks: Block[] }
  | { kind: "rule" };

// An answer can hold anything, so no pattern here may try the same letters in more than one way: a long line would freeze the app.
const FENCE = /^(\s*)(`{3,}|~{3,})([^`]*)$/;
const HEADING = /^ {0,3}(#{1,6})(?:\s|$)/;
const RULE = /^ {0,3}(?:-(?:\s*-){2,}|\*(?:\s*\*){2,}|_(?:\s*_){2,})\s*$/;
const QUOTE = /^ {0,3}>\s?/;
const ITEM = /^(\s*)([-*+•]|\d{1,9}[.)])(?:\s+(.*)|)$/;
const TABLE_MARKS = /^[\s|:-]+$/;
const TABLE_CELL = /^:?-+:?$/;
/** Marks that turn the direction of writing. With them an address could be made to read as another one. */
const TURNERS = /[\u202a-\u202e\u2066-\u2069]/g;
const MAX_DEPTH = 6;
const MAX_COLUMNS = 40;

const blank = (line: string): boolean => line.trim() === "";
const indentOf = (line: string): number => line.length - line.trimStart().length;

/** Takes up to `n` spaces off the front of a line. */
function dedent(line: string, n: number): string {
  return line.slice(Math.min(n, indentOf(line)));
}

/** The words of a heading, without the hashes that may close it. */
function headingWords(line: string): string {
  const words = line.trimStart().replace(/^#+/, "").trim();
  let end = words.length;
  while (end > 0 && words[end - 1] === "#") end--;
  return end === 0 || end === words.length || /\s/.test(words[end - 1]!) ? words.slice(0, end).trimEnd() : words;
}

/** The cells of one table line. A bar behind a backslash or inside backticks is part of a cell. */
export function tableCells(line: string): string[] {
  let text = line.trim();
  if (text.startsWith("|")) text = text.slice(1);
  const cells: string[] = [];
  let cell = "";
  let code = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === "\\" && text[i + 1] === "|") { cell += "|"; i++; continue; }
    if (ch === "`") code = !code && text.indexOf("`", i + 1) !== -1;
    if (ch === "|" && !code) { cells.push(cell.trim()); cell = ""; continue; }
    cell += ch;
  }
  if (cell.trim() !== "") cells.push(cell.trim());
  return cells;
}

function startsTable(lines: string[], i: number): boolean {
  const next = lines[i + 1];
  if (next === undefined || !lines[i]!.includes("|") || !next.includes("-") || !TABLE_MARKS.test(next)) return false;
  const under = tableCells(next);
  return under.length >= 1 && under.length <= MAX_COLUMNS && under.every((cell) => TABLE_CELL.test(cell))
    && tableCells(lines[i]!).length === under.length && (under.length > 1 || next.includes("|"));
}

/** Whether a line ends the paragraph above it without an empty line between. */
function interrupts(lines: string[], i: number): boolean {
  const line = lines[i]!;
  if (FENCE.test(line) || (HEADING.test(line) && headingWords(line) !== "") || RULE.test(line) || QUOTE.test(line) || startsTable(lines, i)) return true;
  const item = ITEM.exec(line);
  return item !== null && (item[3] ?? "") !== "" && (!/\d/.test(item[2]!) || /^1[.)]/.test(item[2]!));
}

function readFence(lines: string[], i: number): { block: Block; next: number } {
  const [, lead, mark, after] = FENCE.exec(lines[i]!)!;
  const language = after!.trim().split(/\s/, 1)[0]!;
  const out: string[] = [];
  let at = i + 1;
  for (; at < lines.length; at++) {
    const close = /^\s*(`{3,}|~{3,})\s*$/.exec(lines[at]!);
    if (close && close[1]![0] === mark![0] && close[1]!.length >= mark!.length) { at++; break; }
    out.push(dedent(lines[at]!, lead!.length));
  }
  return { block: { kind: "code", language: language.slice(0, 40), text: out.join("\n") }, next: at };
}

function readTable(lines: string[], i: number): { block: Block; next: number } {
  const head = tableCells(lines[i]!);
  const align = tableCells(lines[i + 1]!).map((cell): Align =>
    cell.endsWith(":") ? (cell.startsWith(":") ? "center" : "right") : "left");
  const rows: string[][] = [];
  let at = i + 2;
  for (; at < lines.length && !blank(lines[at]!) && lines[at]!.includes("|"); at++) {
    const cells = tableCells(lines[at]!).slice(0, head.length);
    while (cells.length < head.length) cells.push("");
    rows.push(cells);
  }
  return { block: { kind: "table", head, align, rows }, next: at };
}

function readList(lines: string[], i: number, depth: number): { block: Block; next: number } {
  const first = ITEM.exec(lines[i]!)!;
  const base = first[1]!.length;
  const ordered = /\d/.test(first[2]!);
  const items: string[][] = [];
  let at = i;
  let offset = 0;
  while (at < lines.length) {
    const line = lines[at]!;
    if (blank(line)) {
      // An empty line stays in the list only when the list goes on after it.
      let ahead = at + 1;
      while (ahead < lines.length && blank(lines[ahead]!)) ahead++;
      if (ahead >= lines.length) break;
      const item = ITEM.exec(lines[ahead]!);
      const goesOn = indentOf(lines[ahead]!) >= base + 2
        || (item !== null && item[1]!.length >= base - 1 && /\d/.test(item[2]!) === ordered && !RULE.test(lines[ahead]!));
      if (!goesOn) break;
      items[items.length - 1]!.push("");
      at = ahead;
      continue;
    }
    const item = RULE.test(line) ? null : ITEM.exec(line);
    if (item !== null && item[1]!.length < base + 2) {
      if (item[1]!.length < base - 1 || /\d/.test(item[2]!) !== ordered) break;
      offset = item[1]!.length + item[2]!.length + 1;
      items.push([item[3] ?? ""]);
    } else if (indentOf(line) >= base + 2 && items.length > 0) {
      items[items.length - 1]!.push(dedent(line, offset));
    } else break;
    at++;
  }
  return {
    block: { kind: "list", start: ordered ? Number.parseInt(first[2]!, 10) : null, items: items.map((words) => readBlocks(words, depth + 1)) },
    next: at,
  };
}

function readBlocks(lines: string[], depth: number): Block[] {
  if (depth > MAX_DEPTH) {
    const text = lines.join("\n").trim();
    return text === "" ? [] : [{ kind: "paragraph", text }];
  }
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (blank(line)) { i++; continue; }
    let read: { block: Block; next: number } | null = null;
    const heading = HEADING.exec(line);
    const title = heading ? headingWords(line) : "";
    if (FENCE.test(line)) read = readFence(lines, i);
    else if (heading) read = title === "" ? null : { block: { kind: "heading", level: heading[1]!.length, text: title }, next: i + 1 };
    else if (RULE.test(line)) read = { block: { kind: "rule" }, next: i + 1 };
    else if (startsTable(lines, i)) read = readTable(lines, i);
    else if (QUOTE.test(line)) {
      let at = i;
      const inside: string[] = [];
      for (; at < lines.length && QUOTE.test(lines[at]!); at++) inside.push(lines[at]!.replace(QUOTE, ""));
      read = { block: { kind: "quote", blocks: readBlocks(inside, depth + 1) }, next: at };
    } else if (ITEM.test(line) && (ITEM.exec(line)![3] ?? "") !== "") read = readList(lines, i, depth);
    if (read !== null) { out.push(read.block); i = read.next; continue; }
    const words = [line];
    for (i++; i < lines.length && !blank(lines[i]!) && !interrupts(lines, i); i++) words.push(lines[i]!);
    out.push({ kind: "paragraph", text: words.join("\n") });
  }
  return out;
}

/** An answer as blocks, in the order they were written. Anything that is not a known shape stays a plain paragraph. */
export function answerShape(answer: unknown): Block[] {
  if (typeof answer !== "string") return [];
  return readBlocks(answer.replace(TURNERS, "").replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n"), 0);
}

const WORD = /[\p{L}\p{N}]/u;
const LINK = /^!?\[([^\[\]\n]{0,300})\]\( {0,3}<?((?:[^\s()<>]|\([^\s()<>]{0,200}\)){1,2000})>?(?: {1,3}(?:"[^"\n]{0,300}"|'[^'\n]{0,300}'))? {0,3}\)/;
const BARE = /^https?:\/\/[^\s<>"'`|\\\[\]]+/i;

/** An address that may be opened: the web or mail, with no name or password in it. Anything else is only words. */
export function openable(address: string): string | null {
  if (address.length > 2_000) return null;
  try {
    const url = new URL(address);
    if (url.protocol === "mailto:") return url.href;
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username !== "" || url.password !== "") return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Where a pair of marks closes, or -1. Words must sit against both marks. */
function closing(text: string, from: number, mark: string): number {
  if (from >= text.length || /\s/.test(text[from]!)) return -1;
  for (let i = from; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === "\\") { i++; continue; }
    if (ch === "`") {
      const end = text.indexOf("`", i + 1);
      if (end !== -1) { i = end; continue; }
    }
    if (!text.startsWith(mark, i)) continue;
    if (mark.length === 1 && (text[i + 1] === mark || text[i - 1] === mark)) {
      // A double mark inside a single one belongs to the words between.
      while (text[i + 1] === mark) i++;
      continue;
    }
    if (i === from || /\s/.test(text[i - 1]!)) continue;
    if ((mark === "*" || mark[0] === "_") && WORD.test(text[i + mark.length] ?? "")) continue;
    // A file name such as __init__.py keeps its marks.
    if (mark[0] === "_" && /^[./\\][\p{L}\p{N}]/u.test(text.slice(i + mark.length, i + mark.length + 3))) continue;
    // "***" at the end closes the inner mark first.
    return mark.length === 2 && text[i + 2] === mark[0] ? i + 1 : i;
  }
  return -1;
}

type Look = Omit<Run, "text" | "href">;

/** An address without the full stop or the bracket that belongs to the sentence round it. */
function bareAddress(found: string): string {
  let end = found.length;
  let open = 0;
  for (const ch of found) open += ch === "(" ? 1 : ch === ")" ? -1 : 0;
  for (; end > 0; end--) {
    const ch = found[end - 1]!;
    if (ch === ")" && open < 0) open++;
    else if (!".,;:!?*_~".includes(ch)) break;
  }
  return found.slice(0, end);
}

function readRuns(text: string, look: Look, writing: boolean, depth: number, out: Run[]): void {
  let plain = "";
  // A mark with no partner from here on has none further on either, so it is looked for once.
  const alone = new Set<string>();
  const add = (run: Run) => {
    if (run.text !== "") out.push(run);
  };
  const flush = () => { add({ text: plain, ...look }); plain = ""; };
  const link = (label: string, address: string) => {
    const href = openable(address);
    flush();
    if (href === null) add({ text: label === "" || label === address ? address : `${label} (${address})`, ...look });
    else add({ text: label === "" ? address : label, ...look, href });
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    const before = text[i - 1] ?? "";
    if (ch === "\\" && /[!-/:-@[-`{-~]/.test(text[i + 1] ?? "")) { plain += text[i + 1]!; i += 2; continue; }
    if (ch === "`") {
      const ticks = /^`+/.exec(text.slice(i))![0];
      let end = text.indexOf(ticks, i + ticks.length);
      while (end !== -1 && (text[end + ticks.length] === "`" || text[end - 1] === "`")) end = text.indexOf(ticks, end + ticks.length + 1);
      if (end === -1 && !(writing && ticks.length === 1)) { plain += ticks; i += ticks.length; continue; }
      const inside = text.slice(i + ticks.length, end === -1 ? undefined : end);
      flush();
      add({ text: inside.startsWith(" ") && inside.endsWith(" ") && inside.trim() !== "" ? inside.slice(1, -1) : inside, ...look, code: true });
      i = end === -1 ? text.length : end + ticks.length;
      continue;
    }
    if (ch === "[" || (ch === "!" && text[i + 1] === "[")) {
      const found = LINK.exec(text.slice(i));
      if (found) {
        // The words of a link are drawn plainly. A picture is never fetched: it is an address like any other.
        link(found[1]!.replace(/[*_`]+/g, "").trim(), found[2]!);
        i += found[0].length;
        continue;
      }
    }
    if (ch === "<") {
      const line = /^<br\s*\/?>/i.exec(text.slice(i));
      if (line) { plain += "\n"; i += line[0].length; continue; }
      const auto = /^<(https?:\/\/[^\s<>]+)>/i.exec(text.slice(i));
      if (auto) { link("", auto[1]!); i += auto[0].length; continue; }
    }
    if ((ch === "h" || ch === "H") && !WORD.test(before)) {
      const found = BARE.exec(text.slice(i));
      if (found) {
        const address = bareAddress(found[0]);
        link("", address);
        i += address.length;
        continue;
      }
    }
    if (ch === "*" || ch === "_" || ch === "~") {
      const double = text[i + 1] === ch;
      const mark = double ? ch + ch : ch;
      const opens = (ch !== "~" || double) && depth < 4 && (ch === "~" || double && ch === "*" || !WORD.test(before));
      const from = i + mark.length;
      let end = opens && !alone.has(mark) ? closing(text, from, mark) : -1;
      if (opens && end === -1 && from < text.length && !/\s/.test(text[from]!)) alone.add(mark);
      // While an answer is still being written its last bold words have no closing mark yet.
      const unfinished = end === -1 && writing && opens && mark === "**" && !/^\s/.test(text.slice(from));
      if (unfinished) end = text.length;
      if (end !== -1) {
        flush();
        readRuns(text.slice(from, end).replace(unfinished ? /\*+$/ : /$^/, ""),
          { ...look, ...(ch === "~" ? { struck: true as const } : double ? { strong: true as const } : { em: true as const }) }, writing, depth + 1, out);
        i = Math.min(text.length, end + mark.length);
        continue;
      }
      const all = new RegExp(`^\\${ch}+`).exec(text.slice(i))![0];
      plain += all;
      i += all.length;
      continue;
    }
    plain += ch;
    i++;
  }
  flush();
}

/** The marks inside one line or paragraph. `writing` is true only for the last block of an answer that is still coming. */
export function lineRuns(text: string, writing = false): Run[] {
  const out: Run[] = [];
  if (typeof text === "string") readRuns(text, {}, writing, 0, out);
  return out;
}
