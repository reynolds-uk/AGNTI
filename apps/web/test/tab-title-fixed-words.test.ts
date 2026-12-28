// The browser tab's title everywhere in the web app: fixed words only, never anything from the record.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PROJECTS_TAB_TITLE,
  projectPageTabTitle,
} from "../src/project-page-model.ts";

const SRC = fileURLToPath(new URL("../src", import.meta.url));

function sourceFiles(dir: string = SRC): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name === "gallery") continue;
      out.push(...sourceFiles(join(dir, entry.name)));
      continue;
    }
    if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

const ASSIGNMENT = /\bdocument\s*(?:\.\s*title|\[\s*[^\]]+\s*\])\s*=(?![=>])\s*([^;]*?)\s*;?\s*$/;
const STRING_LITERAL = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')$/;
const CAPITAL_CONSTANT = /^[A-Z][A-Z0-9_]*$/;
const CONSTANT_MAP_LOOKUP = /^[A-Z][A-Z0-9_]*\s*\[[^\]]+\]$/;
const PAGE_TITLE_CALL = /^pageTitle\s*\([^)]*\)$/;

function allowedTitleSource(expression: string): boolean {
  return STRING_LITERAL.test(expression)
    || CAPITAL_CONSTANT.test(expression)
    || CONSTANT_MAP_LOOKUP.test(expression)
    || PAGE_TITLE_CALL.test(expression);
}

test("a project's page shows the fixed tab title Project · AGNTI, whatever the project is called", () => {
  assert.equal(PROJECTS_TAB_TITLE, "Projects · AGNTI");
  assert.equal(projectPageTabTitle(), "Project · AGNTI");
  const model = readFileSync(join(SRC, "project-page-model.ts"), "utf8");
  assert.match(model, /export function projectPageTabTitle\(\): string/);
  const page = readFileSync(join(SRC, "project-page.tsx"), "utf8");
  assert.doesNotMatch(page, /projectPageTabTitle\(pageName\)/);
});

test("every document.title assignment uses fixed words, a capital constant, a constant map or pageTitle", () => {
  const files = sourceFiles().sort();
  assert.ok(files.length > 0, "expected web source files to check");
  const bad: string[] = [];
  for (const file of files) {
    const rel = relative(SRC, file).split(sep).join("/");
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    for (let index = 0; index < lines.length; index++) {
      const trimmed = lines[index]!.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) continue;
      const match = ASSIGNMENT.exec(lines[index]!);
      if (!match) continue;
      const expression = match[1]!.trim();
      if (!allowedTitleSource(expression)) {
        bad.push(`${rel}:${index + 1}: ${trimmed}`);
      }
    }
  }
  assert.deepEqual(bad, [], `document.title may only come from fixed words:\n${bad.join("\n")}`);
});
