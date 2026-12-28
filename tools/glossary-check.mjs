#!/usr/bin/env node
// Reports where the web app or the docs use a word other than the glossary's
// chosen word.
// Plain Node, no packages.
//
//   node tools/glossary-check.mjs [--src <folder>] [--docs <folder>] [--strict] [--json]
//
// Without --docs it reads the same visible strings as words-check. With --docs
// it reads the prose of every .md file under the folder. Reports only; it
// changes no screen. Prints one line per finding, then a count line. Exits 0
// unless --strict is given and there is a finding.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SRC = join(HERE, "..", "apps", "web", "src");

const VISIBLE_KEYS = new Set([
  "label", "title", "aria-label", "placeholder", "message", "reason", "body",
  "action", "cancel", "hint", "error", "why", "words", "line", "description",
  "text", "note", "prompt", "heading", "status", "setup", "alt", "retryLabel",
  "problem", "check", "nameError",
]);

const BUTTON_TAGS = new Set(["button", "Button", "IconButton"]);
const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "SectionHeader"]);
const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return starts;
}

function lineAt(starts, index) {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (starts[mid] <= index) low = mid;
    else high = mid - 1;
  }
  return low + 1;
}

function snippet(text) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 48 ? `${clean.slice(0, 45)}...` : clean;
}

function isTechnicalString(value) {
  const t = value.trim();
  if (t === "" || !/[A-Za-z]/.test(t)) return true;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return true;
  if (/^(?:\.{0,2}\/|\/)[^\s]+$/.test(t)) return true;
  if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(t) && !/^[A-Z]/.test(t)) return true;
  if (/^[a-z0-9_-]+(?:\.[a-z0-9_-]+)+$/i.test(t) && !/\s/.test(t)) return true;
  if (/^[a-z]+(?:-[a-z]+)+$/.test(t)) return true;
  return false;
}

