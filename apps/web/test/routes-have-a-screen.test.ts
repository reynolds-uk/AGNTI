// Guards against a server route that no screen uses, unless the route has a plain reason.
// Reads files only: nothing here imports the server or React.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(TEST_DIR, "../../..");
const SERVER_FILE = join(REPO_ROOT, "apps/server/src/http/server.ts");
const WEB_SOURCE = join(REPO_ROOT, "apps/web/src");

// Routes no screen asks for, and why that is fine.
const NO_SCREEN_NEEDED: Record<string, string> = {
  "GET /api/health": "asked by tools, not screens",
};

// Routes no screen yet
const NO_SCREEN_YET: Record<string, string> = {
  "GET /api/context": "the context pack is built inside the server for Chat; no screen calls this address",
  "POST /api/feedback/:id/close": "settling a note marked wrong has no screen yet; the list of open notes gains it next",
};

interface Route {
  method: string;
  path: string;
  key: string;
}

interface Candidate {
  path: string;
  segments: string[];
}

interface SourceFile {
  path: string;
  text: string;
}

function readWebSources(dir: string): SourceFile[] {
  const found: SourceFile[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (name === "gallery") continue;
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) found.push(...readWebSources(path));
    else if (/\.tsx?$/.test(name)) found.push({ path, text: readFileSync(path, "utf8") });
  }
  return found;
}

function maskExpressions(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] === "$" && text[i + 1] === "{") {
      let depth = 1;
      i += 2;
      while (i < text.length && depth > 0) {
        const c = text[i];
        if (c === "{") depth++;
        else if (c === "}") depth--;
        else if (c === '"' || c === "'" || c === "`") {
          const quote = c;
          i++;
          while (i < text.length && text[i] !== quote) {
            if (text[i] === "\\") i++;
            i++;
          }
        }
        i++;
      }
      out += "*";
    } else {
      out += text[i];
      i++;
    }
  }
  return out;
}

function stringLiterals(text: string): string[] {
  const found: string[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") {
      const newline = text.indexOf("\n", i + 2);
      i = newline === -1 ? text.length : newline + 1;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2);
      i = close === -1 ? text.length : close + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      const quote = c;
      let value = "";
      i++;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === "\\") {
          const next = text[i + 1];
          value += next === "n" ? "\n" : next === "t" ? "\t" : next;
          i += 2;
        } else {
          value += text[i];
          i++;
        }
      }
      i++;
      found.push(value);
      continue;
    }
    if (c === "`") {
      let value = "";
      i++;
      while (i < text.length && text[i] !== "`") {
        if (text[i] === "\\") {
          value += text[i] + text[i + 1];
          i += 2;
        } else if (text[i] === "$" && text[i + 1] === "{") {
          let depth = 1;
          let j = i + 2;
          while (j < text.length && depth > 0) {
            const inner = text[j];
            if (inner === "{") depth++;
            else if (inner === "}") depth--;
            else if (inner === '"' || inner === "'" || inner === "`") {
              const quote = inner;
              j++;
              while (j < text.length && text[j] !== quote) {
                if (text[j] === "\\") j++;
                j++;
              }
            }
            j++;
          }
          value += "${}";
          i = j;
        } else {
          value += text[i];
          i++;
        }
      }
      i++;
      found.push(value);
      continue;
    }
    i++;
  }
  return found;
}

