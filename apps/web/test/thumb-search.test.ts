// Search and the item reader keep raw controls thumb-sized: each raw <button>
// or <a> carries one of the design system's 44 px tap-size classes. The Search
// filter row may scroll sideways inside itself; no other Search row does.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TAP_CLASSES = ["min-h-tap", "size-11", "h-11", "size-12", "h-12"];
const FILES = ["screens/Search.tsx", "item-reader.tsx", "item-correct.tsx"];

function source(name: string): string {
  return readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");
}

function skipString(text: string, start: number): number {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === "\\") i += 2;
    else if (text[i] === quote) return i + 1;
    else i++;
  }
  return text.length;
}

function tagEnd(text: string, start: number): number {
  let i = start + 1;
  let braces = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(text, i);
      continue;
    }
    if (c === "{") braces++;
    else if (c === "}") braces = Math.max(0, braces - 1);
    else if (c === ">" && braces === 0) return i;
    i++;
  }
  return -1;
}

function matchingBrace(text: string, open: number): number {
  let i = open + 1;
  let depth = 1;
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(text, i);
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return text.length - 1;
}

function stringLiterals(expr: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < expr.length) {
    const c = expr[i];
    if (c === '"' || c === "'" || c === "`") {
      const end = skipString(expr, i);
      out.push(expr.slice(i + 1, Math.max(i + 1, end - 1)));
      i = end;
      continue;
    }
    i++;
  }
  return out;
}

function classTokens(tag: string): string[] {
  const attr = /\bclassName\s*=\s*/.exec(tag);
  if (!attr) return [];
  const start = attr.index + attr[0].length;
  if (tag[start] === '"' || tag[start] === "'") {
    const end = skipString(tag, start);
    return tag.slice(start + 1, end - 1).split(/\s+/).filter(Boolean);
  }
  if (tag[start] !== "{") return [];
  const close = matchingBrace(tag, start);
  return stringLiterals(tag.slice(start + 1, close))
    .flatMap((value) => value.split(/\s+/))
    .filter(Boolean);
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (text[i] === "\n") line++;
  return line;
}

test("raw controls on Search and the item reader carry a 44 px tap size class", () => {
  const findings: string[] = [];
  let checked = 0;

  for (const file of FILES) {
    const text = source(file);
    for (const match of text.matchAll(/<(button|a)(?=[\s/>])/g)) {
      const start = match.index ?? 0;
      const end = tagEnd(text, start);
      if (end === -1) continue;
      const tag = text.slice(start, end + 1);
      const tokens = classTokens(tag);
      if (tokens.some((token) => TAP_CLASSES.includes(token))) {
        checked++;
        continue;
      }
      const snippet = tag.replace(/\s+/g, " ").trim();
      findings.push(`${file}:${lineAt(text, start)} <${match[1]}> has no ${TAP_CLASSES.join("/")} class: ${snippet}`);
    }
  }

  assert.ok(checked + findings.length > 0, "expected to find raw <button> or <a> tags on Search or the item reader");
  assert.equal(findings.length, 0, `Raw controls without a 44 px tap size:\n${findings.join("\n")}`);
});

test("only the named Search filter row scrolls sideways inside itself", () => {
  const search = source("screens/Search.tsx");
  const rows = [...search.matchAll(/<div\b[^>]*className=\{?["'`][^"'`]*overflow-x-auto[^"'`]*/g)];
  assert.equal(rows.length, 1);
  assert.match(rows[0]![0], /search-filter-row/);
});
