import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function read(path: string): string {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

function attr(attrs: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\b(?:\\s*=\\s*("[^"]*"|'[^']*'|\\{[^}]*\\}))?`).exec(attrs);
  if (!match) return null;
  return match[1] ?? "true";
}

test("the gallery draws every System state inside the same Page as System()", () => {
  const system = read("../src/system.tsx");
  const entries = read("../src/gallery/system-entries.tsx");

  const systemPage = /<Page\b([^>]*)>/.exec(system);
  assert.ok(systemPage, "System() must draw its screen inside Page");

  const galleryPage = /<Page\b([^>]*)>/.exec(entries);
  assert.ok(galleryPage, "the System gallery entries must be wrapped in Page");

  assert.equal(attr(galleryPage[1], "title"), attr(systemPage[1], "title"),
    "the gallery's Page title must match System()");
  assert.equal(attr(galleryPage[1], "wide"), attr(systemPage[1], "wide"),
    "the gallery's Page width choice must match System()");

  assert.match(entries, /import\s*\{[^}]*\bPage\b[^}]*\}\s*from\s*"\.\.\/ui\.tsx"/);

  const open = galleryPage.index + galleryPage[0].length;
  const close = entries.indexOf("</Page>", open);
  assert.ok(close !== -1, "the gallery's Page must wrap the entry, not stand alone");
  const wrapped = entries.slice(open, close);
  assert.match(wrapped, /<PreparedSystem\b/);
  assert.match(wrapped, /<SystemPage\b/);
  assert.match(wrapped, /<\/PreparedSystem>/);
});

test("the gallery's Page title uses the same System title table as the screen", () => {
  const entries = read("../src/gallery/system-entries.tsx");
  const system = read("../src/system.tsx");
  assert.match(system, /import\s*\{[^}]*\bSYSTEM_SECTION_TITLES\b[^}]*\}\s*from\s*"\.\/system-hub-model\.ts"/);
  assert.match(entries, /import\s*\{[^}]*\bSYSTEM_SECTION_TITLES\b[^}]*\}\s*from\s*"\.\.\/system-hub-model\.ts"/);
  assert.match(system, /const pageTitle = SYSTEM_SECTION_TITLES\[section\]/);
  assert.match(system, /<Page title=\{pageTitle\} wide=/);
  assert.match(system, /document\.title = SYSTEM_SECTION_TITLES\[section\]/);
  assert.match(entries, /const pageTitle = SYSTEM_SECTION_TITLES\[state\.section \?\? "overview"\]/);
  assert.match(entries, /<Page title=\{pageTitle\} wide=/);
});

test("the Settings choice control fills the page on a phone and shrinks to its words on a desk", () => {
  const settings = read("../src/system-settings.tsx");
  const choice = /<Segmented\b[^>]*\blabel=\{SETTING_CHOICE_LABEL\}/.exec(settings);
  assert.ok(choice, "the Settings page must draw the Change here / All control");

  const before = settings.slice(0, choice.index);
  const wrapper = /<div\s+className="([^"]*)"\s*>\s*$/.exec(before);
  assert.ok(wrapper, "the Settings choice control must sit in a width wrapper");

  const tokens = wrapper[1].split(/\s+/).filter(Boolean);
  assert.ok(tokens.includes("w-full"), "the choice control fills the page on a phone");
  assert.ok(tokens.includes("lg:w-fit"), "the choice control is only as wide as its words from lg up");
});
