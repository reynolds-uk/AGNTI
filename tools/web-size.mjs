#!/usr/bin/env node
// Reports the built web app's size, raw and gzip, against the A1 baseline.
// Plain Node, no packages. Run after `npm run build:web`:
//
//   node tools/web-size.mjs
//
// Exits 0 while the JavaScript stays within 120% of the baseline, else 1.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const KINDS = ["js", "css", "woff2"];
const GALLERY = /^gallery[-.]/;

/** Sum a file (and any files below a folder) into its kind. */
function add(s, file, kind) {
  const bytes = readFileSync(file);
  const bucket = GALLERY.test(basename(file)) ? s.gallery : s[kind];
  bucket.raw += bytes.length;
  bucket.gzip += gzipSync(bytes).length;
}

function walk(s, dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { walk(s, path); continue; }
    const kind = KINDS.find((k) => path.endsWith(`.${k}`));
    if (kind) add(s, path, kind);
  }
}

/** Sizes of .js, .css and .woff2 files in dir, with gallery chunks kept apart. */
export function sizes(dir) {
  const s = {};
  for (const k of KINDS) s[k] = { raw: 0, gzip: 0 };
  s.gallery = { raw: 0, gzip: 0 };
  walk(s, dir);
  return s;
}

/** 0 if js.raw is at most 120% of baselineKb (KB = 1000 bytes), else 1. */
export function verdict(s, baselineKb) {
  return s.js.raw <= baselineKb * 1000 * 1.2 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = "apps/web/dist/assets";
  if (!existsSync(dir)) { console.log("build the app first: npm run build:web"); process.exit(2); }
  const s = sizes(dir);
  for (const k of KINDS) console.log(`${k} ${(s[k].raw / 1000).toFixed(1)} KB (gzip ${(s[k].gzip / 1000).toFixed(1)} KB)`);
  console.log(`gallery ${(s.gallery.raw / 1000).toFixed(1)} KB (gzip ${(s.gallery.gzip / 1000).toFixed(1)} KB)`);
  console.log(`js vs A1 (235 KB): ${((s.js.raw / 1000) - 235).toFixed(1)} KB`);
  process.exit(verdict(s, 235));
}
