// A mail written as a web page, as plain words. Nothing of the page is kept: no picture, no style, no script and no address that is
// fetched. It reads the letters once from the first to the last, whatever is in them.
import { quoteIn } from "./adapters/quotes.ts";

const NAMED: Readonly<Record<string, string>> = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", copy: "\u00a9", reg: "\u00ae", trade: "\u2122", euro: "\u20ac", pound: "\u00a3", yen: "\u00a5", cent: "\u00a2", sect: "\u00a7", deg: "\u00b0",
  hellip: "\u2026", mdash: "\u2014", ndash: "\u2013", lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d", sbquo: "\u201a", bdquo: "\u201e", laquo: "\u00ab", raquo: "\u00bb", bull: "\u2022", middot: "\u00b7",
  times: "\u00d7", divide: "\u00f7", plusmn: "\u00b1", frac12: "\u00bd", frac14: "\u00bc", frac34: "\u00be", rarr: "\u2192", larr: "\u2190", check: "\u2713", ensp: " ", emsp: " ", thinsp: " ", zwnj: "", zwj: "", shy: "",
  agrave: "\u00e0", aacute: "\u00e1", acirc: "\u00e2", atilde: "\u00e3", auml: "\u00e4", aring: "\u00e5", aelig: "\u00e6", ccedil: "\u00e7", egrave: "\u00e8", eacute: "\u00e9", ecirc: "\u00ea", euml: "\u00eb", igrave: "\u00ec", iacute: "\u00ed", icirc: "\u00ee", iuml: "\u00ef", ntilde: "\u00f1",
  ograve: "\u00f2", oacute: "\u00f3", ocirc: "\u00f4", otilde: "\u00f5", ouml: "\u00f6", oslash: "\u00f8", ugrave: "\u00f9", uacute: "\u00fa", ucirc: "\u00fb", uuml: "\u00fc", yacute: "\u00fd", yuml: "\u00ff", szlig: "\u00df",
};
/** &amp; and its like, as the letters they stand for. */
export function entities(text: string): string {
  return text.replace(/&(?:#(\d{1,8})|#[xX]([0-9a-fA-F]{1,7})|([A-Za-z]{2,8}\d{0,2}));?/g, (all, ten?: string, sixteen?: string, name?: string) => {
    if (name !== undefined) {
      const small = NAMED[name] ?? NAMED[name.toLowerCase()];
      return small === undefined ? all : name[0] !== name[0]!.toLowerCase() && small.toLowerCase() !== small.toUpperCase() ? small.toUpperCase() : small;
    }
    const n = ten !== undefined ? Number(ten) : Number.parseInt(sixteen!, 16);
    return n === 0 || n > 0x10ffff || (n >= 0xd800 && n < 0xe000) ? "\ufffd" : String.fromCodePoint(n);
  });
}

/** What stands between these is for a program and not for a reader. */
const SKIPPED = new Set(["script", "style", "head", "title", "template", "noscript", "svg", "math", "object", "iframe", "textarea", "select", "xml"]);
const BLOCKS = new Set(["p", "div", "br", "tr", "table", "ul", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "hr", "section", "article", "header", "footer", "center", "dl", "dt", "dd", "address", "form"]);
const APART = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "table", "ul", "ol"]);
const EMPTY = new Set(["br", "hr", "img", "input", "meta", "link", "area", "base", "col", "embed", "source", "track", "wbr"]);
/** Only these are left out when they are hidden: the others are often never closed, and then the rest of the mail would go with them. */
const CLOSED = new Set(["div", "span", "td", "table", "font", "center"]);
const HIDDEN = /display:none|visibility:hidden|font-size:0(?:px|pt|em|%)?(?:;|$|!)|mso-hide:all/;
const small = (text: string): string => text.replace(/[A-Z]+/g, (m) => m.toLowerCase());

/** The end of a tag that begins at `at`. A `>` inside quotes does not end it. -1 when nothing does. */
function tagEnd(html: string, at: number): number {
  for (let i = at + 1; i < html.length; i++) {
    const c = html[i];
    if (c === ">") return i;
    if (c === "=") {
      let j = i + 1;
      while (html[j] === " ") j++;
      const q = html[j];
      if (q === '"' || q === "'") { const end = html.indexOf(q, j + 1); if (end === -1) return -1; i = end; } else i = j - 1;
    }
  }
  return -1;
}

