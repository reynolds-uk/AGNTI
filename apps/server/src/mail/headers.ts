// The head of a mail: its lines unfolded, words written in other alphabets, and the people in it.
import { letters, oneLine } from "./words.ts";

export interface Person { name: string; address: string }
const MOST_LINES = 2_000;
const MOST_VALUE = 32 * 1024;

/** The lines of a head by their names, in small letters. A name that comes twice keeps both. */
export function headersOf(head: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let name = "", parts: string[] = [];
  const keep = (): void => { if (name !== "") { const was = out.get(name); const value = parts.join(" ").slice(0, MOST_VALUE); if (was === undefined) out.set(name, [value]); else was.push(value); } name = ""; parts = []; };
  for (const line of head.split(/\r?\n/, MOST_LINES)) {
    if (line.startsWith(" ") || line.startsWith("\t")) { if (name !== "") parts.push(line.trim()); continue; }
    keep();
    const colon = line.indexOf(":");
    if (colon < 1 || colon > 80) continue;
    name = line.slice(0, colon).trim().toLowerCase();
    parts = [line.slice(colon + 1).trim()];
  }
  keep();
  return out;
}
export const headerOf = (h: ReadonlyMap<string, string[]>, name: string): string => h.get(name)?.[0] ?? "";

const raw = (text: string): Buffer => Buffer.from(text, "latin1");
/** Q writing: an equals sign and two digits stand for a byte. */
export function unquote(text: string, underscore: boolean): Buffer {
  const from = raw(text), out = Buffer.allocUnsafe(from.length);
  const hex = (c: number | undefined): number => (c === undefined ? -1 : c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1);
  let n = 0;
  for (let i = 0; i < from.length; i++) {
    const c = from[i]!;
    if (c === 61) {
      const [a, b] = [hex(from[i + 1]), hex(from[i + 2])];
      if (a !== -1 && b !== -1) { out[n++] = a * 16 + b; i += 2; continue; }
      if (!underscore) {
        // At the end of a line it says that the line goes on. Spaces may have been put after it on the way.
        let j = i + 1;
        while (j < from.length && j < i + 80 && (from[j] === 32 || from[j] === 9 || from[j] === 13)) j++;
        if (from[j] === 10 || j === from.length) { i = j; continue; }
      }
    }
    out[n++] = underscore && c === 95 ? 32 : c;
  }
  return out.subarray(0, n);
}

const WORD = /=\?([^?\s]{1,60})\?([bq])\?([^?\s]*)\?=/gi;
/** Text of a head as letters: =?utf-8?B?…?= and its like, and bytes written straight in. */
export function headerText(value: string): string {
  const out: string[] = [];
  let at = 0, run: { charset: string; bytes: Buffer[] } | null = null;
  const end = (): void => { if (run !== null) { out.push(letters(Buffer.concat(run.bytes), run.charset)); run = null; } };
  for (const m of value.matchAll(WORD)) {
    const between = value.slice(at, m.index);
    if (run === null || between.trim() !== "") { end(); out.push(letters(raw(between), null)); }
    const charset = m[1]!.split("*")[0]!.toLowerCase(), bytes = m[2]!.toLowerCase() === "b" ? Buffer.from(m[3]!, "base64") : unquote(m[3]!, true);
    // One letter can be cut in two by the end of a word, so words that follow each other are put together before they are read.
    if (run !== null && (run as { charset: string }).charset !== charset) end();
    if (run === null) run = { charset, bytes: [bytes] }; else (run as { bytes: Buffer[] }).bytes.push(bytes);
    at = m.index + m[0].length;
  }
  end();
  out.push(letters(raw(value.slice(at)), null));
  return out.join("");
}

const MOST_NAME = 100;
/** An address that can be compared and shown: small letters, and nothing in it that could end a string or a line. */
export function plainAddress(text: string): string | null {
  const a = text.trim().toLowerCase();
  return a.length <= 254 && /^[^\s@<>"(),:;\\[\]\p{Cc}\p{Cf}]+@[^\s@<>"(),:;\\[\]\p{Cc}\p{Cf}]+$/u.test(a) ? a : null;
}

/** The people in a From, a To or a Cc. A comma inside a name in quotes or in brackets parts nobody. */
export function peopleIn(value: string, most: number): Person[] {
  const out: Person[] = [];
  let name: string[] = [], address: string | null = null;
  const end = (): void => {
    const words = name.join("");
    const found = plainAddress(letters(raw(address ?? words), null));
    if (found !== null) out.push({ name: address === null ? "" : oneLine(headerText(words), MOST_NAME), address: found });
    name = []; address = null;
  };
  for (let i = 0; i < value.length && out.length < most; i++) {
    const c = value[i]!;
    if (c === '"') {
      let j = i + 1;
      for (; j < value.length && value[j] !== '"'; j++) { if (value[j] === "\\") j++; name.push(value[j] ?? ""); }
      i = j;
    } else if (c === "(") {
      // A remark. Old programs put the name in one.
      let deep = 1, j = i + 1;
      for (; j < value.length && deep > 0; j++) { if (value[j] === "\\") j++; else if (value[j] === "(") deep++; else if (value[j] === ")") deep--; }
      i = j - 1;
    } else if (c === "<") {
      const close = value.indexOf(">", i);
      address = value.slice(i + 1, close === -1 ? value.length : close);
      i = close === -1 ? value.length : close;
    } else if (c === "," || c === ";") end();
    // "Friends: a@b, c@d;" is a group. Its name is nobody.
    else if (c === ":") name = [];
    else name.push(c);
  }
  if (out.length < most) end();
  return out;
}

/** The names a mail goes by in the lines that tie an answer to what it answers. */
export function idsIn(value: string, most: number): string[] {
  const out: string[] = [];
  for (let i = value.indexOf("<"); i !== -1 && out.length < most; ) {
    const end = value.indexOf(">", i);
    if (end === -1) break;
    const id = value.slice(value.lastIndexOf("<", end) + 1, end).trim();
    if (id !== "" && id.length <= 1_000) out.push(id);
    i = value.indexOf("<", end);
  }
  return out;
}

/** `text/plain; charset="utf-8"` as what it is and what is said beside it. */
export function typeOf(value: string): { type: string; more: Map<string, string> } {
  const more = new Map<string, string>(), pieces: string[] = [];
  let from = 0, inside = false;
  for (let i = 0; i <= value.length && pieces.length < 60; i++) {
    const c = value[i];
    if (c === "\\" && inside) i++;
    else if (c === '"') inside = !inside;
    else if (c === undefined || (c === ";" && !inside)) { pieces.push(value.slice(from, i)); from = i + 1; }
  }
  for (const piece of pieces.slice(1)) {
    const equals = piece.indexOf("=");
    if (equals === -1) continue;
    // A long one can be cut in parts: name*0, name*1.
    const key = piece.slice(0, equals).trim().toLowerCase().replace(/\*\d{0,2}\*?$/, "");
    const text = piece.slice(equals + 1).trim(), plain = text.startsWith('"') ? text.slice(1, text.length > 1 && text.endsWith('"') ? -1 : undefined).replace(/\\(.)/g, "$1") : text;
    more.set(key, ((more.get(key) ?? "") + plain).slice(0, 1_000));
  }
  return { type: (pieces[0] ?? "").trim().toLowerCase(), more };
}
