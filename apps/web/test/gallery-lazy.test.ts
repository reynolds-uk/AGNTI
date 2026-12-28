// The gallery must stay out of the app's first download: nothing outside the
// gallery folder may import one of its files statically.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const GALLERY = join(SRC, "gallery");

function stripComments(text: string): string {
  let out = "";
  let quote: string | null = null;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (quote !== null) {
      out += c;
      if (c === "\\" && next !== undefined) {
        out += next;
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i++;
      continue;
    }
    if (c === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") { out += " "; i++; }
      continue;
    }
    if (c === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
        out += text[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < text.length) { out += "  "; i += 2; }
      continue;
    }
    if (c === "'" || c === '"' || c === "`") quote = c;
    out += c;
    i++;
  }
  return out;
}

function staticSpecifiers(text: string): string[] {
  const clean = stripComments(text);
  const specs: string[] = [];
  const keywords = /\b(import|export)\b/g;
  let match: RegExpExecArray | null;
  while ((match = keywords.exec(clean)) !== null) {
    const prev = clean[match.index - 1];
    if (prev !== undefined && /[\w$.]/.test(prev)) continue;
    const rest = clean.slice(keywords.lastIndex);
    if (match[1] === "import") {
      const first = rest.match(/^\s*(\S)/)?.[1];
      if (first === undefined || first === "(" || first === ".") continue;
      const sideEffect = /^\s*(["'])([^"']+)\1/.exec(rest);
      if (sideEffect) { specs.push(sideEffect[2]); continue; }
      const clause = /^\s+(?:type\s+)?[^;"']*?\bfrom\s*(["'])([^"']+)\1/.exec(rest);
      if (clause) specs.push(clause[2]);
    } else {
      const reexport = /^\s+(?:type\s+)?(?:\*|\{[^}]*\})[^;"']*?\bfrom\s*(["'])([^"']+)\1/.exec(rest);
      if (reexport) specs.push(reexport[2]);
    }
  }
  return specs;
}

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (resolve(path) === resolve(GALLERY)) continue;
      files.push(...sourceFiles(path));
    } else if (entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))) {
      files.push(path);
    }
  }
  return files.sort();
}

function importsGallery(file: string, specifier: string): boolean {
  if (!specifier.startsWith(".") && !specifier.startsWith("/")) return false;
  const target = specifier.startsWith("/")
    ? resolve(SRC, specifier.slice(1))
    : resolve(dirname(file), specifier);
  const rel = relative(GALLERY, target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

// Fault: the app statically imported the whole gallery, so opening the app downloaded all its made-up data; the gallery now loads only at /gallery.
test("no file outside the gallery imports a gallery file statically", () => {
  const violations: string[] = [];
  for (const file of sourceFiles(SRC)) {
    const source = readFileSync(file, "utf8");
    for (const specifier of staticSpecifiers(source)) {
      if (importsGallery(file, specifier)) {
        violations.push(`${relative(SRC, file)} statically imports ${specifier}`);
      }
    }
  }
  assert.deepEqual(violations, [], violations.join("\n"));
});

test("the app loads the gallery dynamically with a skeleton and a retry error", () => {
  const lazy = readFileSync(join(SRC, "lazy.tsx"), "utf8");
  assert.match(lazy, /import\(\s*["']\.\/gallery\/index\.tsx["']\s*\)/);
  assert.match(lazy, /export function Gallery\(\)/);
  assert.match(lazy, /<ShellLoading label="Loading the gallery" \/>/);
  assert.match(lazy, /<ErrorState\b[\s\S]*?onRetry=/);
  const app = readFileSync(join(SRC, "App.tsx"), "utf8");
  assert.match(app, /if \(frame\.kind === "gallery"\) return <Gallery \/>;/);
});
