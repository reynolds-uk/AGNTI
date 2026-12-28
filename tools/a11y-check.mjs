#!/usr/bin/env node
// Finds accessibility rule breaks in the web app's .tsx files.
// Plain Node, no packages.
//
//   node tools/a11y-check.mjs [--src <folder>] [--strict]
//
// Reports one line per finding with its file and line, then a count.
// Errors make it exit 1; warnings make it exit 1 only with --strict.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SRC = join(HERE, "..", "apps", "web", "src");
const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const IGNORED_WORDS = new Set(["true", "false", "null", "undefined", "function", "new", "typeof", "void", "return", "const", "let", "var"]);
const LIVE_STATE_WORDS = new Set(["loading", "saved", "failed", "copied", "sent"]);
const CONTROL_TAGS = new Set(["button", "a", "input", "select", "textarea", "summary", "Button", "IconButton"]);
const INTERACTIVE_ROLES = new Set([
  "button", "link", "checkbox", "radio", "switch", "tab", "menuitem",
  "menuitemcheckbox", "menuitemradio", "option", "slider", "spinbutton", "combobox", "textbox",
]);
const LIST_ROLES = new Set(["list", "listbox", "menu", "menubar", "radiogroup", "tablist", "tree", "grid"]);

function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") starts.push(i + 1);
  }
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

function newStats() {
  return { hadJSX: false, jsxText: false, nonEmptyString: false, templateText: false, codeToken: false };
}

function expressionHasText(stats) {
  if (stats.hadJSX) return stats.jsxText || stats.nonEmptyString || stats.templateText;
  return stats.nonEmptyString || stats.templateText || stats.codeToken;
}

function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ");
}

function normalizeExpr(raw) {
  return stripComments(raw ?? "").replace(/\s+/g, " ").trim();
}

function maskNonCode(text) {
  const out = text.split("");
  const n = text.length;
  const blank = (a, b) => {
    for (let k = a; k < b; k++) if (out[k] !== "\n") out[k] = " ";
  };
  let i = 0;
  while (i < n) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") {
      let j = text.indexOf("\n", i + 2);
      if (j === -1) j = n;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      let j = text.indexOf("*/", i + 2);
      j = j === -1 ? n : j + 2;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === "'" || c === '"') {
      const q = c;
      let j = i + 1;
      while (j < n && text[j] !== q) {
        if (text[j] === "\\") j += 2;
        else j++;
      }
      if (j < n) j++;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === "`") {
      let j = i + 1;
      while (j < n) {
        if (text[j] === "\\") j += 2;
        else if (text[j] === "`") { j++; break; }
        else j++;
      }
      blank(i, j);
      i = j;
      continue;
    }
    i++;
  }
  return out.join("");
}

function identifiersInCode(raw) {
  const ids = new Set();
  const n = raw.length;
  const skipQuoted = (i) => {
    const q = raw[i];
    let j = i + 1;
    while (j < n && raw[j] !== q) {
      if (raw[j] === "\\") j += 2;
      else j++;
    }
    return j < n ? j + 1 : j;
  };
  const matchingBrace = (start) => {
    let depth = 1;
    let j = start;
    while (j < n && depth > 0) {
      const c = raw[j];
      if (c === "'" || c === '"') { j = skipQuoted(j); continue; }
      if (c === "`") { j = skipTemplate(j); continue; }
      if (c === "{") depth++;
      else if (c === "}") depth--;
      j++;
    }
    return j;
  };
  const skipTemplate = (i) => {
    let j = i + 1;
    while (j < n) {
      if (raw[j] === "\\") { j += 2; continue; }
      if (raw[j] === "`") return j + 1;
      if (raw[j] === "$" && raw[j + 1] === "{") {
        const end = matchingBrace(j + 2);
        scan(j + 2, Math.max(j + 2, end - 1));
        j = end;
        continue;
      }
      j++;
    }
    return j;
  };
  const scan = (start, end) => {
    let i = start;
    while (i < end) {
      const c = raw[i];
      if (c === "/" && raw[i + 1] === "/") {
        const nl = raw.indexOf("\n", i + 2);
        i = nl === -1 || nl >= end ? end : nl + 1;
        continue;
      }
      if (c === "/" && raw[i + 1] === "*") {
        const close = raw.indexOf("*/", i + 2);
        i = close === -1 || close + 2 > end ? end : close + 2;
        continue;
      }
      if (c === "'" || c === '"') { i = skipQuoted(i); continue; }
      if (c === "`") { i = skipTemplate(i); continue; }
      if (/[A-Za-z_$]/.test(c)) {
        let j = i + 1;
        while (j < end && /[A-Za-z0-9_$]/.test(raw[j])) j++;
        let k = i - 1;
        while (k >= 0 && /\s/.test(raw[k])) k--;
        if (raw[k] !== ".") ids.add(raw.slice(i, j));
        i = j;
        continue;
      }
      i++;
    }
  };
  scan(0, n);
  return ids;
}

