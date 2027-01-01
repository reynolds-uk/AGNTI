#!/usr/bin/env node
// AGNTI repository checks. No dependencies.
//
//   node tools/checks/run.mjs --all      check every tracked file (CI)
//   node tools/checks/run.mjs --staged   check what is about to be committed (pre-commit hook)
//
// Three checks:
//   secrets  - anything that looks like a key, token or private key
//   names    - personal or machine details: emails, private addresses, home
//              folders, and every name on the owner's private list
//   vendors  - a vendor or product name outside an adapter
//
// The private list never lives in this repository. It is read from the
// AGNTI_DENYLIST variable (CI), or from the file named by
// `git config agnti.denylist` (a local setting, never committed).
// Matches from the private list are reported by number, never by the name.

import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = new Set(process.argv.slice(2));
const mode = args.has("--staged") ? "staged" : "all";
const requireDenylist = args.has("--require-denylist");

const git = (...a) => execFileSync("git", a, { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });

// ---------- which files ----------
function listFiles() {
  const out = mode === "staged"
    ? git("diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR")
    : git("ls-files", "-z");
  return out.toString("utf8").split("\0").filter(Boolean);
}
function readFile(path) {
  return mode === "staged" ? git("show", `:${path}`) : readFileSync(path);
}

// ---------- check 1: secrets ----------
const SECRET_PATTERNS = [
  ["private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["cloud access key id", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["code-host token", /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b/],
  ["model provider key", /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}\b/],
  ["chat app token", /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/],
  ["cloud API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["payment key", /\b[rs]k_live_[0-9A-Za-z]{20,}\b/],
  ["password or token in a URL", /[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s:/@]{6,}@/i],
  ["key assigned a value", /\b[A-Za-z0-9_]*(?:api[_-]?key|secret|token|passwd|password)[A-Za-z0-9_]*\s*[:=]\s*["']?[A-Za-z0-9_\-+/=.]{20,}/i],
];

// ---------- check 2: personal and machine details ----------
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const EMAIL_OK = /@(?:users\.noreply\.github\.com|example\.(?:com|org|net)|[a-z0-9.-]+\.(?:example|test|invalid))$/i;
const NAME_PATTERNS = [
  ["private network address", /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}\b/],
  ["private network host name", /\b[a-z0-9-]+\.(?:ts\.net|local|lan|home\.arpa)\b/i],
  ["home folder", /(?:\/Users\/|\/home\/)(?!you\b|user\b|example\b|runner\b|<)[A-Za-z0-9._-]+/],
];

function loadDenylist() {
  let text = process.env.AGNTI_DENYLIST ?? "";
  if (!text) {
    try {
      const p = execFileSync("git", ["config", "--get", "agnti.denylist"], { encoding: "utf8" }).trim()
        .replace(/^~(?=\/)/, process.env.HOME ?? "~");
      if (p && existsSync(p)) text = readFileSync(p, "utf8");
    } catch { /* not set */ }
  }
  const entries = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const ignoreCase = line.startsWith("i:");
    const word = ignoreCase ? line.slice(2) : line;
    const esc = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    entries.push(new RegExp(`(?<![A-Za-z0-9])${esc}(?![A-Za-z0-9])`, ignoreCase ? "i" : ""));
  }
  return entries;
}

// Three lines may carry the owner's name: the copyright in NOTICE, "Created by" in the README, and the author in CITATION.cff.
const CREDIT_LINES = {
  NOTICE: /^Copyright \d{4}/,
  "README.md": /^Created by \[[\p{L} ]+\]\(https:\/\/[^\s)]+\)\.$/u,
  "CITATION.cff": /^ {2}[- ] (given-names|family-names|website): \S+$/,
};
const isCreditLine = (path, line) => Object.hasOwn(CREDIT_LINES, path) && CREDIT_LINES[path].test(line);