function looksProse(value) {
  const t = value.trim();
  if (isTechnicalString(t)) return false;
  if (/\s/.test(t)) return true;
  if (/[.!?…:;,'’]/.test(t)) return true;
  if (/^[A-Z][a-z]+$/.test(t)) return true;
  return false;
}

function keyRole(key) {
  if (key === "title" || key === "heading") return "heading";
  if (key === "action" || key === "cancel" || key === "retryLabel" || key === "label") return "button";
  return "text";
}

function constRole(input) {
  const name = input.toUpperCase();
  if (/(?:^|_)(?:TITLE|HEADER|HEADING)(?:_|$)/.test(name)) return "heading";
  if (/(?:^|_)(?:ACTION|BUTTON|LABEL|RETRY|CANCEL|SUBMIT|CONTINUE|EMPTY_ACTION)(?:_|$)/.test(name) ||
      /_(?:BUTTON|ACTION)_LABEL$/.test(name)) return "button";
  return "text";
}

function visibleConstName(input) {
  const name = input.toUpperCase();
  return /(?:^|_)(?:TITLE|BODY|LABEL|ACTION|WHY|NOTE|WORDS|LINE|MESSAGE|REASON|ERROR|HINT|TEXT|PROMPT|STATUS|HEADING|ADDED|DONE|EMPTY|RETRY|SETUP|CHECKING)(?:_|$)/.test(name);
}

function isRegexStart(text, i) {
  let j = i - 1;
  while (j >= 0 && /\s/.test(text[j])) j--;
  if (j < 0) return true;
  const prev = text[j];
  if ("([{,;:=!?&|+-*%^~<>".includes(prev)) return true;
  if (/[A-Za-z0-9_$]/.test(prev)) {
    let k = j;
    while (k >= 0 && /[A-Za-z0-9_$]/.test(text[k])) k--;
    const word = text.slice(k + 1, j + 1);
    return ["return", "typeof", "instanceof", "in", "of", "delete", "void", "new", "throw", "case", "yield", "await", "else", "do"].includes(word);
  }
  return false;
}

function skipRegex(text, i) {
  let j = i + 1;
  let inClass = false;
  while (j < text.length) {
    const c = text[j];
    if (c === "\\" && j + 1 < text.length) { j += 2; continue; }
    if (c === "\n") return j;
    if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (c === "/" && !inClass) {
      j++;
      while (j < text.length && /[a-z]/i.test(text[j])) j++;
      return j;
    }
    j++;
  }
  return j;
}

function readQuoted(text, i) {
  const quote = text[i];
  let j = i + 1;
  let value = "";
  while (j < text.length && text[j] !== quote) {
    if (text[j] === "\\" && j + 1 < text.length) {
      const next = text[j + 1];
      value += next === "n" ? "\n" : next === "t" ? "\t" : next;
      j += 2;
    } else {
      value += text[j];
      j++;
    }
  }
  return { end: j < text.length ? j + 1 : j, value, contentAt: i + 1 };
}

function precedingKey(text, at) {
  const prefix = text.slice(Math.max(0, at - 160), at);
  const prop = /["']?([A-Za-z_$][\w$-]*)["']?\s*:\s*$/.exec(prefix);
  if (prop) return { type: "key", name: prop[1] };
  const decl = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*$/.exec(prefix);
  if (decl) return { type: "const", name: decl[1] };
  return null;
}

function skippedThrow(text, at) {
  const prefix = text.slice(Math.max(0, at - 80), at);
  return /\b(?:throw\s+new|new)\s+[A-Za-z]*Error\s*\(\s*$/.test(prefix);
}

class Collector {
  constructor(path, text, ext) {
    this.path = path;
    this.text = text;
    this.ext = ext;
    this.starts = lineStarts(text);
    this.segments = [];
    this.seen = new Set();
  }

  lineAt(index) {
    return lineAt(this.starts, index);
  }

  add(value, index, role) {
    const clean = value.replace(/\s+/g, " ").trim();
    if (clean === "" || !/[A-Za-z]/.test(clean)) {
      if (!/[!…]|\.{3}/.test(clean)) return;
    }
    const key = `${this.lineAt(index)}:${index}:${role}:${clean}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.segments.push({
      path: this.path,
      line: this.lineAt(index),
      index,
      text: clean,
      role,
    });
  }

  addMaybe(value, index, context) {
    if (context && (/^(?:data-)?test-?id$/i.test(context.name) || /(?:^|_)test_?id$/i.test(context.name))) return;
    let role = "text";
    let visible = false;
    if (context) {
      if (context.type === "key") {
        if (VISIBLE_KEYS.has(context.name)) visible = true;
        role = keyRole(context.name);
      } else if (context.type === "const") {
        if (visibleConstName(context.name)) visible = true;
        role = constRole(context.name);
      }
    }
    if (!visible && looksProse(value)) visible = true;
    if (!visible) return;
    if (skippedThrow(this.text, index - 1)) return;
    this.add(value, index, role);
  }

  scanCodeRange(start, end, emit, jsxRole, inheritedContextAt = null) {
    const text = this.text;
    let i = start;
    while (i < end) {
      const c = text[i];
      if (c === "/" && text[i + 1] === "/") {
        const nl = text.indexOf("\n", i + 2);
        i = nl === -1 ? end : nl + 1;
        continue;
      }
      if (c === "/" && text[i + 1] === "*") {
        const close = text.indexOf("*/", i + 2);
        i = close === -1 ? end : close + 2;
        continue;
      }
      if (c === "'" || c === '"') {
        const q = readQuoted(text, i);
        emit(q.value, q.contentAt, inheritedContextAt ?? i);
        i = q.end;
        continue;
      }
      if (c === "`") {
        i = this.scanTemplate(i, end, emit, jsxRole, inheritedContextAt ?? i);
        continue;
      }
      if (c === "/" && isRegexStart(text, i)) {
        i = skipRegex(text, i);
        continue;
      }
      if (c === "<" && this.isJSXStart(i)) {
        const after = this.parseJsx(i, jsxRole);
        i = after > i ? after : i + 1;
        continue;
      }
      i++;
    }
  }

  scanTemplate(start, end, emit, jsxRole, contextAt) {
    const text = this.text;
    let i = start + 1;
    let chunkStart = i;
    let chunk = "";
    const flush = () => {
      if (chunk !== "") emit(chunk, chunkStart, contextAt);
      chunk = "";
    };
    while (i < end) {
      if (text[i] === "\\" && i + 1 < end) {
        const next = text[i + 1];
        chunk += next === "n" ? "\n" : next === "t" ? "\t" : next;
        i += 2;
        continue;
      }
      if (text[i] === "`") {
        flush();
        return i + 1;
      }
      if (text[i] === "$" && text[i + 1] === "{") {
        flush();
        const innerStart = i + 2;
        const after = this.findBraceEnd(innerStart);
        const innerEnd = Math.max(innerStart, after - 1);
        this.scanCodeRange(innerStart, innerEnd, emit, jsxRole, contextAt);
        i = after > i ? after : i + 2;
        chunkStart = i;
        continue;
      }
      chunk += text[i];
      i++;
    }
    flush();
    return i;
  }

  scanTs() {
    const emit = (value, at, contextAt) => {
      this.addMaybe(value, at, precedingKey(this.text, contextAt));
    };
    this.scanCodeRange(0, this.text.length, emit, "text");
  }

  isJSXStart(i) {
    const text = this.text;
    const next = text[i + 1];
    if (next !== ">" && !(next && /[A-Za-z_$]/.test(next))) return false;
    let j = i - 1;
    while (j >= 0 && /\s/.test(text[j])) j--;
    if (j < 0) return true;
    const prev = text[j];
    if ("(=,?:!&|{[;".includes(prev)) return true;
    if (prev === ">" && text[j - 1] === "=") return true;
    if (/[A-Za-z0-9_$]/.test(prev)) {
      let k = j;
      while (k >= 0 && /[A-Za-z0-9_$]/.test(text[k])) k--;
      const word = text.slice(k + 1, j + 1);
      return ["return", "yield", "await", "case", "default", "throw", "else", "do", "in", "of"].includes(word);
    }
    return false;
  }

  attrRole(tagName, attrName) {
    if (attrName === "action" || attrName === "cancel" || attrName === "retryLabel") return "button";
    if (attrName === "title") {
      if (HEADING_TAGS.has(tagName) || ["Page", "Sheet", "Empty", "ErrorState", "Dialog"].includes(tagName)) return "heading";
      if (BUTTON_TAGS.has(tagName)) return "button";
      return "text";
    }
    if (attrName === "label") {
      if (BUTTON_TAGS.has(tagName) || tagName === "Segmented") return "button";
      return "text";
    }
    if (attrName === "aria-label" && BUTTON_TAGS.has(tagName)) return "button";
    return "text";
  }

  isVisibleAttr(name) {
    return VISIBLE_KEYS.has(name) || name === "aria-label" || name === "aria-description";
  }

  scanJsxExpression(raw, base, role) {
    const emit = (value, at) => this.add(value, at, role);
    this.scanCodeRange(base, base + raw.length, emit, role);
  }

  parseJsx(i, parentRole) {
    const text = this.text;
    const n = text.length;
    i++;
    let tagName = "";
    let selfClosing = false;
    const attrs = [];
    if (text[i] === ">") {
      i++;
    } else {
      let j = i;
      while (j < n && /[A-Za-z0-9_$.:-]/.test(text[j])) j++;
      tagName = text.slice(i, j);
      i = j;
      while (i < n) {
        while (i < n && /\s/.test(text[i])) i++;
        if (text[i] === "/" && text[i + 1] === ">") {
          selfClosing = true;
          i += 2;
          break;
        }
        if (text[i] === ">") {
          i++;
          break;
        }
        if (text[i] === "{") {
          i = this.findBraceEnd(i + 1);
          continue;
        }
        const nameMatch = /^[A-Za-z_:@][\w:.-]*/.exec(text.slice(i));
        if (!nameMatch) { i++; continue; }
        const name = nameMatch[0];
        i += name.length;
        while (i < n && /\s/.test(text[i])) i++;
        let kind = "flag";
        let valueAt = i;
        let expr = null;
        if (text[i] === "=") {
          i++;
          while (i < n && /\s/.test(text[i])) i++;
          if (text[i] === '"' || text[i] === "'") {
            const q = readQuoted(text, i);
            kind = "string";
            valueAt = q.contentAt;
            expr = q.value;
            i = q.end;
          } else if (text[i] === "{") {
            kind = "expr";
            const startExpr = i + 1;
            const endExpr = this.findBraceEnd(startExpr);
            valueAt = startExpr;
            expr = text.slice(startExpr, Math.max(startExpr, endExpr - 1));
            i = endExpr;
          } else {
            let k = i;
            while (k < n && !/[\s>]/.test(text[k])) k++;
            kind = "string";
            valueAt = i;
            expr = text.slice(i, k);
            i = k;
          }
        }
        attrs.push({ name, kind, valueAt, expr });
      }
    }

    const elementRole = BUTTON_TAGS.has(tagName)
      ? "button"
      : HEADING_TAGS.has(tagName)
        ? "heading"
        : parentRole;

    for (const attr of attrs) {
      if (!this.isVisibleAttr(attr.name)) continue;
      const role = this.attrRole(tagName, attr.name);
      if (attr.kind === "string") {
        this.add(attr.expr ?? "", attr.valueAt, role);
      } else if (attr.kind === "expr") {
        this.scanJsxExpression(attr.expr ?? "", attr.valueAt, role);
      }
    }

    if (selfClosing || VOID_TAGS.has(tagName)) return i;

    let textStart = i;
    const flushText = (end) => {
      if (end > textStart) {
        const raw = text.slice(textStart, end);
        const first = raw.search(/\S/);
        if (first !== -1) this.add(raw, textStart + first, elementRole);
      }
    };
    while (i < n) {
      if (text[i] === "<" && text[i + 1] === "/") {
        flushText(i);
        i += 2;
        while (i < n && /\s/.test(text[i])) i++;
        const nameStart = i;
        while (i < n && /[A-Za-z0-9_$.:-]/.test(text[i])) i++;
        const closeName = text.slice(nameStart, i);
        const close = text.indexOf(">", i);
        i = close === -1 ? n : close + 1;
        if (closeName === tagName) return i;
        textStart = i;
        continue;
      }
      if (text[i] === "{") {
        flushText(i);
        const end = this.findBraceEnd(i + 1);
        const raw = text.slice(i + 1, Math.max(i + 1, end - 1));
        this.scanJsxExpression(raw, i + 1, elementRole);
        i = end;
        textStart = i;
        continue;
      }
      if (text[i] === "<" && (text[i + 1] === ">" || (text[i + 1] && /[A-Za-z_$]/.test(text[i + 1])))) {
        flushText(i);
        i = this.parseJsx(i, elementRole);
        textStart = i;
        continue;
      }
      i++;
    }
    flushText(n);
    return n;
  }

  findBraceEnd(start) {
    const text = this.text;
    const n = text.length;
    let i = start;
    let depth = 1;
    while (i < n && depth > 0) {
      const c = text[i];
      if (c === "'" || c === '"') {
        i = readQuoted(text, i).end;
        continue;
      }
      if (c === "`") {
        let j = i + 1;
        while (j < n && text[j] !== "`") {
          if (text[j] === "\\") j += 2;
          else if (text[j] === "$" && text[j + 1] === "{") j = this.findBraceEnd(j + 2);
          else j++;
        }
        i = j < n ? j + 1 : j;
        continue;
      }
      if (c === "/" && text[i + 1] === "/") {
        const nl = text.indexOf("\n", i + 2);
        i = nl === -1 ? n : nl + 1;
        continue;
      }
      if (c === "/" && text[i + 1] === "*") {
        const close = text.indexOf("*/", i + 2);
        i = close === -1 ? n : close + 2;
        continue;
      }
      if (c === "{") depth++;
      else if (c === "}") depth--;
      i++;
    }
    return i;
  }

  scanTsx() {
    const emit = (value, at, contextAt) => {
      this.addMaybe(value, at, precedingKey(this.text, contextAt));
    };
    this.scanCodeRange(0, this.text.length, emit, "text");
  }
}

// The glossary: one chosen word for each thing a person meets, and the words
// not to use instead in text shown on a screen.
export const GLOSSARY = [
  {
    thing: "A piece of work a worker does",
    word: "job",
    notThese: [
      { word: "task", factoryException: true },
      { word: "run", only: "noun" },
      { word: "mission" },
      { word: "ticket" },
    ],
  },
  {
    thing: "Who does a job",
    word: "worker",
    notThese: [{ word: "agent" }, { word: "bot" }, { word: "assistant" }],
  },
  {
    thing: "One thing in the record",
    word: "item",
    notThese: [{ word: "entry" }],
  },
  {
    thing: "Everything the person has kept",
    word: "record",
    notThese: [
      { word: "database" },
      { word: "vault" },
      { word: "knowledge base" },
    ],
  },
  {
    thing: "A group of items",
    word: "project",
    notThese: [{ word: "workspace" }, { word: "collection" }],
  },
  {
    thing: "A set of items brought in together",
    word: "pack",
    notThese: [{ word: "bundle" }],
  },
  {
    thing: "A job asking before it spends or acts",
    word: "approval",
    notThese: [
      { word: "permission request" },
      { word: "authorisation" },
      { word: "sign-off" },
    ],
  },
  {
    thing: "A job that starts by itself at set times",
    word: "schedule",
    notThese: [
      { word: "cron" },
      { word: "routine" },
      { word: "automation" },
      { word: "recurring job" },
    ],
  },
  {
    thing: "The morning summary",
    word: "brief",
    notThese: [{ word: "digest" }],
  },
  {
    thing: "What answers in Chat",
    word: "model",
    notThese: [{ word: "LLM" }, { word: "AI model" }],
  },
];

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function termPattern(term) {
  if (/^entry$/i.test(term)) return "entr(?:y|ies)";
  if (/^sign-off$/i.test(term)) return "sign[\\s-]?offs?";
  const parts = term.split(/\s+/);
  const last = parts.pop() ?? "";
  const tail = `${escapeRegex(last)}s?`;
  return [...parts.map(escapeRegex), tail].join("\\s+");
}

function termMatches(text, term) {
  const found = [];
  const push = (re, group = 0) => {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(text)) !== null) {
      const value = match[group] ?? match[0];
      const offset = group === 0 ? match.index : match.index + match[0].lastIndexOf(value);
      found.push({ index: offset, found: value.replace(/\s+/g, " ") });
    }
  };

  if (term.word === "run" && term.only === "noun") {
    push(/\b(?:a|the|this)\s+(run)\b/gi, 1);
    const numbered = /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|no)\s+(runs?)\b/gi;
    let match;
    while ((match = numbered.exec(text)) !== null) {
      const before = text.slice(0, match.index);
      if (/[£$€][\d.,]*\s*$/.test(before)) continue;
      const value = match[1];
      found.push({
        index: match.index + match[0].lastIndexOf(value),
        found: value.replace(/\s+/g, " "),
      });
    }
    return found;
  }

  push(new RegExp(`\\b${termPattern(term.word)}\\b`, "gi"));
  return found;
}

