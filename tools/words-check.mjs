#!/usr/bin/env node
// Finds words that break the plain-words bar in the web app's text.
// Plain Node, no packages.
//
//   node tools/words-check.mjs [--src <folder>]
//
// Reports one line per finding with its file and line, then a count.
// Exits 1 when there is a finding, else 0.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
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

const NAMES = new Set([
  "agnti", "face id", "touch id", "iphone", "ipad", "mac",
  "today", "chat", "work", "projects", "record", "workshop",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "mon", "tue", "tues", "wed", "thu", "thur", "thurs", "fri", "sat", "sun",
  "january", "february", "march", "april", "may", "june", "july", "august",
  "september", "october", "november", "december",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
]);

const BANNED = [
  { re: /\bplease\b/gi, term: "please", always: true },
  { re: /\boops\b/gi, term: "oops", always: true },
  { re: /\bsorry\b/gi, term: "sorry", always: true },
  { re: /\bsuccessfully\b/gi, term: "successfully", always: true },
  { re: /\binvalid\b/gi, term: "invalid", always: false },
  { re: /\berror occurred\b/gi, term: "error occurred", always: false },
  { re: /\bsomething went wrong\b/gi, term: "something went wrong", always: false },
];

const PAIRS = [
  { a: /\bsign in\b/gi, aName: "sign in", b: /\blog in\b/gi, bName: "log in" },
  { a: /\bsign out\b/gi, aName: "sign out", b: /\blog out\b/gi, bName: "log out" },
  { a: /\bdelete[d]?\b/gi, aName: "delete", b: /\bremove[d]?\b/gi, bName: "remove" },
  { a: /\bprojects?\b/gi, aName: "project", b: /\bworkspaces?\b/gi, bName: "workspace" },
  { a: /\bnotes?\b/gi, aName: "note", b: /\bmemor(?:y|ies)\b/gi, bName: "memory" },
];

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
  const prop = /([A-Za-z_$][\w$-]*)\s*:\s*$/.exec(prefix);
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

  scanTs() {
    const text = this.text;
    const n = text.length;
    const scan = (start, end) => {
      let j = start;
      while (j < end) {
        const c = text[j];
        if (c === "/" && text[j + 1] === "/") {
          const nl = text.indexOf("\n", j + 2);
          j = nl === -1 ? end : nl + 1;
          continue;
        }
        if (c === "/" && text[j + 1] === "*") {
          const close = text.indexOf("*/", j + 2);
          j = close === -1 ? end : close + 2;
          continue;
        }
        if (c === "'" || c === '"') {
          const q = readQuoted(text, j);
          const context = precedingKey(text, j);
          this.addMaybe(q.value, q.contentAt, context);
          j = q.end;
          continue;
        }
        if (c === "`") {
          let k = j + 1;
          let chunkStart = k;
          let chunk = "";
          while (k < end) {
            if (text[k] === "\\" && k + 1 < end) {
              const next = text[k + 1];
              chunk += next === "n" ? "\n" : next === "t" ? "\t" : next;
              k += 2;
              continue;
            }
            if (text[k] === "`") {
              if (chunk !== "") this.addMaybe(chunk, chunkStart, precedingKey(text, j));
              k++;
              break;
            }
            if (text[k] === "$" && text[k + 1] === "{") {
              if (chunk !== "") this.addMaybe(chunk, chunkStart, precedingKey(text, j));
              chunk = "";
              let depth = 1;
              k += 2;
              while (k < end && depth > 0) {
                if (text[k] === "'" || text[k] === '"') {
                  k = readQuoted(text, k).end;
                  continue;
                }
                if (text[k] === "`") {
                  let m = k + 1;
                  while (m < end && text[m] !== "`") {
                    if (text[m] === "\\") m += 2;
                    else m++;
                  }
                  k = m < end ? m + 1 : m;
                  continue;
                }
                if (text[k] === "{") depth++;
                else if (text[k] === "}") depth--;
                k++;
              }
              chunkStart = k;
              continue;
            }
            chunk += text[k];
            k++;
          }
          j = k;
          continue;
        }
        if (c === "/" && isRegexStart(text, j)) {
          j = skipRegex(text, j);
          continue;
        }
        j++;
      }
    };
    scan(0, n);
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
    const text = raw;
    const n = text.length;
    let i = 0;
    while (i < n) {
      const c = text[i];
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
      if (c === "'" || c === '"') {
        const q = readQuoted(text, i);
        this.add(q.value, base + q.contentAt, role);
        i = q.end;
        continue;
      }
      if (c === "`") {
        let j = i + 1;
        let chunkStart = j;
        let chunk = "";
        while (j < n) {
          if (text[j] === "\\" && j + 1 < n) {
            const next = text[j + 1];
            chunk += next === "n" ? "\n" : next === "t" ? "\t" : next;
            j += 2;
            continue;
          }
          if (text[j] === "`") {
            if (chunk !== "") this.add(chunk, base + chunkStart, role);
            j++;
            break;
          }
          if (text[j] === "$" && text[j + 1] === "{") {
            if (chunk !== "") this.add(chunk, base + chunkStart, role);
            chunk = "";
            let depth = 1;
            j += 2;
            while (j < n && depth > 0) {
              if (text[j] === "'" || text[j] === '"') {
                j = readQuoted(text, j).end;
                continue;
              }
              if (text[j] === "`") {
                let k = j + 1;
                while (k < n && text[k] !== "`") {
                  if (text[k] === "\\") k += 2;
                  else k++;
                }
                j = k < n ? k + 1 : k;
                continue;
              }
              if (text[j] === "{") depth++;
              else if (text[j] === "}") depth--;
              j++;
            }
            chunkStart = j;
            continue;
          }
          chunk += text[j];
          j++;
        }
        i = j;
        continue;
      }
      i++;
    }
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
    const text = this.text;
    const n = text.length;
    let i = 0;
    while (i < n) {
      const c = text[i];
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
      if (c === "'" || c === '"') {
        const q = readQuoted(text, i);
        const ctx = precedingKey(text, i);
        this.addMaybe(q.value, q.contentAt, ctx);
        i = q.end;
        continue;
      }
      if (c === "`") {
        let j = i + 1;
        let chunkStart = j;
        let chunk = "";
        while (j < n) {
          if (text[j] === "\\" && j + 1 < n) {
            const next = text[j + 1];
            chunk += next === "n" ? "\n" : next === "t" ? "\t" : next;
            j += 2;
            continue;
          }
          if (text[j] === "`") {
            if (chunk !== "") this.addMaybe(chunk, chunkStart, precedingKey(text, i));
            j++;
            i = j;
            break;
          }
          if (text[j] === "$" && text[j + 1] === "{") {
            if (chunk !== "") this.addMaybe(chunk, chunkStart, precedingKey(text, i));
            chunk = "";
            let depth = 1;
            j += 2;
            while (j < n && depth > 0) {
              if (text[j] === "'" || text[j] === '"') {
                j = readQuoted(text, j).end;
                continue;
              }
              if (text[j] === "{") depth++;
              else if (text[j] === "}") depth--;
              j++;
            }
            chunkStart = j;
            continue;
          }
          chunk += text[j];
          j++;
        }
        if (j >= n) break;
        continue;
      }
      if (c === "/" && isRegexStart(text, i)) {
        i = skipRegex(text, i);
        continue;
      }
      if (c === "<" && this.isJSXStart(i)) {
        i = this.parseJsx(i, "text");
        continue;
      }
      i++;
    }
  }
}