// ---------- check 3: vendor names ----------
const VENDOR_ALLOWED = [
  /^packages\/engines\//,
  /^packages\/isolation\//,
  /(^|\/)adapters\//,
  /^\.github\//,
  /^docs\/THIRD-PARTY\.md$/,
  /^docs\/guide\//, // so do the pages the website shows
  /^README\.md$/, // the front page says which AIs a person can use, by name
  /^NOTICE$/,
  /^CITATION\.cff$/, // how to credit AGNTI, with the address of its code
  /^tools\/checks\//,
  /^apps\/helper\/priv\/runtime-env\.ts$/, // the sandbox runtime's own variable names; agnti-priv is installed flat, so no adapters folder
  /^tools\/public-tree-exclusions\.txt$/,
  /(^|\/)fonts\/OFL\.txt$/, // the font licence, kept word for word
  /(^|\/)package-lock\.json$/, // generated third-party metadata (funding links), at the root and in docs/site; the names and secrets checks still run on it
];
const vendors = readFileSync(join(here, "vendors.txt"), "utf8").split(/\r?\n/)
  .map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
  .map((w) => [w, new RegExp(`(?<![A-Za-z0-9])${w}(?![A-Za-z0-9])`, "i")]);

// ---------- check 4: the exclusion list ----------
// Paths that must never be in the repository at all (tools/public-tree-exclusions.txt).
function globToRegex(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") { re += glob[i + 2] === "/" ? "(?:.*/)?" : ".*"; i += glob[i + 2] === "/" ? 2 : 1; }
    else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}
const exclusionFile = join(here, "..", "public-tree-exclusions.txt");
const exclusions = existsSync(exclusionFile)
  ? readFileSync(exclusionFile, "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
      .map((l) => (l.startsWith("!") ? [false, globToRegex(l.slice(1))] : [true, globToRegex(l)]))
  : [];
const isExcluded = (path) => {
  let out = false;
  for (const [deny, re] of exclusions) if (re.test(path)) out = deny;
  return out;
};

// ---------- run ----------
const denylist = loadDenylist();
const problems = [];
const files = listFiles();

for (const path of files) {
  if (isExcluded(path)) { problems.push(`excluded ${path}  on the exclusion list: it must never be committed`); continue; }
  let buf;
  try { buf = readFile(path); } catch { continue; }
  if (buf.includes(0)) continue; // binary
  const lines = buf.toString("utf8").split(/\r?\n/);
  const vendorOk = VENDOR_ALLOWED.some((r) => r.test(path));
  lines.forEach((line, i) => {
    const at = `${path}:${i + 1}`;
    for (const [what, re] of SECRET_PATTERNS) if (re.test(line)) problems.push(`secrets  ${at}  ${what}`);
    for (const m of line.matchAll(EMAIL)) if (!EMAIL_OK.test(m[0])) problems.push(`names    ${at}  email address`);
    for (const [what, re] of NAME_PATTERNS) if (re.test(line)) problems.push(`names    ${at}  ${what}`);
    if (!isCreditLine(path, line)) {
      denylist.forEach((re, n) => { if (re.test(line)) problems.push(`names    ${at}  private list entry #${n + 1}`); });
    }
    if (!vendorOk) for (const [w, re] of vendors) if (re.test(line)) problems.push(`vendors  ${at}  "${w}" outside an adapter`);
  });
}

console.log(`checks: ${files.length} file(s), ${mode}, private list: ${denylist.length} entr${denylist.length === 1 ? "y" : "ies"}`);
let failed = problems.length > 0;
if (denylist.length === 0) {
  const msg = "no private list found: set AGNTI_DENYLIST, or `git config agnti.denylist <file>`";
  if (requireDenylist) { console.error(`FAIL  ${msg}`); failed = true; }
  else console.warn(`WARN  ${msg}`);
}
for (const p of problems) console.error(`FAIL  ${p}`);
if (failed) {
  console.error(`\n${problems.length} problem(s). Nothing should be committed until they are fixed.`);
  process.exit(1);
}
console.log("checks: passed");