/** One thing said in a tag, or "". The tag is short: it was cut before. */
function said(tag: string, name: string): string {
  if (!tag.includes("=")) return "";
  const m = new RegExp(`[\\s"'/]${name}\\s{0,5}=\\s{0,5}(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag);
  return m === null ? "" : entities(m[1] ?? m[2] ?? m[3] ?? "");
}
const MOST_TAG = 4_000;

/** The words of the page, up to `most` letters, and whether older mail stood in it and was left out. `whole` keeps that too. */
export function htmlText(html: string, most: number, whole = false): { text: string; quoted: boolean } {
  const low = small(html), out: string[] = [];
  let size = 0, gap = 2, space = false, quoted = false, link: { href: string; from: number } | null = null;
  // Inside a part that is left out: its name, and how many of that name are open in it.
  let skip: { name: string; deep: number } | null = null;
  let headless = false;
  const say = (text: string): void => { out.push(text); size += text.length; };
  const words = (raw: string): void => {
    entities(raw).split(/\s+/).forEach((w, k) => {
      if (k > 0) space = true;
      if (w === "") return;
      if (space && gap === 0) say(" ");
      say(w); gap = 0; space = false;
    });
  };
  const line = (n: number): void => { while (gap < n) { say("\n"); gap++; } space = false; };
  const endLink = (): void => {
    if (link === null) return;
    const { href, from } = link;
    link = null;
    const shown = out.slice(from).join("").trim();
    // A link always says where it goes, whatever its words say.
    if (shown !== "" && shown !== href && !/^(?:https?:\/\/)?$/.test(href)) { say(` (${href})`); gap = 0; }
  };
  for (let i = 0; i < html.length && size < most;) {
    const next = html.indexOf("<", i), stop = next === -1 ? html.length : next;
    if (stop > i && skip === null) words(html.slice(i, stop));
    if (next === -1) break;
    if (low.startsWith("<!--", next)) { const end = low.indexOf("-->", next + 4); if (end === -1) break; i = end + 3; continue; }
    const c = low.charCodeAt(next + 1);
    // A bare "<" is only a sign.
    if (c !== 33 && c !== 47 && c !== 63 && !(c >= 97 && c <= 122)) { if (skip === null) words("&lt;"); i = next + 1; continue; }
    const end = tagEnd(html, next);
    if (end === -1) break;
    i = end + 1;
    const close = c === 47;
    const name = /^[a-z][a-z0-9:]{0,20}/.exec(low.slice(next + (close ? 2 : 1), next + 24))?.[0] ?? "";
    if (name === "") continue;
    const own = low[end - 1] === "/";
    if (skip !== null) {
      if (name === skip.name) { if (close) skip.deep--; else if (!own) skip.deep++; if (skip.deep <= 0) skip = null; }
      continue;
    }
    if (close) {
      if (name === "a") endLink();
      if (BLOCKS.has(name)) line(APART.has(name) ? 2 : 1);
      continue;
    }
    if (SKIPPED.has(name)) {
      if ((own && name !== "script" && name !== "style") || (name === "head" && headless)) continue;
      // What is in these is not read as a page at all, so only their own end ends them.
      const over = low.indexOf(`</${name}`, i);
      if (over === -1) { if (name !== "head") break; headless = true; continue; }
      i = over;
      const gone = tagEnd(html, over);
      if (gone === -1) break;
      i = gone + 1;
      continue;
    }
    const tag = html.slice(next, Math.min(end, next + MOST_TAG));
    const older = whole ? null : name === "blockquote" && /^cite$/i.test(said(tag, "type")) ? "holds" : quoteIn(said(tag, "class")) ?? quoteIn(said(tag, "id"));
    if (older !== null) {
      quoted = true;
      if (older === "begins") break;
      if (!own && !EMPTY.has(name)) skip = { name, deep: 1 };
      continue;
    }
    if (!own && CLOSED.has(name) && HIDDEN.test(small(said(tag, "style")).replace(/\s+/g, ""))) { skip = { name, deep: 1 }; continue; }
    if (name === "a") { endLink(); const href = said(tag, "href").trim(); if (/^https?:\/\//i.test(href)) link = { href: href.replace(/\s+/g, ""), from: out.length }; }
    if (name === "br") { if (gap > 0) { say("\n"); gap++; } else line(1); space = false; } else if (BLOCKS.has(name)) line(APART.has(name) ? 2 : 1);
    if (name === "li") { say("- "); gap = 0; space = false; }
    if (name === "td" || name === "th") space = true;
  }
  endLink();
  return { text: out.join(""), quoted };
}
