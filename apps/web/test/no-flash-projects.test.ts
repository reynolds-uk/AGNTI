// Projects' loading skeletons follow the shared timing rule: useShownLoading decides
// when they show, once at the top of the screen, and every skeleton is drawn under it.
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

function openBracesBefore(text: string, target: number): number[] {
  const open: number[] = [];
  let i = 0;
  while (i < target) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") {
      const nl = text.indexOf("\n", i + 2);
      i = nl === -1 ? text.length : nl + 1;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2);
      i = close === -1 ? text.length : close + 2;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(text, i);
      continue;
    }
    if (c === "{") open.push(i);
    else if (c === "}") open.pop();
    i++;
  }
  return open;
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (text[i] === "\n") line++;
  return line;
}

test("Projects calls useShownLoading once at the top of the screen", () => {
  const projects = source("screens/Projects.tsx");
  assert.match(projects, /import\s*\{[^}]*\buseShownLoading\b[^}]*\}\s*from\s*"\.\.\/use-shown-loading\.ts"/);

  const calls = [...projects.matchAll(/\buseShownLoading\s*\(/g)];
  assert.equal(calls.length, 1, "useShownLoading must be called exactly once");

  const declaration = /const\s+([A-Za-z_$][\w$]*)\s*=\s*useShownLoading\s*\(/.exec(projects);
  assert.ok(declaration, "the hook call must be assigned to a variable");

  const componentStart = projects.indexOf("export function Projects(");
  assert.ok(componentStart >= 0, "Projects component must exist");
  const callAt = calls[0]?.index ?? 0;
  assert.ok(callAt > componentStart, "the hook call must be inside the Projects component");

  const returnAt = projects.indexOf("return (", callAt);
  assert.ok(returnAt > callAt, "the hook call must come before rendering");
  assert.equal(openBracesBefore(projects, callAt).length <= 1, true, "the hook call must not sit inside a condition");
});

test("every skeleton on Projects is drawn only while useShownLoading is true", () => {
  const projects = source("screens/Projects.tsx");
  const declaration = /const\s+([A-Za-z_$][\w$]*)\s*=\s*useShownLoading\s*\(/.exec(projects);
  assert.ok(declaration, "Projects must call useShownLoading");
  const shown = declaration[1];

  const skeletons = [...projects.matchAll(/<Skeleton[A-Za-z0-9]*\b/g)];
  assert.ok(skeletons.length > 0, "expected Projects to draw a loading skeleton");

  const findings: string[] = [];
  for (const match of skeletons) {
    const at = match.index ?? 0;
    const open = openBracesBefore(projects, at);
    const expression = open.length > 0 ? projects.slice(open[open.length - 1], at) : "";
    if (!new RegExp(`\\b${shown}\\b`).test(expression)) {
      findings.push(`apps/web/src/screens/Projects.tsx:${lineAt(projects, at)} draws ${match[0]} without ${shown}`);
    }
  }
  assert.deepEqual(findings, []);
});