function findTerms(text, name) {
  const found = [];
  for (const entry of GLOSSARY) {
    for (const term of entry.notThese) {
      if (term.factoryException && name.startsWith("factory")) continue;
      for (const match of termMatches(text, term)) {
        found.push({ index: match.index, found: match.found, use: entry.word });
      }
    }
  }
  return found;
}

function sortFindings(items) {
  items.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.index - b.index || a.use.localeCompare(b.use));
}

function checkFolder(src) {
  const root = resolve(src);
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.toLowerCase() === "gallery") continue;
        walk(full);
      } else if (entry.isFile()) {
        if (entry.name.endsWith(".tsx") || entry.name.endsWith("-words.ts") || entry.name.endsWith("-model.ts")) {
          files.push(full);
        }
      }
    }
  };
  walk(root);
  files.sort();

  const segments = [];
  const startsByPath = new Map();
  for (const file of files) {
    const path = relative(root, file).split(sep).join("/");
    const text = readFileSync(file, "utf8");
    startsByPath.set(path, lineStarts(text));
    const collector = new Collector(path, text, file.endsWith(".tsx") ? "tsx" : "ts");
    if (file.endsWith(".tsx")) collector.scanTsx();
    else collector.scanTs();
    segments.push(...collector.segments);
  }
  segments.sort((a, b) => a.path.localeCompare(b.path) || a.index - b.index);

  const findings = [];
  const seen = new Set();
  for (const seg of segments) {
    const name = basename(seg.path).toLowerCase();
    for (const match of findTerms(seg.text, name)) {
      const at = seg.index + match.index;
      const line = lineAt(startsByPath.get(seg.path), at);
      const key = `${seg.path}:${line}:${at}:${match.found.toLowerCase()}:${match.use}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push({ file: seg.path, line, index: at, found: match.found, use: match.use });
    }
  }
  sortFindings(findings);
  return {
    files: files.length,
    findings: findings.map(({ index, ...rest }) => rest),
  };
}

// Masks anything on a markdown line that is not prose, keeping column positions.
function maskInline(line) {
  const chars = line.split("");
  const mask = (start, end) => {
    for (let k = start; k < end && k < chars.length; k++) chars[k] = " ";
  };
  let i = 0;
  while (i < line.length) {
    if (line[i] === "\\") {
      i += 2;
      continue;
    }
    if (line[i] === "`") {
      let n = 0;
      while (line[i + n] === "`") n++;
      let j = i + n;
      let close = -1;
      while (j < line.length) {
        if (line[j] === "`") {
          let m = 0;
          while (line[j + m] === "`") m++;
          if (m === n) {
            close = j + m;
            break;
          }
          j += m;
        } else {
          j++;
        }
      }
      if (close !== -1) {
        mask(i, close);
        i = close;
      } else {
        i += n;
      }
      continue;
    }
    i++;
  }
  let out = chars.join("");
  out = out.replace(/\{#[-A-Za-z0-9_:.]+\}|\{[.#][^}\n]*\}/g, (m) => " ".repeat(m.length));
  if (/^ {0,3}\[[^\]]+\]:\s*\S+/.test(out)) return " ".repeat(out.length);
  out = out.replace(/(!?\[[^\]]*\])(\([^)\n]*\))/g, (m, label, address) => label + " ".repeat(address.length));
  out = out.replace(/<[^>\n]+>/g, (m) => " ".repeat(m.length));
  out = out.replace(/\bhttps?:\/\/[^\s<>()]+/gi, (m) => " ".repeat(m.length));
  return out;
}

