#!/usr/bin/env node
// Finds design-system rule breaks in the web app's .tsx files.
// Plain Node, no packages.
//
//   node tools/design-check.mjs [--src <folder>] [--strict]
//
// Reports one line per finding with its file and line, then a count.
// Errors make it exit 1; warnings make it exit 1 only with --strict.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SRC = join(HERE, "..", "apps", "web", "src");
// The design system's own components are where tokens become classes; the
// rest of the app must use them instead of repeating their raw values.
const DESIGN_SYSTEM_PATHS = new Set([
  resolve(DEFAULT_SRC, "ui.tsx"),
  resolve(DEFAULT_SRC, "overlays.tsx"),
]);

const NAMED_COLOURS = new Set((
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue " +
  "blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk " +
  "crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki " +
  "darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen " +
  "darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue " +
  "dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro " +
  "ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo " +
  "ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan " +
  "lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen " +
  "lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen " +
  "magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen " +
  "mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream " +
  "mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid " +
  "palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum " +
  "powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown " +
  "seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen " +
  "steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
).split(/\s+/));

const COLOUR_UTILITIES = /^(?:bg|text|border(?:-[xytrblse])?|ring(?:-offset)?|fill|stroke|outline|shadow|decoration|accent|caret|divide(?:-[xy])?|placeholder|from|via|to)-/;
const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const ALLOWED_ONCLICK_TAGS = new Set(["button", "a", "input"]);
const IGNORED_WORDS = new Set(["true", "false", "null", "undefined", "function", "new", "typeof", "void", "return", "const", "let", "var"]);

function exportedNames(text) {
  const names = new Set();
  for (const match of text.matchAll(/\bexport\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g)) {
    names.add(match[1]);
  }
  for (const match of text.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
    for (const part of match[1].split(",")) {
      const pieces = part.trim().split(/\s+as\s+/);
      const name = pieces[pieces.length - 1]?.trim();
      if (name) names.add(name);
    }
  }
  return names;
}

function allowedComponentNames(srcDir) {
  const names = new Set();
  for (const file of [join(DEFAULT_SRC, "ui.tsx"), join(DEFAULT_SRC, "overlays.tsx")]) {
    if (existsSync(file)) for (const name of exportedNames(readFileSync(file, "utf8"))) names.add(name);
  }
  if (srcDir && resolve(srcDir) !== resolve(DEFAULT_SRC)) {
    for (const file of [join(srcDir, "ui.tsx"), join(srcDir, "overlays.tsx")]) {
      if (existsSync(file)) for (const name of exportedNames(readFileSync(file, "utf8"))) names.add(name);
    }
  }
  return names;
}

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
  return {
    hadJSX: false,
    jsxText: false,
    nonEmptyString: false,
    templateText: false,
    codeToken: false,
  };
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