function candidateAddresses(sources: SourceFile[]): Candidate[] {
  const out: Candidate[] = [];
  for (const source of sources) {
    for (const literal of stringLiterals(source.text)) {
      if (!literal.includes("/api/")) continue;
      const masked = maskExpressions(literal);
      for (const match of masked.matchAll(/\/api\/[A-Za-z0-9_\-./*%@:&=?]*/g)) {
        const raw = match[0].split(/[?#]/)[0].replace(/[.,:;]+$/, "");
        if (!raw.startsWith("/api/")) continue;
        const segments = raw.slice("/api/".length).split("/").map((segment) => {
          if (segment === "" || segment === "*") return segment;
          if (!segment.endsWith("*")) return segment;
          const fixed = segment.replace(/\*+$/, "");
          return fixed === "" ? "*" : fixed;
        });
        while (segments.length > 0 && segments[segments.length - 1] === "") segments.pop();
        out.push({ path: source.path, segments });
      }
    }
  }
  return out;
}

// A number or a name in a route matches a wildcard or template expression in the web source.
// A fixed word in a route must match that word; if the web source puts a variable there,
// the word must at least appear as a string literal in that same file (like pause and end).
function routeIsAskedFor(routePath: string, candidate: Candidate, sources: Map<string, string>): boolean {
  const routeSegments = routePath.slice("/api/".length).split("/");
  if (routeSegments.length !== candidate.segments.length) return false;
  for (let i = 0; i < routeSegments.length; i++) {
    const wanted = routeSegments[i]!;
    const found = candidate.segments[i]!;
    if (wanted.startsWith(":")) {
      if (found.length === 0) return false;
    } else if (found === wanted) {
      continue;
    } else if (found === "*") {
      const source = sources.get(candidate.path) ?? "";
      if (!new RegExp(`(["'\`])${wanted}\\1`).test(source)) return false;
    } else {
      return false;
    }
  }
  return true;
}

function blockAt(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      i++;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === "\\") i++;
        i++;
      }
      continue;
    }
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return text.slice(open + 1);
}