function proseLines(text) {
  const lines = text.split(/\r?\n/);
  let start = 0;
  if (lines.length > 0 && /^---[ \t]*$/.test(lines[0].replace(/^\uFEFF/, ""))) {
    for (let i = 1; i < lines.length; i++) {
      if (/^(?:---|\.\.\.)[ \t]*$/.test(lines[i])) {
        start = i + 1;
        break;
      }
    }
  }
  const prose = [];
  let fence = null;
  for (let i = start; i < lines.length; i++) {
    const raw = lines[i];
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(raw);
    if (fence) {
      if (marker && marker[1][0] === fence.char && marker[1].length >= fence.length && /^[ \t]*$/.test(marker[2])) {
        fence = null;
      }
      continue;
    }
    if (marker) {
      fence = { char: marker[1][0], length: marker[1].length };
      continue;
    }
    const masked = maskInline(raw);
    if (/[A-Za-z]/.test(masked)) prose.push({ line: i + 1, text: masked });
  }
  return prose;
}

function checkDocsFolder(docs) {
  const root = resolve(docs);
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(".md")) files.push(full);
    }
  };
  walk(root);
  files.sort();

  const findings = [];
  const seen = new Set();
  for (const file of files) {
    const path = relative(root, file).split(sep).join("/");
    const name = basename(path).toLowerCase();
    const text = readFileSync(file, "utf8");
    for (const row of proseLines(text)) {
      for (const match of findTerms(row.text, name)) {
        const key = `${path}:${row.line}:${match.index}:${match.found.toLowerCase()}:${match.use}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({ file: path, line: row.line, index: match.index, found: match.found, use: match.use });
      }
    }
  }
  sortFindings(findings);
  return {
    files: files.length,
    findings: findings.map(({ index, ...rest }) => rest),
  };
}

function parseArgs(argv) {
  const args = { src: DEFAULT_SRC, docs: null, strict: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--strict") args.strict = true;
    else if (arg === "--json") args.json = true;
    else if (arg === "--src") {
      const value = argv[++i];
      if (value === undefined) return null;
      args.src = value;
    } else if (arg.startsWith("--src=")) {
      args.src = arg.slice("--src=".length);
    } else if (arg === "--docs") {
      const value = argv[++i];
      if (value === undefined) return null;
      args.docs = value;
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
    process.stderr.write("glossary-check: usage: node tools/glossary-check.mjs [--src <folder>] [--docs <folder>] [--strict] [--json]\n");
    return 1;
  }
  const docsMode = args.docs !== null;
  let result;
  if (docsMode) {
    try {
      if (!statSync(args.docs).isDirectory()) {
        process.stderr.write(`glossary-check: the docs folder is not a folder: ${args.docs}\n`);
        return 2;
      }
      result = checkDocsFolder(args.docs);
    } catch (error) {
      if (error && error.code === "ENOENT") {
        process.stderr.write(`glossary-check: the docs folder does not exist: ${args.docs}\n`);
      } else {
        process.stderr.write(`glossary-check: the docs folder could not be read: ${args.docs}\n`);
      }
      return 2;
    }
  } else {
    try {
      if (!statSync(args.src).isDirectory()) throw new Error("not a folder");
      result = checkFolder(args.src);
    } catch {
      process.stderr.write("glossary-check: the source folder could not be read\n");
      return 1;
    }
  }
  const findings = result.findings;
  if (args.json) {
    process.stdout.write(`${JSON.stringify(findings, null, 2)}\n`);
  } else {
    for (const item of findings) {
      process.stdout.write(`${item.file}:${item.line}: "${item.found}" -> use "${item.use}"\n`);
    }
    const total = findings.length;
    const fileCount = new Set(findings.map((item) => item.file)).size;
    process.stdout.write(`${total} finding${total === 1 ? "" : "s"} in ${fileCount} file${fileCount === 1 ? "" : "s"}\n`);
  }
  return args.strict && findings.length > 0 ? 1 : 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}

export { checkFolder, checkDocsFolder };
