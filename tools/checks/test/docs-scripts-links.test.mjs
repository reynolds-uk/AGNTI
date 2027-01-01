// Checks that commands shown in the docs name real npm scripts.
// Links between pages are checked by tools/docs-links.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));

test("docs name real npm scripts", () => {
  const failures = [];
  const scripts = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts ?? {};
  const pages = ["README.md", "AGENTS.md", "CONTRIBUTING.md", ...readdirSync(join(root, "docs"), { recursive: true }).filter((name) => String(name).endsWith(".md")).map((name) => join("docs", String(name)))];

  for (const page of pages) {
    for (const [, name] of readFileSync(join(root, page), "utf8").matchAll(/\bnpm run ([A-Za-z0-9:_-]+)/g)) {
      if (!Object.hasOwn(scripts, name)) failures.push(`${page}: npm run ${name} is not a script in package.json`);
    }
  }

  assert.equal(failures.length, 0, failures.join("\n"));
});