function attrNamed(element, name) {
  return element.attrs.find((attr) => attr.name === name);
}

function attrHasNonEmptyValue(attr) {
  if (!attr || attr.kind === "flag") return false;
  if (attr.kind === "string") return attr.valueText.trim() !== "";
  const raw = normalizeExpr(attr.exprRaw);
  if (!raw) return false;
  return !/^(?:""|''|``|undefined|null|false|0|void\s+0)$/.test(raw);
}

function staticAttrString(attr) {
  if (!attr || attr.kind === "flag") return null;
  if (attr.kind === "string") return attr.valueText;
  const raw = normalizeExpr(attr.exprRaw);
  let match = /^"((?:\\.|[^"\\])*)"$/.exec(raw) || /^'((?:\\.|[^'\\])*)'$/.exec(raw);
  if (match) return match[1].replace(/\\(.)/g, "$1");
  match = /^`([^`$\\]*)`$/.exec(raw);
  if (match) return match[1];
  return null;
}

function staticLiteral(raw) {
  const expr = normalizeExpr(raw ?? "");
  if (expr === "") return "";
  let match = /^"((?:\\.|[^"\\])*)"$/.exec(expr) || /^'((?:\\.|[^'\\])*)'$/.exec(expr);
  if (match) return match[1].replace(/\\(.)/g, "$1");
  match = /^`([^`$\\]*)`$/.exec(expr);
  if (match) return match[1];
  return null;
}

function staticAttrStrings(attr) {
  if (!attr || attr.kind === "flag") return [];
  if (attr.kind === "string") return [attr.valueText];
  const raw = normalizeExpr(attr.exprRaw);
  const out = [];
  const direct = staticAttrString(attr);
  if (direct !== null) return [direct];
  for (const match of raw.matchAll(/(["'])((?:\\.|(?!\1).)*)\1/g)) {
    out.push(match[2].replace(/\\(.)/g, "$1"));
  }
  return out;
}

function idKey(attr) {
  const value = staticAttrString(attr);
  if (value !== null) return `s:${value.trim()}`;
  if (attr && attr.kind === "expr") return `e:${normalizeExpr(attr.exprRaw)}`;
  return null;
}

function roleWords(element) {
  const attr = attrNamed(element, "role");
  if (!attr) return [];
  return staticAttrStrings(attr).flatMap((value) => value.trim().toLowerCase().split(/\s+/).filter(Boolean));
}

function isDescendant(element, ancestor) {
  let p = element.parent;
  while (p) {
    if (p === ancestor) return true;
    p = p.parent;
  }
  return false;
}

function hasLabelAssociation(element, labelFors) {
  if (attrHasNonEmptyValue(attrNamed(element, "aria-label"))) return true;
  if (attrHasNonEmptyValue(attrNamed(element, "aria-labelledby"))) return true;
  let parent = element.parent;
  while (parent) {
    if (parent.tagName === "label") return true;
    parent = parent.parent;
  }
  const key = idKey(attrNamed(element, "id"));
  return key !== null && labelFors.has(key);
}

function topLevelTernary(expr) {
  let depth = 0;
  let quote = null;
  let qIndex = -1;
  let ternaryDepth = 0;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") { quote = c; continue; }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (depth === 0 && c === "?" && expr[i + 1] !== ".") {
      if (qIndex === -1) qIndex = i;
      else ternaryDepth++;
    } else if (depth === 0 && c === ":" && qIndex !== -1) {
      if (ternaryDepth > 0) ternaryDepth--;
      else return [expr.slice(0, qIndex), expr.slice(qIndex + 1, i), expr.slice(i + 1)];
    }
  }
  return null;
}

function expressionNumbers(raw) {
  let expr = normalizeExpr(raw);
  while (expr.startsWith("(") && expr.endsWith(")")) {
    let depth = 0;
    let balanced = true;
    for (let i = 0; i < expr.length - 1; i++) {
      const c = expr[i];
      if (c === "(") depth++;
      else if (c === ")") {
        depth--;
        if (depth === 0) { balanced = false; break; }
      }
    }
    if (!balanced) break;
    expr = expr.slice(1, -1).trim();
  }
  if (/^[+-]?\d+$/.test(expr)) return [Number(expr)];
  if (/^["'`]\s*\d+\s*["'`]$/.test(expr)) return [Number(expr.slice(1, -1).trim())];
  const parts = topLevelTernary(expr);
  if (parts) return [...expressionNumbers(parts[1]), ...expressionNumbers(parts[2])];
  return [];
}

function hasListAncestor(element) {
  let parent = element.parent;
  while (parent) {
    if (parent.tagName === "ul" || parent.tagName === "ol" || parent.tagName === "ListGroup") return true;
    if (roleWords(parent).some((word) => LIST_ROLES.has(word))) return true;
    parent = parent.parent;
  }
  return false;
}

function isWatchedState(name) {
  const parts = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[^A-Za-z0-9]+/);
  return parts.some((part) => LIVE_STATE_WORDS.has(part.toLowerCase()));
}

function declaredStateNames(text) {
  const masked = maskNonCode(text);
  const names = [];
  for (const match of masked.matchAll(/\b(?:const|let|var)\s*\[\s*([A-Za-z_$][\w$]*)\s*,\s*[A-Za-z_$][\w$]*\s*\]\s*=\s*(?:React\.)?(?:useState|useReducer)\b/g)) {
    names.push(match[1]);
  }
  return [...new Set(names)];
}

class A11yParser {
  constructor(text) {
    this.text = text;
    this.starts = lineStarts(text);
    this.elements = [];
    this.expressions = [];
    this.findings = [];
    this.seen = new Set();
  }

  lineAt(index) {
    return lineAt(this.starts, index);
  }

  report(index, rule, message, severity = "error") {
    const line = this.lineAt(index);
    const key = `${index}:${rule}:${message}:${severity}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.findings.push({ line, index, rule, message, severity });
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

  isRegexStart(i) {
    const text = this.text;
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

  skipRegex(i) {
    const text = this.text;
    const n = text.length;
    let j = i + 1;
    let inClass = false;
    while (j < n) {
      const c = text[j];
      if (c === "\\" && j + 1 < n) { j += 2; continue; }
      if (c === "\n") return j;
      if (c === "[") inClass = true;
      else if (c === "]") inClass = false;
      else if (c === "/" && !inClass) {
        j++;
        while (j < n && /[a-z]/i.test(text[j])) j++;
        return j;
      }
      j++;
    }
    return j;
  }

  readString(i, stats) {
    const text = this.text;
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
    if (stats && value.trim() !== "") stats.nonEmptyString = true;
    return j < text.length ? j + 1 : j;
  }

  readTemplate(i, stats, parent) {
    const text = this.text;
    const n = text.length;
    let j = i + 1;
    let value = "";
    while (j < n) {
      if (text[j] === "\\" && j + 1 < n) {
        const next = text[j + 1];
        value += next === "n" ? "\n" : next === "t" ? "\t" : next;
        j += 2;
        continue;
      }
      if (text[j] === "`") {
        if (stats && value.trim() !== "") stats.nonEmptyString = true;
        return j + 1;
      }
      if (text[j] === "$" && text[j + 1] === "{") {
        if (stats && value.trim() !== "") stats.nonEmptyString = true;
        value = "";
        const sub = newStats();
        const after = this.scanCode(j + 2, "}", sub, parent);
        if (stats) {
          if (sub.hadJSX) { stats.hadJSX = true; stats.jsxText = stats.jsxText || sub.jsxText; }
          if (expressionHasText(sub)) stats.templateText = true;
        }
        j = after;
        continue;
      }
      value += text[j];
      j++;
    }
    return j;
  }

  scanCode(i, stop, stats, parent) {
    const text = this.text;
    const n = text.length;
    while (i < n) {
      const c = text[i];
      if (c === "/" && text[i + 1] === "/") {
        const end = text.indexOf("\n", i + 2);
        i = end === -1 ? n : end;
        continue;
      }
      if (c === "/" && text[i + 1] === "*") {
        const end = text.indexOf("*/", i + 2);
        i = end === -1 ? n : end + 2;
        continue;
      }
      if (c === "'" || c === '"') {
        i = this.readString(i, stats);
        continue;
      }
      if (c === "`") {
        i = this.readTemplate(i, stats, parent);
        continue;
      }
      if (c === "/" && this.isRegexStart(i)) {
        i = this.skipRegex(i);
        continue;
      }
      if (c === "{") {
        i = this.scanCode(i + 1, "}", null, parent);
        continue;
      }
      if (c === "}") {
        i++;
        if (stop === "}") return i;
        continue;
      }
      if (c === "<" && this.isJSXStart(i)) {
        const element = this.parseJSX(i, parent);
        if (stats) {
          stats.hadJSX = true;
          if (element.hasText) stats.jsxText = true;
        }
        i = element.end;
        continue;
      }
      if (/[A-Za-z0-9_$]/.test(c)) {
        let j = i + 1;
        while (j < n && /[A-Za-z0-9_$]/.test(text[j])) j++;
        if (stats) {
          const word = text.slice(i, j);
          if (!IGNORED_WORDS.has(word)) stats.codeToken = true;
        }
        i = j;
        continue;
      }
      i++;
    }
    return i;
  }

  parseJSX(i, parent) {
    const text = this.text;
    const n = text.length;
    const start = i;
    i++;
    let tagName = "";
    const attrs = [];
    const element = { start, tagName, attrs, parent, hasText: false, text: "", textStatic: true, end: start };
    let selfClosing = false;
    let open = false;
    if (text[i] === ">") {
      this.elements.push(element);
      i++;
      open = true;
    } else {
      let j = i;
      while (j < n && /[A-Za-z0-9_$.:-]/.test(text[j])) j++;
      tagName = text.slice(i, j);
      element.tagName = tagName;
      this.elements.push(element);
      i = j;
      while (i < n) {
        while (i < n && /\s/.test(text[i])) i++;
        if (text[i] === "/" && text[i + 1] === ">") {
          selfClosing = true;
          i += 2;
          open = true;
          break;
        }
        if (text[i] === ">") {
          i++;
          open = true;
          break;
        }
        if (text[i] === "{") {
          i = this.scanCode(i + 1, "}", null, element);
          continue;
        }
        const nameMatch = /^[A-Za-z_:@][\w:.-]*/.exec(text.slice(i));
        if (!nameMatch) { i++; continue; }
        const nameAt = i;
        const name = nameMatch[0];
        i += name.length;
        while (i < n && /\s/.test(text[i])) i++;
        if (text[i] === "=") {
          i++;
          while (i < n && /\s/.test(text[i])) i++;
          if (text[i] === '"' || text[i] === "'") {
            const quote = text[i];
            const valueStart = i + 1;
            let k = valueStart;
            while (k < n && text[k] !== quote) {
              if (text[k] === "\\" && k + 1 < n) k += 2;
              else k++;
            }
            const valueText = text.slice(valueStart, k);
            attrs.push({ name, nameAt, kind: "string", valueText, valueStart });
            i = k < n ? k + 1 : k;
          } else if (text[i] === "{") {
            const exprStart = i + 1;
            const after = this.scanCode(exprStart, "}", null, element);
            const exprEnd = after - 1;
            attrs.push({ name, nameAt, kind: "expr", exprRaw: text.slice(exprStart, Math.max(exprStart, exprEnd)), exprStart, valueStart: exprStart });
            i = after;
          } else {
            let k = i;
            while (k < n && !/[\s>]/.test(text[k])) k++;
            attrs.push({ name, nameAt, kind: "string", valueText: text.slice(i, k), valueStart: i });
            i = k;
          }
        } else {
          attrs.push({ name, nameAt, kind: "flag", valueText: "", valueStart: nameAt + name.length });
        }
      }
    }

    let hasText = false;
    let textContent = "";
    let textStatic = true;
    if (!selfClosing && !VOID_TAGS.has(tagName) && open) {
      const children = this.scanChildren(i, tagName, element);
      i = children.end;
      hasText = children.hasText;
      textContent = children.text;
      textStatic = children.textStatic;
    }
    element.hasText = hasText;
    element.text = textContent;
    element.textStatic = textStatic;
    element.end = i;
    return element;
  }

  scanChildren(i, tagName, parent) {
    const text = this.text;
    const n = text.length;
    let hasText = false;
    let textContent = "";
    let textStatic = true;
    while (i < n) {
      if (text[i] === "<" && text[i + 1] === "/") {
        let j = i + 2;
        while (j < n && /\s/.test(text[j])) j++;
        const nameStart = j;
        while (j < n && /[A-Za-z0-9_$.:-]/.test(text[j])) j++;
        const closeName = text.slice(nameStart, j);
        const end = text.indexOf(">", j);
        i = end === -1 ? n : end + 1;
        if (closeName === tagName) return { end: i, hasText, text: textContent, textStatic };
        continue;
      }
      if (text[i] === "{") {
        const stats = newStats();
        const exprStart = i + 1;
        const after = this.scanCode(exprStart, "}", stats, parent);
        const exprEnd = after - 1;
        const raw = text.slice(exprStart, Math.max(exprStart, exprEnd));
        this.expressions.push({
          raw,
          start: exprStart,
          parent,
        });
        if (expressionHasText(stats)) hasText = true;
        const known = staticLiteral(raw);
        if (known === null) textStatic = false;
        else textContent += known;
        i = after;
        continue;
      }
      if (text[i] === "<" && (text[i + 1] === ">" || /[A-Za-z_$]/.test(text[i + 1] ?? ""))) {
        const child = this.parseJSX(i, parent);
        if (child.hasText) hasText = true;
        textContent += child.text ?? "";
        if (child.textStatic === false) textStatic = false;
        i = child.end;
        continue;
      }
      const next = text.slice(i).search(/[<{]/);
      if (next === -1) {
        const rest = text.slice(i);
        if (/\S/.test(rest)) hasText = true;
        textContent += rest;
        return { end: n, hasText, text: textContent, textStatic };
      }
      if (next > 0) {
        const chunk = text.slice(i, i + next);
        if (/\S/.test(chunk)) hasText = true;
        textContent += chunk;
        i += next;
      } else {
        i++;
      }
    }
    return { end: i, hasText, text: textContent, textStatic };
  }

  checkRules() {
    const elements = this.elements;
    const labelFors = new Set();
    for (const element of elements) {
      if (element.tagName !== "label") continue;
      const attr = attrNamed(element, "htmlFor") ?? attrNamed(element, "for");
      if (!attr) continue;
      const key = idKey(attr);
      if (key !== null) labelFors.add(key);
    }

    for (const element of elements) {
      // Form controls need a name.
      if (element.tagName === "input" || element.tagName === "textarea" || element.tagName === "select") {
        const hidden = element.tagName === "input"
          && (staticAttrString(attrNamed(element, "type")) ?? "").toLowerCase() === "hidden";
        if (!hidden && !hasLabelAssociation(element, labelFors)) {
          this.report(element.start, "label", `<${element.tagName}> has no label`);
        }
      }

      for (const attr of element.attrs) {
        // Positive tabIndex takes a control out of normal keyboard order.
        if (attr.name.toLowerCase() === "tabindex") {
          const values = attr.kind === "string" ? [attr.valueText] : attr.kind === "expr" ? expressionNumbers(attr.exprRaw) : [];
          if (values.some((value) => Number(value) > 0)) {
            this.report(attr.nameAt, "tabindex", `positive tabIndex ${attr.kind === "string" ? attr.valueText : normalizeExpr(attr.exprRaw)}`);
          }
        }
        // autoFocus belongs only inside a sheet or dialog.
        if (attr.name.toLowerCase() === "autofocus") {
          const raw = attr.kind === "expr" ? normalizeExpr(attr.exprRaw) : "";
          if (raw === "false" || raw === "0") continue;
          let parent = element.parent;
          let inside = false;
          while (parent) {
            const name = parent.tagName.toLowerCase();
            const role = roleWords(parent);
            if (name === "sheet" || name === "dialog" || name.endsWith("sheet") || name.endsWith("dialog")
              || role.includes("dialog") || role.includes("alertdialog")) {
              inside = true;
              break;
            }
            parent = parent.parent;
          }
          if (!inside) this.report(attr.nameAt, "autofocus", "autoFocus outside a sheet or dialog");
        }
      }
    }

    // Heading levels rise by one at a time within a file.
    let previousHeading = null;
    const headings = elements
      .map((element) => {
        const match = /^h([1-6])$/.exec(element.tagName);
        return match ? { element, level: Number(match[1]) } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.element.start - b.element.start);
    for (const { element, level } of headings) {
      if (previousHeading !== null && level > previousHeading + 1) {
        this.report(element.start, "heading", `heading jumps from <h${previousHeading}> to <h${level}>`);
      }
      previousHeading = level;
    }

    // Rows mapped directly into divs need list semantics.
    const masked = maskNonCode(this.text);
    for (const match of masked.matchAll(/\.map\s*\(/g)) {
      const openIndex = match.index + match[0].length - 1;
      let depth = 0;
      let closeIndex = masked.length;
      for (let i = openIndex; i < masked.length; i++) {
        if (masked[i] === "(") depth++;
        else if (masked[i] === ")") {
          depth--;
          if (depth === 0) { closeIndex = i; break; }
        }
      }
      const rangeStart = openIndex + 1;
      const rangeEnd = closeIndex;
      const roots = elements.filter((element) => {
        if (element.start < rangeStart || element.start >= rangeEnd) return false;
        return !element.parent || element.parent.start < rangeStart || element.parent.start >= rangeEnd;
      });
      const candidates = [];
      for (const root of roots) {
        if (root.tagName === "div") candidates.push(root);
        else if (root.tagName === "") {
          for (const child of elements) {
            if (child.parent === root && child.tagName === "div") candidates.push(child);
          }
        }
      }
      for (const candidate of candidates) {
        if (hasListAncestor(candidate)) continue;
        const clickable = !!attrNamed(candidate, "onClick")
          || roleWords(candidate).includes("button")
          || elements.some((element) => isDescendant(element, candidate)
            && (element.tagName.toLowerCase() === "button" || element.tagName === "Button" || element.tagName === "IconButton"
              || roleWords(element).includes("button")));
        if (clickable) {
          this.report(candidate.start, "list", "list rows drawn with <div>s need a <ul>, <ol> or role=\"list\"");
        }
      }
    }

    // Text that changes after a network call should be announced.
    const watched = declaredStateNames(this.text).filter(isWatchedState);
    if (watched.length > 0) {
      let hasLive = false;
      for (const element of elements) {
        for (const attr of element.attrs) {
          if (attr.name === "aria-live" && attrHasNonEmptyValue(attr)) {
            const values = staticAttrStrings(attr).map((value) => value.trim().toLowerCase());
            if (values.length === 0 || values.some((value) => value !== "off")) hasLive = true;
          }
          if (attr.name === "role") {
            for (const value of staticAttrStrings(attr)) {
              const words = value.trim().toLowerCase().split(/\s+/);
              if (words.includes("status") || words.includes("alert")) hasLive = true;
            }
          }
        }
      }
      if (!hasLive) {
        for (const expression of this.expressions) {
          const ids = identifiersInCode(expression.raw);
          for (const name of watched) {
            if (ids.has(name)) {
              this.report(expression.start, "live", `state "${name}" changes after a network call but the file has no aria-live or role="status"/role="alert"`);
            }
          }
        }
      }
    }

    // A button with text must not announce a different name than the words on screen.
    for (const element of elements) {
      const isButton = element.tagName === "button" || element.tagName === "Button";
      if (!isButton) continue;
      const attr = attrNamed(element, "aria-label")
        ?? (element.tagName === "Button" ? attrNamed(element, "label") : null);
      if (!attr) continue;
      const label = staticAttrString(attr);
      if (label === null) continue;
      const cleanLabel = label.replace(/\s+/g, " ").trim();
      if (!cleanLabel) continue;
      if (!element.textStatic) continue;
      const cleanText = (element.text ?? "").replace(/\s+/g, " ").trim();
      if (!cleanText) continue;
      if (cleanLabel !== cleanText) {
        this.report(attr.nameAt, "aria-label", `<${element.tagName}> aria-label "${cleanLabel}" differs from its text "${cleanText}"`);
      }
    }

    // title must not be the only accessible name of a control.
    for (const element of elements) {
      const title = attrNamed(element, "title");
      if (!attrHasNonEmptyValue(title)) continue;
      const lower = element.tagName.toLowerCase();
      const isControl = CONTROL_TAGS.has(element.tagName)
        || /Button$/.test(element.tagName)
        || roleWords(element).some((word) => INTERACTIVE_ROLES.has(word));
      if (!isControl) continue;
      if (hasLabelAssociation(element, labelFors)) continue;
      let hasName = element.hasText;
      if (!hasName) {
        for (const other of elements) {
          if (!isDescendant(other, element)) continue;
          if (other.tagName === "img" && attrHasNonEmptyValue(attrNamed(other, "alt"))) { hasName = true; break; }
          if (attrHasNonEmptyValue(attrNamed(other, "aria-label"))) { hasName = true; break; }
        }
      }
      if (!hasName && (lower === "input" || lower === "button")) {
        const value = attrNamed(element, "value");
        if (value && attrHasNonEmptyValue(value)) hasName = true;
      }
      if (!hasName) {
        this.report(title.nameAt, "title", `title is the only accessible name on <${element.tagName}>`);
      }
    }
  }
}

/** Check one file's text. Returns findings with line, rule, message and severity. */
export function checkSource(path, text, options = {}) {
  const parser = new A11yParser(text, options);
  parser.scanCode(0, null, null, null);
  parser.checkRules();
  const findings = parser.findings.sort((a, b) => a.index - b.index || a.rule.localeCompare(b.rule));
  return findings.map((item) => ({ ...item, path }));
}

function tsxFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...tsxFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".tsx")) files.push(full);
  }
  return files;
}

