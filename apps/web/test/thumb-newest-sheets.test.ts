// The newest sheets, a change opened to read and the account sheet, keep raw
// controls thumb-sized: each raw <button> or <a> carries one of the design
// system's 44 px tap-size classes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TAP_CLASSES = ["min-h-tap", "size-11", "h-11", "size-12", "h-12"];
const FILES = ["promise-here.tsx", "desk-side.tsx", "code-there.tsx", "plans.tsx", "record-sheet.tsx", "recordings.tsx", "recorder-parts.tsx", "record-out.tsx", "change-open.tsx", "account-sheet.tsx", "device-sheet.tsx", "project-brief.tsx", "bring-in.tsx", "bring-in-sorted.tsx", "across.tsx", "standing.tsx", "chat-web.tsx", "chat-code.tsx", "building.tsx", "change-page.tsx", "calendar-day.tsx", "chat-picked.tsx", "event-sheet.tsx", "calendar-page.tsx", "calendar-project.tsx", "calendars.tsx", "mail-waiting.tsx", "mail-page.tsx", "mailboxes.tsx", "more-menu.tsx", "work-rows.tsx", "now-panel.tsx", "today-work.tsx", "chat-second.tsx", "ask-again.tsx", "phone-notices.tsx", "notices-offer.tsx", "ai-use.tsx", "compare.tsx", "ais-connect.tsx", "start.tsx", "set-up-here.tsx"];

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
// Fault: change-open.tsx had no sheet-foot spacer, so on a phone the bottom line could sit under the home bar.
// Fault: account-sheet.tsx passed ListRow lines without break-words, so a long line could scroll sideways at 320 px.
test("raw controls on the newest sheets carry a 44 px tap size class", () => {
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

  // These sheets draw their controls with ui.tsx Button and ListRow, so
  // there may be no raw tags today; the scan still guards any raw tag added later.
  const seen = raw.length > 0 ? raw.join(", ") : "none";
  assert.equal(findings.length, 0,
    `Raw controls without a 44 px tap size (checked ${checked}, raw tags seen: ${seen}):\n${findings.join("\n")}`);
});