function methodsIn(text: string): string[] {
  return [...text.matchAll(/method\s*===\s*["']([A-Z]+)["']/g)].map((match) => match[1]!);
}

function expandRegexRoute(pattern: string): string[] {
  let source = pattern;
  if (source.startsWith("^")) source = source.slice(1);
  if (source.endsWith("$")) source = source.slice(0, -1);

  function splitAlternatives(inner: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < inner.length; i++) {
      if (inner[i] === "\\") {
        i++;
        continue;
      }
      if (inner[i] === "(") depth++;
      else if (inner[i] === ")") depth--;
      else if (inner[i] === "|" && depth === 0) {
        parts.push(inner.slice(start, i));
        start = i + 1;
      }
    }
    parts.push(inner.slice(start));
    return parts;
  }

  function expand(expression: string): string[] {
    let results = [""];
    let i = 0;
    const append = (values: string[]): void => {
      const next: string[] = [];
      for (const result of results) for (const value of values) next.push(result + value);
      results = next;
    };
    while (i < expression.length) {
      const c = expression[i];
      if (c === "\\") {
        const next = expression[i + 1];
        if (next === "d" && expression[i + 2] === "+") {
          append([":id"]);
          i += 3;
        } else {
          append([next === "/" ? "/" : (next ?? "")]);
          i += 2;
        }
      } else if (c === "(") {
        let depth = 1;
        let j = i + 1;
        while (j < expression.length && depth > 0) {
          if (expression[j] === "\\") {
            j += 2;
            continue;
          }
          if (expression[j] === "(") depth++;
          else if (expression[j] === ")") depth--;
          j++;
        }
        const inner = expression.slice(i + 1, j - 1);
        const optional = expression[j] === "?";
        if (optional) j++;
        let values: string[];
        if (inner === "[^/]+" || inner === "\\d+") {
          values = [":id"];
        } else {
          values = splitAlternatives(inner).flatMap((part) => expand(part));
        }
        if (optional) values = ["", ...values];
        append(values);
        i = j;
      } else if (c === "[") {
        const close = expression.indexOf("]", i);
        let j = close === -1 ? expression.length : close + 1;
        while (j < expression.length && /[+*?]/.test(expression[j]!)) j++;
        append([":id"]);
        i = j;
      } else {
        append([c!]);
        i++;
      }
    }
    return results;
  }

  return expand(source);
}

function serverRoutes(): Route[] {
  const text = readFileSync(SERVER_FILE, "utf8");
  const routes: Route[] = [];

  const plain = /path\s*===\s*(["'])(\/api\/[^"']*)\1/g;
  for (const match of text.matchAll(plain)) {
    const path = match[2]!;
    const index = match.index ?? 0;
    const lineStart = text.lastIndexOf("\n", index) + 1;
    const lineEnd = text.indexOf("\n", index);
    const line = text.slice(lineStart, lineEnd === -1 ? text.length : lineEnd);
    let methods = methodsIn(line);
    if (methods.length === 0) {
      const brace = text.indexOf("{", index);
      if (brace !== -1) methods = [...new Set(methodsIn(blockAt(text, brace)))];
    }
    for (const method of methods) routes.push({ method, path, key: `${method} ${path}` });
  }

  const matched = /path\.match\(\s*\//g;
  for (const match of text.matchAll(matched)) {
    const index = match.index ?? 0;
    const slash = index + match[0].length - 1;
    let end = slash + 1;
    let inClass = false;
    for (; end < text.length; end++) {
      const c = text[end];
      if (c === "\\") {
        end++;
        continue;
      }
      if (c === "[") inClass = true;
      else if (c === "]") inClass = false;
      else if (c === "/" && !inClass) break;
    }
    const pattern = text.slice(slash + 1, end);
    if (!/^\^?\\\/api\\\//.test(pattern)) continue;
    const close = end + 1;
    const after = text.slice(close + 1);
    const nextBrace = after.indexOf("{");
    const beforeBrace = nextBrace === -1 ? "" : after.slice(0, nextBrace);
    const variants = expandRegexRoute(pattern);
    const directMethods = [...new Set(methodsIn(beforeBrace))];
    if (directMethods.length > 0) {
      for (const path of variants) {
        for (const method of directMethods) routes.push({ method, path, key: `${method} ${path}` });
      }
      continue;
    }
    if (nextBrace === -1) continue;
    const block = blockAt(text, close + 1 + nextBrace);
    const lines = block.split("\n");
    for (const path of variants) {
      const lastDynamic = path.lastIndexOf(":id");
      const suffix = lastDynamic === -1 ? "" : path.slice(lastDynamic + 3);
      const found = new Set<string>();
      for (const line of lines) {
        if (suffix === "") {
          if (/!\s*\w+\[2\]/.test(line) && /method\s*===/.test(line)) {
            for (const method of methodsIn(line)) found.add(method);
          }
        } else if (line.includes(`"${suffix}"`) || line.includes(`'${suffix}'`)) {
          for (const method of methodsIn(line)) found.add(method);
        }
      }
      for (const method of found) routes.push({ method, path, key: `${method} ${path}` });
    }
  }

  return routes;
}

test("every server route is asked for by a screen or has a plain reason", () => {
  const routes = serverRoutes();
  assert.ok(routes.length > 0, "expected /api routes in apps/server/src/http/server.ts");
  const sources = readWebSources(WEB_SOURCE);
  const sourceTexts = new Map(sources.map((source) => [source.path, source.text]));
  const candidates = candidateAddresses(sources);
  const reasons = new Map([...Object.entries(NO_SCREEN_NEEDED), ...Object.entries(NO_SCREEN_YET)]);

  const unexplained: string[] = [];
  for (const route of routes) {
    const used = candidates.some((candidate) =>
      routeIsAskedFor(route.path, candidate, sourceTexts),
    );
    if (!used && !reasons.has(route.key)) unexplained.push(route.key);
  }
  assert.deepEqual(
    unexplained,
    [],
    `Routes with no screen and no reason:\n${unexplained.join("\n")}`,
  );
});

test("each route listed with a reason names a real route and gives words for it", () => {
  const known = new Set(serverRoutes().map((route) => route.key));
  for (const [key, reason] of [
    ...Object.entries(NO_SCREEN_NEEDED),
    ...Object.entries(NO_SCREEN_YET),
  ]) {
    assert.ok(known.has(key), `listed route is not in the server: ${key}`);
    assert.ok(reason.trim().length >= 3, `listed route needs a plain reason: ${key}`);
  }
});

test("a route listed as having no screen is not asked for by a screen", () => {
  const sources = readWebSources(WEB_SOURCE);
  const sourceTexts = new Map(sources.map((source) => [source.path, source.text]));
  const candidates = candidateAddresses(sources);
  const stale: string[] = [];
  for (const key of Object.keys(NO_SCREEN_YET)) {
    const routePath = key.slice(key.indexOf(" ") + 1);
    const asked = candidates.some((candidate) =>
      routeIsAskedFor(routePath, candidate, sourceTexts),
    );
    if (asked) stale.push(key);
  }
  assert.deepEqual(
    stale,
    [],
    `Routes listed as having no screen are asked for by a screen; remove them from the list:\n${stale.join("\n")}`,
  );
});
