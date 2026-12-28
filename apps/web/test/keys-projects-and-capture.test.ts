// Projects, a project's page and the capture sheet work from the keyboard alone:
// controls are real buttons or links, no positive tabIndex, and nothing removes
// the focus ring without a focus-visible class.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FILES = [
  "screens/Projects.tsx",
  "project-page.tsx",
  "project-rename.tsx",
  "sample.tsx",
  "start-rows.tsx",
  "first-day.tsx",
  "capture.tsx",
];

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

interface Tag {
  name: string;
  start: number;
  end: number;
  text: string;
}

function openingTags(text: string): Tag[] {
  const tags: Tag[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === "/" && text[i + 1] === "/") {
      const nl = text.indexOf("\n", i + 2);
      i = nl === -1 ? text.length : nl + 1;
      continue;
    }
    if (text[i] === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2);
      i = close === -1 ? text.length : close + 2;
      continue;
    }
    if (text[i] !== "<") {
      i++;
      continue;
    }
    const next = text[i + 1];
    const prev = i > 0 ? text[i - 1] : "";
    if (!next || !/[A-Za-z]/.test(next) || /[A-Za-z0-9_$)\]]/.test(prev)) {
      i++;
      continue;
    }
    const match = /^<([A-Za-z][A-Za-z0-9.]*)/.exec(text.slice(i, i + 80));
    if (!match) {
      i++;
      continue;
    }
    const end = tagEnd(text, i);
    if (end === -1) {
      i++;
      continue;
    }
    tags.push({ name: match[1]!, start: i, end, text: text.slice(i, end + 1) });
    i = end + 1;
  }
  return tags;
}

interface Attr {
  kind: "string" | "expr" | "raw";
  raw: string;
  text: string;
}

function attrOf(tagText: string, name: string): Attr | null {
  const re = new RegExp(`(?:^|[\\s{])${name}\\s*=\\s*`);
  const match = re.exec(tagText);
  if (!match) return null;
  const start = match.index + match[0].length;
  const first = tagText[start];
  if (first === '"' || first === "'") {
    const end = skipString(tagText, start);
    return { kind: "string", raw: tagText.slice(start + 1, end - 1), text: tagText.slice(start, end) };
  }
  if (first === "{") {
    const close = matchingBrace(tagText, start);
    return { kind: "expr", raw: tagText.slice(start + 1, close), text: tagText.slice(start, close + 1) };
  }
  let end = start;
  while (end < tagText.length && !/[\s>]/.test(tagText[end]!)) end++;
  return { kind: "raw", raw: tagText.slice(start, end), text: tagText.slice(start, end) };
}

function hasClickHandler(tagText: string): boolean {
  return attrOf(tagText, "onClick") !== null || attrOf(tagText, "onClickCapture") !== null;
}

function classTokens(tag: Tag): string[] {
  const attr = attrOf(tag.text, "className") ?? attrOf(tag.text, "class");
  if (!attr) return [];
  if (attr.kind === "string") return attr.raw.split(/\s+/).filter(Boolean);
  if (attr.kind !== "expr") return [];
  const strings: string[] = [];
  const text = attr.text;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`") {
      const end = skipString(text, i);
      strings.push(text.slice(i + 1, Math.max(i + 1, end - 1)));
      i = end;
      continue;
    }
    i++;
  }
  return strings.flatMap((value) => value.split(/\s+/)).filter(Boolean);
}

function snippet(tag: Tag): string {
  const clean = tag.text.replace(/\s+/g, " ").trim();
  return clean.length > 120 ? `${clean.slice(0, 117)}...` : clean;
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (text[i] === "\n") line++;
  return line;
}

function scan(check: (tag: Tag, text: string) => string | null): string[] {
  const findings: string[] = [];
  for (const name of FILES) {
    const text = source(name);
    for (const tag of openingTags(text)) {
      const finding = check(tag, text);
      if (finding !== null) {
        findings.push(`${name}:${lineAt(text, tag.start)} ${finding}: ${snippet(tag)}`);
      }
    }
  }
  return findings;
}

test("no div, span, li or p has a click handler on Projects, a project's page or the capture sheet", () => {
  const findings = scan((tag) => (
    ["div", "span", "li", "p"].includes(tag.name) && hasClickHandler(tag.text)
      ? `<${tag.name}> has a click handler; use a button or link`
      : null
  ));
  assert.equal(findings.length, 0, `Clickable non-controls found:\n${findings.join("\n")}`);
});

test("no element on Projects, a project's page or the capture sheet has a tabIndex above 0", () => {
  const findings = scan((tag) => {
    const attr = attrOf(tag.text, "tabIndex") ?? attrOf(tag.text, "tabindex");
    if (!attr) return null;
    const raw = attr.raw.trim();
    let above = false;
    if (attr.kind === "string") {
      const n = Number(raw);
      above = Number.isFinite(n) && n > 0;
    } else if (attr.kind === "expr") {
      const stringValue = /^(["'`])([^"'`]*)\1$/.exec(raw);
      if (stringValue) {
        const n = Number(stringValue[2]!.trim());
        above = Number.isFinite(n) && n > 0;
      } else if (/^\+?\d+$/.test(raw)) {
        above = Number(raw) > 0;
      } else {
        for (const match of raw.matchAll(/(?<![-\w.$])(\d+)(?![\w.])/g)) {
          if (Number(match[1]) > 0) {
            above = true;
            break;
          }
        }
      }
    }
    return above ? `<${tag.name}> has tabIndex above 0 (${raw})` : null;
  });
  assert.equal(findings.length, 0, `Positive tabIndex found:\n${findings.join("\n")}`);
});

test("the project page keeps its controls in reading order and every Due, Recent and Jobs row is a control", () => {
  const page = source("project-page.tsx");
  const backAt = page.indexOf("{topLine(true)}");
  const actionsAt = page.indexOf("{actions(state.project)}");
  const groupsAt = page.indexOf("{state.groups.map((group) => (");
  const rowsAt = page.indexOf("{group.shown.map(lineView)}");
  assert.ok(backAt >= 0, "the back control must be drawn");
  assert.ok(actionsAt > backAt, "the actions follow the back control");
  assert.ok(groupsAt > actionsAt, "the Due, Recent and Jobs groups follow the actions");
  assert.ok(rowsAt > groupsAt, "the rows sit inside their group in the same order");
  assert.match(page, /const lineView = \(line: ProjectPageLine\) => \{[\s\S]*?<ListRow key=\{line\.key\}[\s\S]*?onClick=\{action === null \? undefined/);
  assert.match(page, /PROJECT_PAGE_OPEN_ITEM_LABEL/);
  assert.match(page, /PROJECT_PAGE_OPEN_JOB_LABEL/);
  assert.match(page, /<ChevronRight aria-hidden/);
});

test("outline-none on Projects, a project's page or the capture sheet always has a focus-visible class on the same tag", () => {
  const findings = scan((tag) => {
    const tokens = classTokens(tag);
    const hasOutlineNone = tokens.some((token) => token === "outline-none" || token.endsWith(":outline-none"));
    if (!hasOutlineNone) return null;
    const hasFocusVisible = tokens.some((token) => token.includes("focus-visible:"));
    return hasFocusVisible ? null : `<${tag.name}> has outline-none with no focus-visible: class`;
  });
  assert.equal(findings.length, 0, `Removed focus ring found:\n${findings.join("\n")}`);
});
