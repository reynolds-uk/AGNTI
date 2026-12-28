#!/usr/bin/env node
// Finds links between docs pages that point at a page or heading that does not exist.
// Plain Node, no packages.
//
//   node tools/docs-links.mjs [--docs <folder>] [--strict]
//
// Prints one line per broken link and a count. Exits 0 unless --strict is given
// and the count is over 0, then it exits 1.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DOCS = join(HERE, "..", "docs", "site", "src", "content", "docs");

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
    if (match[1] === "!") continue;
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
 * the docs folder. Returns a list of { from, link, why }.
 */
export function findBroken(pages = [], extraUrls = []) {
  const parsed = [];
  const byPath = new Map();
  const byUrl = new Map();
  const extra = new Set();

  for (const url of extraUrls) {
    extra.add(normalizeUrlPath("/" + String(url)).slice(1));
  }

  for (const page of pages) {
    const path = sourcePath(page?.path);
    const result = parsePage(page?.text);
    parsed.push({ path, headings: result.headings, body: result.body, generated: page?.generated === true });
    byPath.set(path, result.headings);
    byUrl.set(pageUrlKey(path), path);
  }

  const broken = [];
  for (const page of parsed) {
    // Generated pages are destinations only: their source may live outside the site.
    if (page.generated) continue;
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
        if (!destination && extra.has(key)) destination = key;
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
    if (entry.isDirectory()) files.push(...markdownFiles(full));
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

// scripts/sync.mjs copies the published docs/*.md files into reference/ at build
// time. Treat those pages as real destinations, with their headings.
function generatedReferencePages(dir) {
  const site = resolve(dir, "..", "..", "..");
  const syncFile = join(site, "scripts", "sync.mjs");
  if (!existsSync(syncFile)) return [];
  const match = /const\s+published\s*=\s*\[([\s\S]*?)\]\s*;/.exec(readFileSync(syncFile, "utf8"));
  if (!match) return [];
  const docsRoot = resolve(site, "..");
  const pages = [];
  for (const item of match[1].matchAll(/(["'])([^"']+)\1/g)) {
    const name = item[2];
    const sourceFile = join(docsRoot, name);
    if (!existsSync(sourceFile)) continue;
    const lines = readFileSync(sourceFile, "utf8").split(/\r?\n/);
    const h1 = lines.findIndex((line) => line.startsWith("# "));
    const title = h1 >= 0 ? lines[h1].slice(2).trim() : name.replace(/\.md$/, "");
    const body = h1 >= 0 ? lines.slice(h1 + 1).join("\n") : lines.join("\n");
    const slug = name.replace(/\.md$/, "").toLowerCase();
    const text = ["---", `title: ${JSON.stringify(title)}`, "---", "", body].join("\n");
    pages.push({ path: `reference/${slug}.md`, text, generated: true });
  }
  return pages;
}

// scripts/llms.mjs writes these files, and a Markdown copy of every page, after
// the site build. They exist on the built site even though they are not in source.
function generatedUrls(dir, pages) {
  const site = resolve(dir, "..", "..", "..");
  if (!existsSync(join(site, "scripts", "llms.mjs"))) return [];
  const urls = ["llms.txt", "llms-full.txt"];
  for (const page of pages) {
    const key = pageUrlKey(sourcePath(page?.path));
    urls.push((key === "" ? "index" : key) + ".md");
  }
  return urls;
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
  let extraUrls;
  try {
    if (!statSync(args.docs).isDirectory()) throw new Error("not a folder");
    const sourcePages = readPages(args.docs);
    pages = [...sourcePages, ...generatedReferencePages(args.docs)];
    extraUrls = generatedUrls(args.docs, pages);
  } catch {
    process.stderr.write("docs-links: the docs folder could not be read\n");
    return 1;
  }
  const broken = findBroken(pages, extraUrls);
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
