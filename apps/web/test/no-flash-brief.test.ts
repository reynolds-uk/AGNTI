// The morning brief card's loading skeleton follows the shared timing rule:
// useShownLoading decides when it shows, once at the top of the card, and
// every skeleton is drawn under it.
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

test("the brief card calls useShownLoading once at the top of the component", () => {
  const brief = source("brief.tsx");
  assert.match(brief, /import\s*\{[^}]*\buseShownLoading\b[^}]*\}\s*from\s*"\.\/use-shown-loading\.ts"/);

  const calls = [...brief.matchAll(/\buseShownLoading\s*\(/g)];
  assert.equal(calls.length, 1, "useShownLoading must be called exactly once");

  const declaration = /const\s+([A-Za-z_$][\w$]*)\s*=\s*useShownLoading\s*\(/.exec(brief);
  assert.ok(declaration, "the hook call must be assigned to a variable");

  const componentStart = brief.indexOf("export function BriefCard(");
  assert.ok(componentStart >= 0, "BriefCard component must exist");
  const callAt = calls[0]?.index ?? 0;
  assert.ok(callAt > componentStart, "the hook call must be inside BriefCard");

  const returnAt = brief.indexOf("return (", callAt);
  assert.ok(returnAt > callAt, "the hook call must come before rendering");
  assert.equal(openBracesBefore(brief, callAt).length <= 1, true, "the hook call must not sit inside a condition");
});

test("every skeleton on the brief card is drawn only while useShownLoading is true", () => {
  const brief = source("brief.tsx");
  const declaration = /const\s+([A-Za-z_$][\w$]*)\s*=\s*useShownLoading\s*\(/.exec(brief);
  assert.ok(declaration, "the brief card must call useShownLoading");
  const shown = declaration[1];

  const skeletons = [...brief.matchAll(/<Skeleton[A-Za-z0-9]*\b/g)];
  assert.ok(skeletons.length > 0, "expected the brief card to draw a loading skeleton");

  const findings: string[] = [];
  for (const match of skeletons) {
    const at = match.index ?? 0;
    const open = openBracesBefore(brief, at);
    const expression = open.length > 0 ? brief.slice(open[open.length - 1], at) : "";
    if (!new RegExp(`\\b${shown}\\b`).test(expression)) {
      findings.push(`apps/web/src/brief.tsx:${lineAt(brief, at)} draws ${match[0]} without ${shown}`);
    }
  }
  assert.deepEqual(findings, []);
});

test("the brief card keeps the skeleton while useShownLoading holds it", () => {
  const brief = source("brief.tsx");
  const declaration = /const\s+([A-Za-z_$][\w$]*)\s*=\s*useShownLoading\s*\(/.exec(brief);
  assert.ok(declaration, "the brief card must call useShownLoading");
  const shown = declaration[1];

  assert.match(
    brief,
    new RegExp(`\\bbriefSurface\\s*\\(\\s*\\{[\\s\\S]*?\\bloading\\s*:\\s*loading\\s*\\|\\|\\s*${shown}\\b`),
    "the surface must stay loading while the shown skeleton is held",
  );
});
