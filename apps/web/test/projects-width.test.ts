// Projects is a single list, so it keeps the reading width on a desk like Work and System.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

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

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (text[i] === "\n") line++;
  return line;
}

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, "");
}

function hasProp(tag: string, name: string): boolean {
  let i = 0;
  while (i < tag.length) {
    const c = tag[i];
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(tag, i);
      continue;
    }
    if (c === "{") {
      let depth = 1;
      i++;
      while (i < tag.length && depth > 0) {
        const inner = tag[i];
        if (inner === '"' || inner === "'" || inner === "`") {
          i = skipString(tag, i);
          continue;
        }
        if (inner === "{") depth++;
        else if (inner === "}") depth--;
        i++;
      }
      continue;
    }
    if (/[A-Za-z_$]/.test(c) && (i === 0 || /[\s<]/.test(tag[i - 1] ?? ""))) {
      let end = i + 1;
      while (end < tag.length && /[\w$.-]/.test(tag[end] ?? "")) end++;
      const token = tag.slice(i, end);
      if (token === name) return true;
      i = end;
      continue;
    }
    i++;
  }
  return false;
}

test("Projects read across as a table where their list has room, and are one column where it has not", () => {
  const projects = stripComments(source("screens/Projects.tsx"));
  const pages: Array<{ line: number; tag: string }> = [];
  for (const match of projects.matchAll(/<Page\b/g)) {
    const at = match.index ?? 0;
    const end = tagEnd(projects, at);
    assert.ok(end > at, "the Page tag must close");
    pages.push({ line: lineAt(projects, at), tag: projects.slice(at, end + 1) });
  }
  assert.ok(pages.length > 0, "Projects must draw a Page");
  assert.ok(pages.every((page) => hasProp(page.tag, "wide")));
  assert.match(projects, /<div className="stands -mx-4"><StandHead title=\{group\.title\}/);
  assert.match(source("styles.css"), /\.stands \{ container-type: inline-size; \}[\s\S]*?@container \(min-width: 58rem\) \{\s*\.stand, \.stand-head \{ display: grid;/);
});