/** Check every .tsx file under src. Returns { files, findings }. */
export function checkFolder(src, options = {}) {
  const root = resolve(src);
  const paths = tsxFiles(root).sort();
  const findings = [];
  for (const file of paths) {
    const path = relative(root, file).split(sep).join("/");
    findings.push(...checkSource(path, readFileSync(file, "utf8"), options));
  }
  findings.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.index - b.index || a.rule.localeCompare(b.rule));
  return { files: paths.length, findings };
}

function parseArgs(argv) {
  const args = { strict: false, src: DEFAULT_SRC };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--strict") args.strict = true;
    else if (arg === "--src") {
      const value = argv[i + 1];
      if (value === undefined) return null;
      args.src = value;
      i++;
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
    process.stderr.write("a11y-check: usage: node tools/a11y-check.mjs [--src <folder>] [--strict]\n");
    return 1;
  }
  let result;
  try {
    if (!statSync(args.src).isDirectory()) throw new Error("not a folder");
    result = checkFolder(args.src);
  } catch {
    process.stderr.write("a11y-check: the source folder could not be read\n");
    return 1;
  }
  for (const item of result.findings) {
    const suffix = item.severity === "warning" ? " (warning)" : "";
    process.stdout.write(`${item.path}:${item.line}: ${item.message}${suffix}\n`);
  }
  const total = result.findings.length;
  process.stdout.write(`${total} finding${total === 1 ? "" : "s"}\n`);
  const errors = result.findings.filter((item) => item.severity === "error").length;
  const warnings = total - errors;
  const failing = errors > 0 || (args.strict && warnings > 0);
  return failing ? 1 : 0;
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  process.exitCode = main(process.argv.slice(2));
}
