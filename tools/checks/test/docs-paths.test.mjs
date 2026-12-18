// Proves every file path named in the docs pages exists in the repository.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const DOCS = join(ROOT, "docs/site/src/content/docs");
const PATH_PATTERN = /`((?:apps|packages|tools|deploy|packs|docs)\/[A-Za-z0-9_./-]+)`/g;

// The web build output is created by the build command, not kept in the tree.
const GENERATED = new Set(["apps/web/dist"]);

function markdownFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...markdownFiles(full));
    } else if (entry.name.endsWith(".md")) {
      files.push(full);
    }
  }
  return files;
}

test("every path named in the docs exists", () => {
  const missing = [];
  for (const file of markdownFiles(DOCS)) {
    const page = relative(ROOT, file);
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(PATH_PATTERN)) {
      const path = match[1].replace(/\/$/, "");
      if (GENERATED.has(path)) continue;
      if (!existsSync(join(ROOT, path))) {
        missing.push(`${page}: ${path}`);
      }
    }
  }
  assert.equal(
    missing.length,
    0,
    `paths named in the docs that do not exist:\n${missing.map((line) => `  ${line}`).join("\n")}`,
  );
});
