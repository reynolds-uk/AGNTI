import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const QUIET_NODE = join(ROOT, "apps", "server", "src", "quiet-node.ts");

const COMMAND_FILES = [
  join("apps", "server", "src", "record", "backup-cli.ts"),
  join("apps", "server", "src", "record", "restore-cli.ts"),
  join("apps", "server", "src", "record", "export-all-cli.ts"),
  join("apps", "server", "src", "record", "feedback-cli.ts"),
  join("apps", "server", "src", "packs", "cli.ts"),
  join("tools", "try-it.mjs"),
];

function staticImports(file: string): string[] {
  const source = readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^[ \t]*\/\/.*$/gm, "");
  const specifiers: string[] = [];
  const sideEffectImport = /^[ \t]*import\s+["']([^"']+)["']/gm;
  const importFrom =
    /^[ \t]*import\s+(?:type\s+)?[\w*\s{},$]+?\s+from\s+["']([^"']+)["']/gm;
  const reexportFrom =
    /^[ \t]*export\s+(?:type\s+)?(?:\*(?:\s+as\s+[A-Za-z_$][\w$]*)?|\{[\s\S]*?\})\s+from\s+["']([^"']+)["']/gm;
  for (const pattern of [sideEffectImport, importFrom, reexportFrom]) {
    for (const match of source.matchAll(pattern)) specifiers.push(match[1]);
  }
  return specifiers;
}

function resolveRelative(fromFile: string, specifier: string): string | null {
  const base = resolve(dirname(fromFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.mjs`,
    `${base}.js`,
    join(base, "index.ts"),
    join(base, "index.mjs"),
    join(base, "index.js"),
  ];
  for (const candidate of candidates) {
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

function isSqlite(specifier: string): boolean {
  return specifier === "node:sqlite" || specifier === "sqlite";
}

function findSqlitePath(
  file: string,
  stack: string[] = [],
  visited = new Set<string>(),
): string[] | null {
  const current = resolve(file);
  if (visited.has(current)) return null;
  visited.add(current);
  const here = [...stack, current];
  for (const specifier of staticImports(current)) {
    if (isSqlite(specifier)) return [...here, specifier];
    if (specifier.startsWith("node:") || specifier.startsWith("data:")) continue;
    if (!specifier.startsWith(".") && !specifier.startsWith("/")) continue;
    const target = resolveRelative(current, specifier);
    if (!target) continue;
    const found = findSqlitePath(target, here, visited);
    if (found) return found;
  }
  return null;
}

test("no command file statically imports anything that reaches node:sqlite", () => {
  for (const relative of COMMAND_FILES) {
    const file = join(ROOT, relative);
    const chain = findSqlitePath(file);
    if (chain) {
      assert.fail(`${relative} statically reaches node:sqlite via: ${chain.join(" -> ")}`);
    }
  }
});

test("quiet-node.ts itself imports nothing", () => {
  assert.deepEqual(staticImports(QUIET_NODE), []);
});

test("a made-up command file that statically reaches node:sqlite is caught", (t) => {
  const root = mkdtempSync(join(tmpdir(), "agnti-quiet-imports-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const helper = join(root, "helper.ts");
  const command = join(root, "command.ts");
  writeFileSync(helper, 'import { DatabaseSync } from "node:sqlite";\nexport const db = DatabaseSync;\n');
  writeFileSync(command, 'import { db } from "./helper.ts";\nconsole.log(db);\n');

  const chain = findSqlitePath(command);
  assert.ok(chain, "the made-up command's path to node:sqlite must be found");
  assert.equal(chain.at(-1), "node:sqlite");
  const text = chain.join(" -> ");
  assert.ok(text.includes("command.ts"), text);
  assert.ok(text.includes("helper.ts"), text);
});
