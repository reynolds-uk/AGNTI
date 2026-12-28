// Money is made in one place: apps/web/src/dates.ts (money). Every amount a person reads must come from it.
// This scan reads every source file under apps/web/src except gallery previews and dates.ts itself.
// It tells a hand-made amount from plain words like a field's hint by where the pound sign sits:
// a pound sign inside a quoted string, JSX text or a comment is ordinary wording a person reads,
// while a pound sign inside a template string or next to toFixed( is an amount built by hand.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "../src");

// Files outside this task's list that still build an amount by hand. Each entry needs
// // Flagged: hand-made amount
const ALLOWED = new Set<string>([]);

interface Span {
  start: number;
  end: number;
}

interface Scanned {
  templates: Span[];
  comments: Span[];
}

function skipQuoted(text: string, start: number): number {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length) {
    const c = text[i];
    if (c === "\\") i += 2;
    else if (c === quote) return i + 1;
    else if (c === "\n") return i;
    else i++;
  }
  return text.length;
}

function skipLineComment(text: string, start: number, comments: Span[]): number {
  const nl = text.indexOf("\n", start + 2);
  const end = nl === -1 ? text.length : nl;
  comments.push({ start, end });
  return end;
}

function skipBlockComment(text: string, start: number, comments: Span[]): number {
  const close = text.indexOf("*/", start + 2);
  const end = close === -1 ? text.length : close + 2;
  comments.push({ start, end });
  return end;
}

function scanExpression(text: string, start: number, found: Scanned): number {
  let i = start;
  let depth = 1;
  while (i < text.length) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") i = skipLineComment(text, i, found.comments);
    else if (c === "/" && text[i + 1] === "*") i = skipBlockComment(text, i, found.comments);
    else if (c === "'" || c === '"') i = skipQuoted(text, i);
    else if (c === "`") i = scanTemplate(text, i, found);
    else {
      if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) return i + 1;
      }
      i++;
    }
  }
  return text.length;
}

function scanTemplate(text: string, start: number, found: Scanned): number {
  let i = start + 1;
  while (i < text.length) {
    const c = text[i];
    if (c === "\\") i += 2;
    else if (c === "`") {
      found.templates.push({ start, end: i + 1 });
      return i + 1;
    } else if (c === "$" && text[i + 1] === "{") i = scanExpression(text, i + 2, found);
    else i++;
  }
  found.templates.push({ start, end: text.length });
  return text.length;
}

function lineOf(text: string, index: number): { line: number; snippet: string } {
  let line = 1;
  for (let i = 0; i < index; i++) if (text[i] === "\n") line++;
  const start = text.lastIndexOf("\n", index - 1) + 1;
  const endAt = text.indexOf("\n", index);
  const end = endAt === -1 ? text.length : endAt;
  return { line, snippet: text.slice(start, end).trim() };
}

function inside(spans: Span[], index: number): boolean {
  return spans.some((span) => index >= span.start && index < span.end);
}

/** Hand-made amounts in one source file, each with its file, line and reason. */
function handmadeAmounts(file: string, text: string): string[] {
  const found: Scanned = { templates: [], comments: [] };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const prev = i > 0 ? text[i - 1] : "";
    if (c === "/" && text[i + 1] === "/") i = skipLineComment(text, i, found.comments);
    else if (c === "/" && text[i + 1] === "*") i = skipBlockComment(text, i, found.comments);
    else if ((c === "'" || c === '"') && !/[A-Za-z]/.test(prev)) i = skipQuoted(text, i);
    else if (c === "`") i = scanTemplate(text, i, found);
    else i++;
  }

  const problems: string[] = [];
  for (let index = 0; index < text.length; index++) {
    if (text[index] !== "£") continue;
    if (inside(found.comments, index)) continue;
    const { line, snippet } = lineOf(text, index);
    if (inside(found.templates, index)) {
      problems.push(`${file}:${line}: pound sign in a template string: ${snippet}`);
      continue;
    }
    const lineStart = text.lastIndexOf("\n", index - 1) + 1;
    const lineEndAt = text.indexOf("\n", index);
    const lineText = text.slice(lineStart, lineEndAt === -1 ? text.length : lineEndAt);
    if (lineText.includes("toFixed(")) {
      problems.push(`${file}:${line}: pound sign beside toFixed(: ${snippet}`);
    }
  }
  return problems;
}

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name === "gallery") continue;
      files.push(...sourceFiles(join(dir, entry.name)));
    } else if (/\.(?:ts|tsx)$/.test(entry.name)) {
      files.push(join(dir, entry.name));
    }
  }
  return files.sort();
}

test("the scan tells plain words from amounts built by hand", () => {
  const plain = [
    'const hint = "Enter an amount from £0 to £50.";',
    'const card = <Field label="Most it may spend (£)" hint="Anything above £0 asks for your yes first." />;',
    "/** A cap in plain money: \"stops at £2.00\". */",
  ].join("\n");
  assert.deepEqual(handmadeAmounts("plain.tsx", plain), []);

  const built = [
    "const a = `£${(pence / 100).toFixed(2)}`;",
    'const b = "£" + (pence / 100).toFixed(2);',
  ].join("\n");
  const problems = handmadeAmounts("built.ts", built);
  assert.equal(problems.length, 2);
  assert.match(problems[0] ?? "", /^built\.ts:1:/);
  assert.match(problems[1] ?? "", /^built\.ts:2:/);
});

test("every amount in the app is written by money() in dates.ts", () => {
  const problems: string[] = [];
  for (const path of sourceFiles(SRC)) {
    const file = relative(SRC, path).split(sep).join("/");
    if (file === "dates.ts" || ALLOWED.has(file)) continue;
    problems.push(...handmadeAmounts(file, readFileSync(path, "utf8")));
  }
  assert.deepEqual(problems, [], `hand-made amounts found:\n${problems.join("\n")}`);
});
