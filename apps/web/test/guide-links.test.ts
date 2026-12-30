// Every link from the app to the guide leads to a page that is there. The website shows docs/guide, one page for each file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const SRC = new URL("../src/", import.meta.url);

test("each page of the guide the app names is there, and nothing links to an address the app does not have", () => {
  const files = readdirSync(SRC, { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && !f.startsWith("gallery"));
  const pages = new Set<string>();
  for (const file of files) {
    const text = readFileSync(new URL(file.replaceAll("\\", "/"), SRC), "utf8");
    for (const m of text.matchAll(/\bguide\("([a-z-]+)"\)/g)) pages.add(m[1]!);
    assert.doesNotMatch(text, /"\/(?:run|use|start)\/[a-z-]+\/"/, file);
  }
  assert.ok(pages.size >= 5);
  for (const page of pages) assert.ok(existsSync(new URL(`../../../docs/guide/${page}.md`, import.meta.url)), page);
});
