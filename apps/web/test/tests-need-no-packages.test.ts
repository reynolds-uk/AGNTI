// Web tests run with plain Node and no installed packages: every file they import must be React-free.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(TEST_DIR, "../../..");
const FORBIDDEN = ["react", "react-dom", "lucide-react"];

interface Imported {
  specifier: string;
  typeOnly: boolean;
}

export function importsOf(text: string): Imported[] {
  const found: Imported[] = [];
  const named = /^[ \t]*import\s+([\s\S]*?)\s+from\s*["']([^"']+)["']/gm;
  for (const match of text.matchAll(named)) {
    const clause = (match[1] ?? "").trimStart();
    found.push({
      specifier: match[2] ?? "",
      typeOnly: /^type(?:\s|$)/.test(clause),
    });
  }
  const sideEffect = /^[ \t]*import\s*["']([^"']+)["']/gm;
  for (const match of text.matchAll(sideEffect)) {
    found.push({ specifier: match[1] ?? "", typeOnly: false });
  }
  const dynamic = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
  for (const match of text.matchAll(dynamic)) {
    found.push({ specifier: match[1] ?? "", typeOnly: false });
  }
  const required = /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;
  for (const match of text.matchAll(required)) {
    found.push({ specifier: match[1] ?? "", typeOnly: false });
  }
  return found;
}

function forbidden(specifier: string): boolean {
  return FORBIDDEN.some((name) => specifier === name || specifier.startsWith(`${name}/`));
}

export function checkWebTestDir(
  testDir: string,
  repoRoot: string,
): { testFiles: string[]; problems: string[]; sourceImports: number } {
  const testFiles = readdirSync(testDir).filter((name) => name.endsWith(".test.ts")).sort();
  const problems: string[] = [];
  let sourceImports = 0;

  const shown = (path: string): string =>
    relative(repoRoot, path).split(sep).join("/");

  function walkSource(
    testName: string,
    path: string,
    visited: Set<string>,
  ): void {
    const file = resolve(path);
    if (visited.has(file)) return;
    visited.add(file);
    const text = readFileSync(file, "utf8");
    for (const entry of importsOf(text)) {
      if (entry.typeOnly) continue;
      const { specifier } = entry;
      const path = specifier.replace(/[?#].*$/, "");
      if (forbidden(path)) {
        problems.push(`${testName}: ${shown(file)} imports ${specifier}`);
        continue;
      }
      if (path.endsWith(".tsx")) {
        problems.push(`${testName}: ${shown(file)} imports ${specifier}`);
        continue;
      }
      if ((path.startsWith("./") || path.startsWith("../")) && path.endsWith(".ts")) {
        const next = resolve(dirname(file), path);
        if (existsSync(next)) walkSource(testName, next, visited);
      }
    }
  }

  for (const name of testFiles) {
    const testPath = join(testDir, name);
    const visited = new Set<string>();
    for (const entry of importsOf(readFileSync(testPath, "utf8"))) {
      if (entry.typeOnly) continue;
      const { specifier } = entry;
      const path = specifier.replace(/[?#].*$/, "");
      if (forbidden(path)) {
        problems.push(`${name}: ${shown(testPath)} imports ${specifier}`);
        continue;
      }
      if (!path.startsWith("../src/")) continue;
      sourceImports += 1;
      const target = resolve(testDir, path);
      if (target.endsWith(".tsx")) {
        problems.push(`${name}: ${shown(testPath)} imports ${specifier}`);
        continue;
      }
      if (!existsSync(target)) {
        problems.push(`${name}: ${shown(testPath)} imports missing ${specifier}`);
        continue;
      }
      walkSource(name, target, visited);
    }
  }

  return { testFiles, problems, sourceImports };
}

test("every web test and the model files it imports need no installed packages", () => {
  const { testFiles, problems, sourceImports } = checkWebTestDir(TEST_DIR, REPO_ROOT);
  assert.ok(testFiles.length > 0, "expected web test files");
  assert.ok(sourceImports > 0, "expected tests to import src files");
  assert.deepEqual(problems, [], problems.join("\n"));
});

test("the guard follows await import and require calls", () => {
  const root = mkdtempSync(join(tmpdir(), "agnti-web-guard-"));
  try {
    const testDir = join(root, "apps", "web", "test");
    const srcDir = join(root, "apps", "web", "src");
    mkdirSync(testDir, { recursive: true });
    mkdirSync(srcDir, { recursive: true });
    writeFileSync(join(testDir, "dynamic.test.ts"), 'const react = await import("' + "react" + '");\nvoid react;\n');
    writeFileSync(join(testDir, "required.test.ts"), 'import "../src/reaches-react.ts";\n');
    writeFileSync(join(srcDir, "reaches-react.ts"), 'const react = require("' + "react" + '");\nexport { react };\n');
    const { problems } = checkWebTestDir(testDir, root);
    assert.ok(
      problems.some((line) => line.startsWith("dynamic.test.ts:") && line.endsWith("imports react")),
      problems.join("\n"),
    );
    assert.ok(
      problems.some((line) => line.startsWith("required.test.ts:") && line.endsWith("imports react")),
      problems.join("\n"),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
