// Checks that every AGNTI_ environment variable read by the server or the
// gateway code is named on at least one page in the documentation.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const DOCS = join(ROOT, "docs");
const VAR_PATTERN = /AGNTI_[A-Z0-9_]+/g;

function sourceFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { recursive: true })) {
    if (String(entry).endsWith(".ts")) files.push(join(dir, String(entry)));
  }
  return files;
}

function markdownFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { recursive: true })) {
    if (String(entry).endsWith(".md")) files.push(join(dir, String(entry)));
  }
  return files;
}

function namesIn(files) {
  const names = new Set();
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(VAR_PATTERN)) names.add(match[0]);
  }
  return names;
}

test("every AGNTI_ variable read by the code is documented", () => {
  const used = namesIn([
    ...sourceFiles(join(ROOT, "apps/server/src")),
    ...sourceFiles(join(ROOT, "apps/gateway/src")),
  ]);
  const documented = namesIn([...markdownFiles(DOCS), join(ROOT, "apps/gateway/README.md")]);
  const missing = [...used].filter((name) => !documented.has(name)).sort();
  assert.equal(
    missing.length,
    0,
    `AGNTI_ variables read by the code but not named in any docs page:\n${missing.map((name) => `  ${name}`).join("\n")}`,
  );
});
