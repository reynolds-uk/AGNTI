// Checks that commands shown in the docs name real npm scripts, and that
// internal links in the docs pages point to real pages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const docsDir = join(root, "docs");
const siteDocs = join(docsDir, "site", "src", "content", "docs");

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) files.push(...walk(path));
    else files.push(path);
  }
  return files;
}

function pageFiles() {
  return walk(siteDocs).filter((path) => path.endsWith(".md"));
}

function scriptFiles() {
  return [
    ...pageFiles(),
    join(root, "README.md"),
    ...readdirSync(docsDir)
      .filter((name) => name.endsWith(".md"))
      .map((name) => join(docsDir, name)),
  ];
}

test("docs name real npm scripts and link to real pages", () => {
  const failures = [];
  const scripts = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts ?? {};

  for (const file of scriptFiles()) {
    const where = relative(root, file).split("\\").join("/");
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/\bnpm run ([A-Za-z0-9:_-]+)/g)) {
      const name = match[1];
      if (!Object.hasOwn(scripts, name)) {
        failures.push(`${where}: npm run ${name} is not a script in package.json`);
      }
    }
  }

  for (const file of pageFiles()) {
    const where = relative(root, file).split("\\").join("/");
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/\]\((\/[^)\s]+)\)/g)) {
      const target = match[1].split("#")[0];
      const parts = /^\/([^/]+)\/([^/]+)\/$/.exec(target);
      if (!parts) continue;
      const [, section, page] = parts;
      const destination = section === "reference"
        ? join(docsDir, `${page.toUpperCase()}.md`)
        : join(siteDocs, section, `${page}.md`);
      if (!existsSync(destination)) {
        failures.push(`${where}: link ${match[1]} does not point to an existing page`);
      }
    }
  }

  assert.equal(failures.length, 0, failures.join("\n"));
});
