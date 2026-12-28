// Web tests run with plain Node and no installed packages: every file they import must be React-free.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(TEST_DIR, "../../..");
const FORBIDDEN = ["react", "react-dom", "lucide-react"];

interface Imported {
  specifier: string;
  typeOnly: boolean;
}

function importsOf(text: string): Imported[] {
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
  return found;
}

function forbidden(specifier: string): boolean {
  return FORBIDDEN.some((name) => specifier === name || specifier.startsWith(`${name}/`));
}

function shown(path: string): string {
  return relative(REPO_ROOT, path).split(sep).join("/");
}

function walkSource(
  testName: string,
  path: string,
  problems: string[],
  visited: Set<string>,
): void {
  const file = resolve(path);
  if (visited.has(file)) return;
  visited.add(file);
  const text = readFileSync(file, "utf8");
  for (const entry of importsOf(text)) {
    if (entry.typeOnly) continue;
    const { specifier } = entry;
    if (forbidden(specifier)) {
      problems.push(`${testName}: ${shown(file)} imports ${specifier}`);
      continue;
    }
    if (specifier.endsWith(".tsx")) {
      problems.push(`${testName}: ${shown(file)} imports ${specifier}`);
      continue;
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && specifier.endsWith(".ts")) {
      const next = resolve(dirname(file), specifier);
      if (existsSync(next)) walkSource(testName, next, problems, visited);
    }
  }
}

test("every web test and the model files it imports need no installed packages", () => {
  const testFiles = readdirSync(TEST_DIR).filter((name) => name.endsWith(".test.ts")).sort();
  assert.ok(testFiles.length > 0, "expected web test files");
  const problems: string[] = [];
  let sourceImports = 0;

  for (const name of testFiles) {
    const testPath = join(TEST_DIR, name);
    const visited = new Set<string>();
    for (const entry of importsOf(readFileSync(testPath, "utf8"))) {
      if (entry.typeOnly) continue;
      const { specifier } = entry;
      if (forbidden(specifier)) {
        problems.push(`${name}: ${shown(testPath)} imports ${specifier}`);
        continue;
      }
      if (!specifier.startsWith("../src/")) continue;
      sourceImports += 1;
      const target = resolve(TEST_DIR, specifier);
      if (target.endsWith(".tsx")) {
        problems.push(`${name}: ${shown(testPath)} imports ${specifier}`);
        continue;
      }
      if (!existsSync(target)) {
        problems.push(`${name}: ${shown(testPath)} imports missing ${specifier}`);
        continue;
      }
      walkSource(name, target, problems, visited);
    }
  }

  assert.ok(sourceImports > 0, "expected tests to import src files");
  assert.deepEqual(problems, [], problems.join("\n"));
});