function stringSegments(text, base) {
  const out = [];
  const n = text.length;
  const skipComment = (i) => {
    if (text[i] === "/" && text[i + 1] === "/") {
      const end = text.indexOf("\n", i + 2);
      return end === -1 ? n : end;
    }
    if (text[i] === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      return end === -1 ? n : end + 2;
    }
    return i;
  };
  const walk = (start, end) => {
    let i = start;
    while (i < end) {
      const skipped = skipComment(i);
      if (skipped !== i) { i = skipped; continue; }
      const c = text[i];
      if (c === "'" || c === '"') {
        const quote = c;
        const at = i + 1;
        let value = "";
        i++;
        while (i < end && text[i] !== quote) {
          if (text[i] === "\\" && i + 1 < end) {
            const next = text[i + 1];
            value += next === "n" ? "\n" : next === "t" ? "\t" : next;
            i += 2;
          } else {
            value += text[i];
            i++;
          }
        }
        out.push({ text: value, offset: base + at });
        if (i < end) i++;
        continue;
      }
      if (c === "`") {
        i++;
        let at = i;
        let value = "";
        while (i < end) {
          if (text[i] === "\\" && i + 1 < end) {
            const next = text[i + 1];
            value += next === "n" ? "\n" : next === "t" ? "\t" : next;
            i += 2;
            continue;
          }
          if (text[i] === "`") {
            if (value !== "") out.push({ text: value, offset: base + at });
            i++;
            break;
          }
          if (text[i] === "$" && text[i + 1] === "{") {
            if (value !== "") out.push({ text: value, offset: base + at });
            value = "";
            let depth = 1;
            let j = i + 2;
            const innerStart = j;
            while (j < end && depth > 0) {
              const sub = skipComment(j);
              if (sub !== j) { j = sub; continue; }
              const ch = text[j];
              if (ch === "'" || ch === '"' || ch === "`") {
                const q = ch;
                j++;
                while (j < end && text[j] !== q) {
                  if (text[j] === "\\" && j + 1 < end) j += 2;
                  else if (q === "`" && text[j] === "$" && text[j + 1] === "{") {
                    let inner = 1;
                    j += 2;
                    while (j < end && inner > 0) {
                      if (text[j] === "{") inner++;
                      else if (text[j] === "}") inner--;
                      j++;
                    }
                  } else j++;
                }
                if (j < end) j++;
                continue;
              }
              if (ch === "{") depth++;
              else if (ch === "}") depth--;
              j++;
            }
            const innerEnd = depth === 0 ? j - 1 : j;
            if (innerEnd > innerStart) walk(innerStart, innerEnd);
            i = j;
            at = i;
            continue;
          }
          value += text[i];
          i++;
        }
        continue;
      }
      i++;
    }
  };
  walk(0, n);
  return out;
}

function lastVariant(token) {
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    const c = token[i];
    if (c === "[") depth++;
    else if (c === "]") depth = Math.max(0, depth - 1);
    else if (c === ":" && depth === 0) start = i + 1;
  }
  return token.slice(start);
}

function checkClassSegment(text, base, report) {
  for (const match of text.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
    report(base + match.index, "colour", `raw colour ${match[0]} in a class`);
  }
  for (const match of text.matchAll(/\[([^\]\n]*)\]/g)) {
    const inner = match[1];
    if (/(?:\d|\.\d)(?:px|rem|em)(?![a-z])|%/i.test(inner)) {
      report(base + match.index, "arbitrary", `arbitrary value ${match[0]} with px, rem, em or %`);
    }
    const innerName = inner.trim().toLowerCase().replace(/^#.*$/, "");
    const namedPart = innerName.includes(":") ? innerName.slice(innerName.lastIndexOf(":") + 1) : innerName;
    if (namedPart && NAMED_COLOURS.has(namedPart)) {
      report(base + match.index, "colour", `named colour ${namedPart} in a class`);
    }
  }
  const tokenPattern = /\S+/g;
  for (const match of text.matchAll(tokenPattern)) {
    const token = match[0];
    const at = base + match.index;
    const baseToken = lastVariant(token).replace(/^\*:/, "").replace(/^!/, "").replace(/!$/, "");
    if (!baseToken) continue;
    const withoutOpacity = baseToken.split("/")[0];
    const utility = COLOUR_UTILITIES.exec(withoutOpacity);
    if (utility) {
      const rest = withoutOpacity.slice(utility[0].length);
      const colour = rest.replace(/-\d{2,3}$/, "").toLowerCase();
      if (NAMED_COLOURS.has(colour)) {
        report(at, "colour", `named colour ${colour} in a class`);
      }
    } else if (NAMED_COLOURS.has(withoutOpacity.toLowerCase())) {
      report(at, "colour", `named colour ${withoutOpacity.toLowerCase()} in a class`);
    }
  }
}

function checkStyleSegment(text, base, report) {
  for (const match of text.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
    report(base + match.index, "colour", `raw colour ${match[0]} in a style`);
  }
  for (const match of text.matchAll(/\[([^\]\n]*)\]/g)) {
    const inner = match[1];
    if (/(?:\d|\.\d)(?:px|rem|em)(?![a-z])|%/i.test(inner)) {
      report(base + match.index, "arbitrary", `arbitrary value ${match[0]} with px, rem, em or %`);
    }
  }
  for (const match of text.matchAll(/(?<![A-Za-z0-9_-])([A-Za-z]+)(?![A-Za-z0-9_-])/g)) {
    const word = match[1].toLowerCase();
    if (NAMED_COLOURS.has(word)) {
      report(base + match.index, "colour", `named colour ${word} in a style`);
    }
  }
}