function hasReasonAfter(text, end) {
  const rest = text.slice(end).trim();
  if (rest === "") return false;
  const clean = rest.replace(/^[,.;:!?—\-–)\s]+/, "");
  if (clean === "") return false;
  if (/^(?:\(|\[)\s*[\d\w.-]+\s*(?:\)|\])?[.,;:!?]?$/.test(clean)) return false;
  if (!/\b(?:because|while|when|since|as|for|that|so|after|before|during)\b/i.test(clean)
      && !/^:/.test(rest) && !/^—/.test(rest) && !/^-/.test(rest)) {
    const words = clean.match(/[A-Za-z]+/g) ?? [];
    return words.length >= 4;
  }
  return /[A-Za-z]{2,}/.test(clean);
}

function titleCaseWords(text) {
  let cleaned = text.replace(/\b(?:AGNTI|Face ID|Touch ID)\b/g, " ");
  for (const name of NAMES) {
    if (name.includes(" ")) continue;
    cleaned = cleaned.replace(new RegExp(`\\b${name}\\b`, "gi"), " ");
  }
  const words = cleaned.match(/[A-Za-z]+(?:['’][a-z]+)?/g) ?? [];
  return words.filter((w) => /^[A-Z][a-z]+(?:['’][a-z]+)?$/.test(w));
}

function checkFolder(src) {
  const root = resolve(src);
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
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
  const report = (seg, rule, message, index = seg.index) => {
    const key = `${seg.path}:${index}:${rule}:${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    const line = lineAt(startsByPath.get(seg.path), index);
    findings.push({ path: seg.path, line, index, rule, message });
  };

  for (const seg of segments) {
    if (/!/.test(seg.text)) {
      const at = seg.text.indexOf("!");
      report(seg, "exclamation", `exclamation mark in "${snippet(seg.text)}"`, seg.index + at);
    }
    for (const banned of BANNED) {
      banned.re.lastIndex = 0;
      let match;
      while ((match = banned.re.exec(seg.text)) !== null) {
        if (!banned.always && hasReasonAfter(seg.text, match.index + match[0].length)) continue;
        const at = seg.index + match.index;
        report(seg, "banned-word", `banned word "${banned.term}" in "${snippet(seg.text)}"`, at);
      }
    }
    if (seg.role === "button") {
      const trimmed = seg.text.trim();
      if (/\.$/.test(trimmed) && !/(?:\.\.\.|…)$/.test(trimmed)) {
        report(seg, "button-full-stop", `button text ends with a full stop: "${snippet(trimmed)}"`);
      }
    }
    if (seg.role === "button" || seg.role === "heading") {
      const caps = titleCaseWords(seg.text);
      if (caps.length > 1) {
        report(seg, "title-case", `title case in a ${seg.role}: "${snippet(seg.text)}"`);
      }
    }
  }

  let triple = 0;
  let single = 0;
  for (const seg of segments) {
    triple += (seg.text.match(/\.{3}/g) ?? []).length;
    single += (seg.text.match(/…/g) ?? []).length;
  }
  if (triple !== single) {
    const wrong = triple > single ? "…" : "...";
    const right = triple > single ? "..." : "…";
    const re = triple > single ? /…/g : /\.{3}/g;
    for (const seg of segments) {
      if (!re.test(seg.text)) continue;
      report(seg, "ellipsis", `use "${right}" not "${wrong}" in "${snippet(seg.text)}"`);
    }
  }

  const variants = PAIRS.map((pair) => ({ ...pair, aHits: [], bHits: [] }));
  const cancelHits = [];
  const stopJobHits = [];
  const stopFiles = new Set();
  for (const seg of segments) {
    if (/\bstop(?:ping|ped)?\b/i.test(seg.text) && /\b(?:job|jobs|run|running)\b/i.test(seg.text)) {
      stopJobHits.push(seg);
      stopFiles.add(seg.path);
    }
  }
  for (const seg of segments) {
    for (const pair of variants) {
      pair.a.lastIndex = 0;
      if (pair.a.test(seg.text)) pair.aHits.push(seg);
      pair.b.lastIndex = 0;
      if (pair.b.test(seg.text)) pair.bHits.push(seg);
    }
    if (/\bcancel\b/i.test(seg.text)) {
      const withJob = /\b(?:job|jobs|run|running|task|work|stop)\b/i.test(seg.text);
      const jobFile = /job/i.test(seg.path) || stopFiles.has(seg.path);
      if (withJob || (seg.role === "button" && jobFile)) cancelHits.push(seg);
    }
  }
  for (const pair of variants) {
    if (pair.aHits.length > 0 && pair.bHits.length > 0) {
      const message = `"${pair.aName}" and "${pair.bName}" are both used for one thing`;
      for (const seg of pair.aHits) report(seg, "word-pair", message);
      for (const seg of pair.bHits) report(seg, "word-pair", message);
    }
  }
  if (stopJobHits.length > 0 && cancelHits.length > 0) {
    const message = '"stop" and "cancel" are both used for a running job';
    for (const seg of stopJobHits) report(seg, "word-pair", message);
    for (const seg of cancelHits) report(seg, "word-pair", message);
  }

  findings.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.index - b.index || a.rule.localeCompare(b.rule));
  return { files: files.length, findings };
}

function parseArgs(argv) {
  const args = { src: DEFAULT_SRC };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--src") {
      const value = argv[++i];
      if (value === undefined) return null;
      args.src = value;
    } else if (arg.startsWith("--src=")) {
      args.src = arg.slice("--src=".length);
    } else {
      return null;
    }
  }
  return args;
}

function main(argv) {
  const args = parseArgs(argv);
  if (!args) {
    process.stderr.write("words-check: usage: node tools/words-check.mjs [--src <folder>]\n");
    return 1;
  }
  let result;
  try {
    if (!statSync(args.src).isDirectory()) throw new Error("not a folder");
    result = checkFolder(args.src);
  } catch {
    process.stderr.write("words-check: the source folder could not be read\n");
    return 1;
  }
  for (const item of result.findings) {
    process.stdout.write(`${item.path}:${item.line}: ${item.message}\n`);
  }
  const total = result.findings.length;
  process.stdout.write(`${total} finding${total === 1 ? "" : "s"}\n`);
  return total > 0 ? 1 : 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}

export { checkFolder };
