// The New job sheet, a job's result, the palette and the feedback button keep
// raw controls thumb-sized: each raw <button> or <a> carries one of the design
// system's 44 px tap-size classes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TAP_CLASSES = ["min-h-tap", "size-11", "h-11", "size-12", "h-12"];
const FILES = ["new-job.tsx", "job-notes.tsx", "choose-notes.tsx", "result-view.tsx", "palette.tsx", "feedback-button.tsx", "job-steps.tsx"];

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

// Flagged: ui.tsx Segmented puts its option buttons side by side with no gap (0 px, not 8 px); ui.tsx is read-only here.
// Flagged: ui.tsx ListRow's line span has no break-words, so long line text can scroll sideways at 320 px; ui.tsx is read-only here.
// Flagged: ui.tsx ErrorState renders its reason in a paragraph with no break-words, so a long error word can scroll sideways at 320 px; ui.tsx is read-only here.
// Flagged: ui.tsx Field renders its error in a flex paragraph with no break-words around the text, so a long error word can scroll sideways at 320 px; ui.tsx is read-only here.
// Fault: new-job.tsx had no sheet-foot spacer on the choose stage, so the last row could sit under the home bar.
// Fault: new-job.tsx passed starter rows without break-words, so a long line could scroll sideways at 320 px.
// Fault: result-view.tsx passed ListRow lines and result lines without break-words, so a long word could scroll sideways at 320 px.
// Fault: feedback-button.tsx's offline row and status line let a long word scroll sideways at 320 px.
// Fault: job-steps.tsx's step lines and empty row let a long word scroll sideways at 320 px.
test("raw controls on the New job sheet, a job's result, the palette and the feedback button carry a 44 px tap size class", () => {
  const findings: string[] = [];
  const raw: string[] = [];
  let checked = 0;

  for (const file of FILES) {
    const text = source(file);
    for (const match of text.matchAll(/<(button|a)(?=[\s/>])/g)) {
      const start = match.index ?? 0;
      const end = tagEnd(text, start);
      if (end === -1) continue;
      const tag = text.slice(start, end + 1);
      const tokens = classTokens(tag);
      raw.push(`${file}:${lineAt(text, start)} <${match[1]}>`);
      if (tokens.some((token) => TAP_CLASSES.includes(token))) {
        checked++;
        continue;
      }
      const snippet = tag.replace(/\s+/g, " ").trim();
      findings.push(`${file}:${lineAt(text, start)} <${match[1]}> has no ${TAP_CLASSES.join("/")} class: ${snippet}`);
    }
  }

  const seen = raw.length > 0 ? raw.join(", ") : "none";
  assert.ok(checked + findings.length > 0, "expected to find raw <button> or <a> tags");
  assert.equal(findings.length, 0,
    `Raw controls without a 44 px tap size (checked ${checked}, raw tags seen: ${seen}):\n${findings.join("\n")}`);
});