class DesignParser {
  constructor(text, options = {}) {
    this.text = text;
    this.starts = lineStarts(text);
    this.allowed = options.allowed ?? new Set();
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

  readTemplate(i, stats) {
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
        const after = this.scanCode(j + 2, "}", sub);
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

  scanCode(i, stop, stats) {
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
        i = this.readTemplate(i, stats);
        continue;
      }
      if (c === "/" && this.isRegexStart(i)) {
        i = this.skipRegex(i);
        continue;
      }
      if (c === "{") {
        i = this.scanCode(i + 1, "}", null);
        continue;
      }
      if (c === "}") {
        i++;
        if (stop === "}") return i;
        continue;
      }
      if (c === "<" && this.isJSXStart(i)) {
        const element = this.parseJSX(i);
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
          if (!IGNORED_WORDS.has(word) && !/^\d+$/.test(word)) stats.codeToken = true;
          else if (/^\d+$/.test(word)) stats.codeToken = true;
        }
        i = j;
        continue;
      }
      i++;
    }
    return i;
  }

  parseJSX(i) {
    const text = this.text;
    const n = text.length;
    const start = i;
    i++;
    let tagName = "";
    const attrs = [];
    let selfClosing = false;
    let open = false;
    if (text[i] === ">") {
      i++;
      open = true;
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
          open = true;
          break;
        }
        if (text[i] === ">") {
          i++;
          open = true;
          break;
        }
        if (text[i] === "{") {
          i = this.scanCode(i + 1, "}", null);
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
            let j = valueStart;
            while (j < n && text[j] !== quote) {
              if (text[j] === "\\" && j + 1 < n) j += 2;
              else j++;
            }
            const valueText = text.slice(valueStart, j);
            attrs.push({ name, nameAt, kind: "string", valueText, valueStart });
            i = j < n ? j + 1 : j;
          } else if (text[i] === "{") {
            const exprStart = i + 1;
            const after = this.scanCode(exprStart, "}", null);
            const exprEnd = after - 1;
            attrs.push({ name, nameAt, kind: "expr", exprRaw: text.slice(exprStart, exprEnd), exprStart });
            i = after;
          } else {
            let j = i;
            while (j < n && !/[\s>]/.test(text[j])) j++;
            attrs.push({ name, nameAt, kind: "string", valueText: text.slice(i, j), valueStart: i });
            i = j;
          }
        } else {
          attrs.push({ name, nameAt, kind: "flag", valueText: "", valueStart: nameAt + name.length });
        }
      }
    }

    let hasText = false;
    if (!selfClosing && !VOID_TAGS.has(tagName) && open) {
      const children = this.scanChildren(i, tagName);
      i = children.end;
      hasText = children.hasText;
    }
    this.checkTag({ start, tagName, attrs, hasText });
    return { end: i, hasText };
  }

  scanChildren(i, tagName) {
    const text = this.text;
    const n = text.length;
    let hasText = false;
    while (i < n) {
      if (text[i] === "<" && text[i + 1] === "/") {
        let j = i + 2;
        while (j < n && /\s/.test(text[j])) j++;
        const nameStart = j;
        while (j < n && /[A-Za-z0-9_$.:-]/.test(text[j])) j++;
        const closeName = text.slice(nameStart, j);
        const end = text.indexOf(">", j);
        i = end === -1 ? n : end + 1;
        if (closeName === tagName) return { end: i, hasText };
        continue;
      }
      if (text[i] === "{") {
        const stats = newStats();
        const after = this.scanCode(i + 1, "}", stats);
        if (expressionHasText(stats)) hasText = true;
        i = after;
        continue;
      }
      if (text[i] === "<" && (text[i + 1] === ">" || (text[i + 1] && /[A-Za-z_$]/.test(text[i + 1])))) {
        const element = this.parseJSX(i);
        if (element.hasText) hasText = true;
        i = element.end;
        continue;
      }
      const next = text.slice(i).search(/[<{]/);
      if (next === -1) {
        if (/\S/.test(text.slice(i))) hasText = true;
        return { end: n, hasText };
      }
      if (next > 0) {
        if (/\S/.test(text.slice(i, i + next))) hasText = true;
        i += next;
      } else {
        i++;
      }
    }
    return { end: i, hasText };
  }

  segmentsFor(attr) {
    if (attr.kind === "string") return [{ text: attr.valueText, offset: attr.valueStart }];
    if (attr.kind === "expr") return stringSegments(attr.exprRaw, attr.exprStart);
    return [];
  }

  attrHasNonEmptyValue(attr) {
    if (attr.kind === "flag") return false;
    if (attr.kind === "string") return attr.valueText.trim() !== "";
    const raw = stripComments(attr.exprRaw).trim();
    if (!raw) return false;
    if (/^(?:""|''|``)$/.test(raw)) return false;
    return true;
  }

  checkTag({ start, tagName, attrs, hasText }) {
    let hasAlt = false;
    let hasAriaLabel = false;
    for (const attr of attrs) {
      if (attr.name === "alt") hasAlt = true;
      if (attr.name === "aria-label" && this.attrHasNonEmptyValue(attr)) hasAriaLabel = true;
      if (attr.name === "onClick") {
        const allowed = ALLOWED_ONCLICK_TAGS.has(tagName) || this.allowed.has(tagName);
        if (!allowed) {
          this.report(attr.nameAt, "onClick", `onClick on <${tagName || "fragment"}> is not a real control or design-system component`);
        }
      }
      if (attr.name === "style") {
        const emptyStyle = attr.kind === "expr" && /^\s*(?:undefined|null|false)\s*$/.test(attr.exprRaw);
        if (emptyStyle) continue;
        const doubleBrace = attr.kind === "expr" && /^\s*\{/.test(attr.exprRaw);
        if (doubleBrace) {
          this.report(attr.nameAt, "inline-style", "inline style={{ on an element");
        } else {
          this.report(attr.nameAt, "inline-style", "inline style not using a literal style object", "warning");
        }
        for (const segment of this.segmentsFor(attr)) {
          checkStyleSegment(segment.text, segment.offset, (at, rule, message) => this.report(at, rule, message));
        }
      }
      if (attr.name === "className" || attr.name === "class") {
        for (const segment of this.segmentsFor(attr)) {
          checkClassSegment(segment.text, segment.offset, (at, rule, message) => this.report(at, rule, message));
        }
      }
    }
    if (tagName === "img" && !hasAlt) {
      this.report(start, "img-alt", "<img> has no alt");
    }
    if (tagName === "button" && !hasAriaLabel && !hasText) {
      this.report(start, "button-label", "<button> has neither text nor aria-label");
    }
  }
}

/** Check one file's text. Returns findings with line, rule, message and severity. */
export function checkSource(path, text, options = {}) {
  const parser = new DesignParser(text, options);
  parser.scanCode(0, null, null);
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
  const allowed = allowedComponentNames(root);
  if (options.allowed) for (const name of options.allowed) allowed.add(name);
  const exempt = options.exempt ?? DESIGN_SYSTEM_PATHS;
  const paths = tsxFiles(root).sort();
  const findings = [];
  for (const file of paths) {
    if (exempt && exempt.has(resolve(file))) continue;
    const path = relative(root, file).split(sep).join("/");
    findings.push(...checkSource(path, readFileSync(file, "utf8"), { allowed }));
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
    process.stderr.write("design-check: usage: node tools/design-check.mjs [--src <folder>] [--strict]\n");
    return 1;
  }
  let result;
  try {
    if (!statSync(args.src).isDirectory()) throw new Error("not a folder");
    result = checkFolder(args.src);
  } catch {
    process.stderr.write("design-check: the source folder could not be read\n");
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
