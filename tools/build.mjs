#!/usr/bin/env node
// Builds nothing: every workspace must load, the example manifest must pass, and Node's SQLite must have full-text search.
// Node runs the server's TypeScript directly, with types removed. The web app is built by `npm run build:web`.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname ?? ".", "..");
const workspaces = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).workspaces;
let failed = 0;
let count = 0;

for (const pattern of workspaces) {
  const base = join(root, pattern.replace(/\/\*$/, ""));
  for (const name of readdirSync(base).sort()) {
    const dir = join(base, name);
    const pkgFile = join(dir, "package.json");
    if (!existsSync(pkgFile)) continue;
    const pkg = JSON.parse(readFileSync(pkgFile, "utf8"));
    count++;
    try {
      const mod = await import(pathToFileURL(join(dir, pkg.exports)).href);
      if (!mod.part) throw new Error("no export named part");
      console.log(`build  ok    ${pkg.name}`);
    } catch (e) {
      failed++;
      console.error(`build  FAIL  ${pkg.name}: ${e.message}`);
    }
  }
}

const shared = await import(pathToFileURL(join(root, "packages/shared/src/index.ts")).href);
const example = JSON.parse(readFileSync(join(root, "packages/shared/examples/manifest.example.json"), "utf8"));
const r = shared.checkManifest(example);
if (r.ok) console.log("build  ok    example manifest is valid");
else { failed++; console.error("build  FAIL  example manifest:", JSON.stringify(r.problems)); }

const { DatabaseSync } = await import("node:sqlite");
const sq = new DatabaseSync(":memory:");
console.log(`build  ok    SQLite ${sq.prepare("select sqlite_version() v").get().v} with full-text search`);
sq.exec("create virtual table t using fts5(x)");
sq.close();

if (count !== 8) { failed++; console.error(`build  FAIL  expected 8 workspaces, found ${count}`); }
if (failed) process.exit(1);
console.log(`build: ${count} workspaces, passed`);
