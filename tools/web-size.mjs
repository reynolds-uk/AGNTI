#!/usr/bin/env node
// Reports the size of the first load of `/` — what dist/index.html asks for
// before any later chunk is opened — apart from what is loaded later.
// Plain Node, no packages. Run after `npm run build:web`:
//
//   node tools/web-size.mjs
//
// Exits 0 while the first-load JavaScript stays within the budget, else 1.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { basename, dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const KINDS = ["js", "css", "woff2"];
const GALLERY = /^gallery[-.]/;

// 25th December 2026: the first load was 589.3 KB of JavaScript; plus 10% = 648.2 KB, rounded up.
export const BUDGET_KB = 648.3;
export const BUDGET_DATE = "25th December 2026";

function empty() {
  return { raw: 0, gzip: 0 };
}

function locate(dir) {
  if (existsSync(join(dir, "index.html"))) {
    const assets = existsSync(join(dir, "assets")) ? join(dir, "assets") : dir;
    return { dist: dir, assets };
  }
  if (existsSync(join(dir, "assets"))) return { dist: dir, assets: join(dir, "assets") };
  const parent = dirname(dir);
  if (existsSync(join(parent, "index.html"))) return { dist: parent, assets: dir };
  return { dist: null, assets: dir };
}

/** Asset paths that dist/index.html loads before any later chunk is opened. */
function firstLoad(dist, assets) {
  const html = readFileSync(join(dist, "index.html"), "utf8");
  const names = new Set();
  for (const tag of html.match(/<(?:script|link)\b[^>]*>/gi) ?? []) {
    if (/^<script\b/i.test(tag) && !/\bsrc\s*=/i.test(tag)) continue;
    if (/^<link\b/i.test(tag) && !/\b(?:stylesheet|modulepreload|preload)\b/i.test(tag)) continue;
    const attr = tag.match(/\b(?:src|href)\s*=\s*["']([^"']+)["']/i);
    if (!attr) continue;
    const path = attr[1].split(/[?#]/)[0].replace(/^\/+/, "");
    const full = join(dist, path);
    const rel = relative(assets, full);
    if (!rel.startsWith("..") && !rel.includes(`..${sep}`) && !rel.startsWith(sep)) {
      names.add(rel.split(sep).join("/"));
    }
  }
  return names;
}

/** Sum a file into its bucket (first load by kind, gallery, or later). */
function add(s, file, kind, assets, first) {
  const bytes = readFileSync(file);
  const name = basename(file);
  const rel = relative(assets, file).split(sep).join("/");
  const bucket = first !== null
    ? (first.has(rel) ? s[kind] : GALLERY.test(name) ? s.gallery : s.later)
    : GALLERY.test(name) ? s.gallery : s[kind];
  bucket.raw += bytes.length;
  bucket.gzip += gzipSync(bytes).length;
}

function walk(s, dir, assets, first) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { walk(s, path, assets, first); continue; }
    const kind = KINDS.find((k) => path.endsWith(`.${k}`));
    if (kind) add(s, path, kind, assets, first);
  }
}

/**
 * Sizes in dist (or its assets folder): js, css and woff2 are the first load
 * named by index.html; gallery and later hold what is fetched afterwards.
 * Without index.html every non-gallery file counts as first load.
 */
export function sizes(dir) {
  const s = {};
  for (const k of KINDS) s[k] = empty();
  s.gallery = empty();
  s.later = empty();
  const { dist, assets } = locate(dir);
  const first = dist === null ? null : firstLoad(dist, assets);
  walk(s, assets, assets, first);
  return s;
}

/** 0 if the first-load JavaScript is at most budgetKb (KB = 1000 bytes), else 1. */
export function verdict(s, budgetKb = BUDGET_KB) {
  return s.js.raw <= budgetKb * 1000 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = "apps/web/dist";
  if (!existsSync(join(dist, "index.html"))) {
    console.log("build the app first: npm run build:web");
    process.exit(2);
  }
  const s = sizes(dist);
  for (const k of KINDS) {
    console.log(`first load ${k} ${(s[k].raw / 1000).toFixed(1)} KB (gzip ${(s[k].gzip / 1000).toFixed(1)} KB)`);
  }
  console.log(`later ${(s.later.raw / 1000).toFixed(1)} KB (gzip ${(s.later.gzip / 1000).toFixed(1)} KB)`);
  console.log(`gallery ${(s.gallery.raw / 1000).toFixed(1)} KB (gzip ${(s.gallery.gzip / 1000).toFixed(1)} KB)`);
  console.log(`first load js ${(s.js.raw / 1000).toFixed(1)} KB vs budget ${BUDGET_KB} KB (${BUDGET_DATE})`);
  process.exit(verdict(s));
}
