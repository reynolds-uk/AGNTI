function unquote(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    i += 1;
    if (i >= text.length) {
      out += "\\";
      break;
    }
    const esc = text[i];
    switch (esc) {
      case "n":
        out += "\n";
        break;
      case "t":
        out += "\t";
        break;
      case "r":
        out += "\r";
        break;
      case "b":
        out += "\b";
        break;
      case "f":
        out += "\f";
        break;
      case "v":
        out += "\v";
        break;
      case "a":
        out += "\x07";
        break;
      case "\\":
        out += "\\";
        break;
      case '"':
        out += '"';
        break;
      default: {
        if (esc >= "0" && esc <= "7") {
          let digits = esc;
          while (digits.length < 3 && i + 1 < text.length) {
            const next = text[i + 1];
            if (next < "0" || next > "7") break;
            digits += next;
            i += 1;
          }
          out += String.fromCharCode(parseInt(digits, 8));
        } else {
          out += esc;
        }
        break;
      }
    }
  }
  return out;
}

function parseQuotedToken(line: string, start: number): { value: string; end: number } | null {
  if (line[start] !== '"') return null;
  let i = start + 1;
  let raw = "";
  while (i < line.length) {
    const ch = line[i];
    if (ch === "\\") {
      raw += ch;
      i += 1;
      if (i < line.length) {
        raw += line[i];
        i += 1;
      }
      continue;
    }
    if (ch === '"') {
      return { value: unquote(raw), end: i + 1 };
    }
    raw += ch;
    i += 1;
  }
  return null;
}

function stripPrefix(path: string, prefix: string): string {
  return path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

/** Every path named on a `diff --git a/<p> b/<q>` line, both sides, sorted, no repeats. */
export function touchedFiles(patch: string): string[] {
  const found = new Set<string>();
  for (const line of patch.split(/\r?\n/)) {
    if (!line.startsWith("diff --git ")) continue;
    const rest = line.slice("diff --git ".length);
    const first = parseQuotedToken(rest, 0);
    let left: string;
    let right: string;
    if (first) {
      left = first.value;
      const after = rest.slice(first.end).trimStart();
      const second = parseQuotedToken(after, 0);
      if (second) {
        right = second.value;
      } else {
        right = after;
      }
    } else {
      const split = rest.indexOf(" b/");
      if (split === -1) {
        const parts = rest.split(/\s+/);
        if (parts.length < 2) continue;
        left = parts[0];
        right = parts[1];
      } else {
        left = rest.slice(0, split);
        right = rest.slice(split + 1);
      }
    }
    found.add(stripPrefix(left, "a/"));
    found.add(stripPrefix(right, "b/"));
  }
  return [...found].sort();
}

/** The touched paths not in mayTouch (exact match only), sorted. */
export function outsideAllowed(touched: string[], mayTouch: string[]): string[] {
  const allowed = new Set(mayTouch);
  const outside = new Set<string>();
  for (const path of touched) {
    if (!allowed.has(path)) outside.add(path);
  }
  return [...outside].sort();
}
