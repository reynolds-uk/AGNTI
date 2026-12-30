// The app's first load stays small: screens and sheets that are not on the
// first screen are fetched only when opened, with a skeleton, a plain failure
// line and Retry.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const source = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");

const DEFERRED = [
  "./gallery/index.tsx",
  "./system.tsx",
  "./palette.tsx",
  "./item-reader.tsx",
  "./rules.tsx",
  "./workers.tsx",
  "./schedules.tsx",
  "./phone-notices.tsx",
  "./passkey-setup.tsx",
  "./marked-wrong.tsx",
  "./bring-in.tsx",
  "./choose-notes.tsx",
];

function stripComments(text: string): string {
  let out = "";
  let quote: string | null = null;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (quote !== null) {
      out += c;
      if (c === "\\" && next !== undefined) { out += next; i += 2; continue; }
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

function exportedSource(text: string, name: string): string {
  const start = text.indexOf(`export function ${name}(`);
  assert.ok(start >= 0, `missing export ${name}`);
  const next = text.indexOf("\nexport ", start + 1);
  return text.slice(start, next === -1 ? undefined : next);
}

test("App.tsx statically imports none of the deferred screens or sheets", () => {
  const app = source("App.tsx");
  const violations = staticSpecifiers(app).filter((specifier) => DEFERRED.includes(specifier));
  assert.deepEqual(violations, []);
  assert.match(app, /from "\.\/lazy\.tsx";/);
});

test("lazy.tsx fetches every deferred module only with dynamic import", () => {
  const lazy = source("lazy.tsx");
  const statics = staticSpecifiers(lazy).filter((specifier) => DEFERRED.includes(specifier));
  assert.deepEqual(statics, []);
  for (const specifier of DEFERRED) {
    assert.match(lazy, new RegExp(`import\\(\\s*["']${specifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']\\s*\\)`), specifier);
  }
});

test("each deferred screen and sheet shows a skeleton while loading and a plain line with Retry on failure", () => {
  const lazy = source("lazy.tsx");
  assert.match(lazy, /useShowSkeleton\(true\)[\s\S]*?<SkeletonRows\b/);
  assert.match(lazy, /<ErrorState\b[\s\S]*?onRetry=\{onRetry\}/);
  assert.match(lazy, /Check your connection and try again\./);
  for (const name of [
    "Gallery",
    "System",
    "Palette",
    "ItemReader",
    "ModelRules",
    "Workers",
    "SchedulesSection",
    "PhoneNotices",
    "PasskeySetupSheet",
    "MarkedWrong",
    "BringInSheet",
    "ChooseNotesSheet",
  ]) {
    const body = exportedSource(lazy, name);
    assert.match(body, /useLazyModule\(/, name);
    assert.match(body, /LoadFailed\b/, name);
    assert.match(body, /<Loading\b|<ShellLoading\b/, name);
  }
});

test("the New job sheet reaches Choose notes only through lazy.tsx", () => {
  const sheet = staticSpecifiers(source("new-job.tsx"));
  assert.ok(sheet.includes("./lazy.tsx"));
  assert.equal(sheet.includes("./choose-notes.tsx"), false);
});

test("sheets and the palette wait for their open flag before fetching", () => {
  const lazy = source("lazy.tsx");
  assert.match(exportedSource(lazy, "Palette"), /useLazyModule\(loadPalette, open\)/);
  assert.match(exportedSource(lazy, "ItemReader"), /useLazyModule\(loadItemReader, open\)/);
  assert.match(exportedSource(lazy, "PasskeySetupSheet"), /useLazyModule\(loadPasskeySetup, open\)/);
  assert.match(exportedSource(lazy, "BringInSheet"), /useLazyModule\(loadBringIn, open\)/);
  assert.match(exportedSource(lazy, "BringInSheet"), /if \(!open\) return null;/);
  assert.match(exportedSource(lazy, "ChooseNotesSheet"), /useLazyModule\(loadChooseNotes, open\)/);
  assert.match(exportedSource(lazy, "ChooseNotesSheet"), /if \(!open\) return null;/);
  assert.match(exportedSource(lazy, "Palette"), /if \(!open\) return null;/);
  assert.match(exportedSource(lazy, "ItemReader"), /if \(!open\) return null;/);
  assert.match(exportedSource(lazy, "PasskeySetupSheet"), /if \(!open\) return null;/);
});
