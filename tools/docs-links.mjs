#!/usr/bin/env node
// Finds links in the Markdown files that point at a file, a picture or a heading that does not exist.
// Plain Node, no packages.
//
//   node tools/docs-links.mjs [--docs <folder>] [--strict]
//
// Without --docs it reads every Markdown file of the repository.
// Prints one line per broken link and a count. Exits 0 unless --strict is given
// and the count is over 0, then it exits 1.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DOCS = join(HERE, "..");
const NOT_READ = new Set(["node_modules", "dist", ".git", "packs"]);

function sourcePath(path) {
  return String(path ?? "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/^\.\//, "");
}

function withoutFrontMatter(text) {
  const match = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(text);
  return match ? text.slice(match[0].length) : text;
}

function anchor(text) {
  return String(text)
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-");
}

function pageUrlKey(path) {
  const noExt = path.replace(/\.mdx?$/i, "");
  if (noExt === "index") return "";
  if (noExt.endsWith("/index")) return noExt.slice(0, -"/index".length);
  return noExt;
}

function normalizeUrlPath(path) {
  const parts = String(path).split("/");
  const out = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      out.pop();
      continue;
    }
    out.push(part);
  }
  return "/" + out.join("/");
}

function pageBaseDir(path) {
  const noExt = path.replace(/\.mdx?$/i, "");
  const slash = noExt.lastIndexOf("/");
  return slash === -1 ? "/" : "/" + noExt.slice(0, slash) + "/";
}

function resolveSourcePath(dir, target) {
  const parts = (dir ? dir + "/" : "").concat(target).split("/");
  const out = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      out.pop();
      continue;
    }
    out.push(part);
  }
  return out.join("/");
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parsePage(text) {
  const headings = new Set();
  const body = [];
  let fence = null;
  for (const rawLine of withoutFrontMatter(String(text ?? "")).split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(rawLine);
    if (fence) {
      if (
        marker &&
        marker[1][0] === fence.char &&
        marker[1].length >= fence.length &&
        /^ {0,3}(?:`{3,}|~{3,})[ \t]*$/.test(rawLine)
      ) {
        fence = null;
      }
      continue;
    }
    if (marker) {
      fence = { char: marker[1][0], length: marker[1].length };
      continue;
    }
    const heading = /^ {0,3}#{1,6}[ \t]+(.*)$/.exec(rawLine);
    if (heading) {
      let words = heading[1].replace(/[ \t]+#+[ \t]*$/, "").trim();
      words = words.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
      headings.add(anchor(words));
    }
    // Links inside inline code are not markdown links either.
    body.push(rawLine.replace(/(`+)(.*?)\1/g, ""));
  }
  return { headings, body: body.join("\n") };
}

function linksIn(body) {
  const links = [];
  const pattern = /(!?)\[((?:\\.|[^\]\\])*)\]\(([^)\n]*)\)/g;
  for (const match of body.matchAll(pattern)) {
    const inner = match[3].trim();
    let target;
    if (inner.startsWith("<")) {
      const end = inner.indexOf(">");
      target = end === -1 ? inner.slice(1) : inner.slice(1, end);
    } else {
      target = inner.split(/\s+/)[0] ?? "";
    }
    if (target !== "") links.push(target);
  }
  return links;
}

/**
 * Pure function: pages is a list of { path, text }, where path is relative to
 * the docs folder, and exists says whether a path from there is in the repository.
 * Returns a list of { from, link, why }.
 */
export function findBroken(pages = [], exists = () => false) {
  const parsed = [];
  const byPath = new Map();
  const byUrl = new Map();

  for (const page of pages) {
    const path = sourcePath(page?.path);
    const result = parsePage(page?.text);
    parsed.push({ path, headings: result.headings, body: result.body });
    byPath.set(path, result.headings);
    byUrl.set(pageUrlKey(path), path);
  }

  const broken = [];
  for (const page of parsed) {
    const headings = page.headings;
    for (const link of linksIn(page.body)) {
      if (/^(?:https?:|mailto:)/i.test(link)) continue;

      const hashAt = link.indexOf("#");
      const beforeHash = hashAt === -1 ? link : link.slice(0, hashAt);
      const fragment = hashAt === -1 ? null : link.slice(hashAt + 1);
      const queryAt = beforeHash.indexOf("?");
      const pathPart = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt);

      let destination = null;
      if (pathPart === "") {
        destination = page.path;
      } else if (pathPart.startsWith("/")) {
        const key = normalizeUrlPath(pathPart).slice(1);
        destination = byUrl.get(key) ?? null;
        if (!destination && /\.mdx?$/i.test(key)) {
          const asSource = sourcePath(key);
          if (byPath.has(asSource)) destination = asSource;
        }
      } else if (/\.mdx?$/i.test(pathPart)) {
        const sourceDir = page.path.includes("/") ? page.path.slice(0, page.path.lastIndexOf("/")) : "";
        const resolved = resolveSourcePath(sourceDir, pathPart);
        if (byPath.has(resolved)) destination = resolved;
      } else {
        const base = pageBaseDir(page.path);
        const key = normalizeUrlPath(base + pathPart).slice(1);
        destination = byUrl.get(key) ?? null;
      }

      // A picture, a file of the code, or a page outside the folder that is read.
      if (!destination && !pathPart.startsWith("/") && exists(join(page.path, "..", safeDecode(pathPart)))) {
        if (fragment === null || !/\.mdx?$/i.test(pathPart)) continue;
      }

      if (!destination) {
        broken.push({ from: page.path, link, why: "page not found" });
        continue;
      }

      if (fragment !== null && fragment !== "") {
        const wanted = safeDecode(fragment);
        if (!byPath.get(destination)?.has(wanted)) {
          broken.push({ from: page.path, link, why: "heading not found" });
        }
      }
    }
  }
  return broken;
}

function markdownFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) { if (!NOT_READ.has(entry.name)) files.push(...markdownFiles(full)); }
    else if (entry.isFile() && entry.name.endsWith(".md")) files.push(full);
  }
  return files;
}

function readPages(dir) {
  const root = resolve(dir);
  const paths = markdownFiles(root)
    .map((file) => relative(root, file).split(sep).join("/"))
    .sort();
  return paths.map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
}

function parseArgs(argv) {
  const args = { strict: false, docs: DEFAULT_DOCS };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--strict") args.strict = true;
    else if (arg === "--docs") {
      const value = argv[i + 1];
      if (value === undefined) return null;
      args.docs = value;
      i++;
    } else if (arg.startsWith("--docs=")) {
      args.docs = arg.slice("--docs=".length);
    } else {
      return null;
    }
  }
  return args;
}

function main(argv) {
  const args = parseArgs(argv);
  if (!args) {
    process.stderr.write("docs-links: usage: node tools/docs-links.mjs [--docs <folder>] [--strict]\n");
    return 1;
  }
  let pages;
  try {
    if (!statSync(args.docs).isDirectory()) throw new Error("not a folder");
    pages = readPages(args.docs);
  } catch {
    process.stderr.write("docs-links: the docs folder could not be read\n");
    return 1;
  }
  const broken = findBroken(pages, (path) => existsSync(join(args.docs, path)));
  for (const item of broken) {
    process.stdout.write(`${item.from}: ${item.link} (${item.why})\n`);
  }
  process.stdout.write(`${broken.length} broken link${broken.length === 1 ? "" : "s"}\n`);
  return args.strict && broken.length > 0 ? 1 : 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}
