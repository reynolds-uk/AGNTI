// A page of a changed project, as it was and as it would be, so that the owner can look before anything goes in. Only for plain
// pages: files of HTML that need nothing built. Everything the page needs from its own project is written into it, and nothing
// else is: no script, no address outside, no frame. The app shows it in a frame that may run nothing and go nowhere.
import { posix } from "node:path";
import { packedFiles } from "./packed.ts";
import type { PackedFile } from "./packed.ts";
import type { ChangedFile } from "../../../../packages/shared/src/change-rules.ts";

export interface PageView { path: string; before: string | null; after: string | null }

const MOST_PAGES = 4;
const MOST_ASSET = 1_500_000;
const MOST_PAGE = 5_000_000;
/** Longer than any page a person writes. It is read here in plain code, and must not hold AGNTI up. */
const MOST_WORDS = 1_000_000;
const MOST_STYLES = 60;
const TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf",
};
const isPage = (p: string): boolean => /\.html?$/i.test(p) && !/(^|\/)[_.]|(^|\/)node_modules\//.test(p);
const isStyle = (p: string): boolean => /\.css$/i.test(p);

type Files = ReadonlyMap<string, Pick<PackedFile, "text" | "bytes">>;

/** The file an address in a page means, or null for one that leads outside. */
function placeOf(address: string, from: string, roots: readonly string[], files: Files): string | null {
  if (address.length > 2_000) return null;
  const plain = address.trim().split(/[?#]/, 1)[0]!;
  if (plain === "" || /^[a-z][a-z0-9+.-]*:|^\/\//i.test(plain)) return null;
  let path: string;
  try { path = decodeURIComponent(plain); } catch { return null; }
  const tries = path.startsWith("/") ? roots.map((r) => posix.join(r, path.slice(1))) : [posix.join(posix.dirname(from), path)];
  return tries.map((t) => posix.normalize(t)).find((t) => files.has(t)) ?? null;
}

/** Left out with all that stands in them. */
const GONE = new Set(["script", "iframe", "object", "applet", "frameset", "noembed", "noframes", "xmp", "plaintext", "portal", "fencedframe"]);
/** Only the tag itself is left out. */
const BARE = new Set(["base", "embed", "meta", "link", "frame", "noscript", "set", "param", "basefont", "bgsound"]);
const NOT_KEPT = /^(?:on.*|tabindex|srcset|imagesrcset|poster|autoplay|ping|action|formaction|srcdoc|background|manifest|data|codebase|classid|archive|longdesc|profile|attributionsrc|target|nonce|integrity|http-equiv)$/;
const SPACE = /\s/;
const NAMED: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" };
const plainOf = (v: string): string => v.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|quot|apos|lt|gt));?/gi, (whole, n?: string, x?: string, name?: string) => {
  if (name !== undefined) return NAMED[name.toLowerCase()]!;
  const at = n !== undefined ? Number(n) : Number.parseInt(x!, 16);
  return at > 0 && at <= 0x10ffff ? String.fromCodePoint(at) : whole;
});

interface Tag { name: string; closes: boolean; with: [string, string | null][]; end: number }

/** The tag that begins at `i`, or null when it is no tag. Every letter is read once. */
function tagAt(html: string, i: number): Tag | null {
  let at = i + 1;
  const closes = html[at] === "/";
  if (closes) at++;
  if (!/[a-z]/i.test(html[at] ?? "")) return null;
  let from = at;
  while (at < html.length && !SPACE.test(html[at]!) && html[at] !== ">" && html[at] !== "/") at++;
  const tag: Tag = { name: html.slice(from, at).toLowerCase(), closes, with: [], end: html.length };
  while (at < html.length) {
    while (at < html.length && (SPACE.test(html[at]!) || html[at] === "/")) at++;
    if (at >= html.length) return tag;
    if (html[at] === ">") { tag.end = at + 1; return tag; }
    from = at++;
    while (at < html.length && !SPACE.test(html[at]!) && !"=>/".includes(html[at]!)) at++;
    const name = html.slice(from, at).toLowerCase();
    while (at < html.length && SPACE.test(html[at]!)) at++;
    let value: string | null = null;
    if (html[at] === "=") {
      at++;
      while (at < html.length && SPACE.test(html[at]!)) at++;
      const quote = html[at] === '"' || html[at] === "'" ? html[at]! : null;
      from = quote === null ? at : ++at;
      if (quote !== null) { const to = html.indexOf(quote, at); at = to === -1 ? html.length : to; value = html.slice(from, at); at++; }
      else { while (at < html.length && !SPACE.test(html[at]!) && html[at] !== ">") at++; value = html.slice(from, at); }
    }
    if (tag.with.length < 200 && !tag.with.some(([n]) => n === name)) tag.with.push([name, value]);
  }
  return tag;
}

/** Where the text of an element such as a style ends, and where the page goes on after it. */
function restOf(html: string, name: string, i: number): { text: string; end: number } {
  const close = new RegExp(`</${name}[\\s/>]`, "gi");
  close.lastIndex = i;
  const m = close.exec(html);
  if (m === null) return { text: html.slice(i), end: html.length };
  const to = html.indexOf(">", m.index);
  return { text: html.slice(i, m.index), end: to === -1 ? html.length : to + 1 };
}

function pageOf(path: string, files: Files, roots: readonly string[]): string | null {
  const html = files.get(path)?.text;
  if (typeof html !== "string" || html.length > MOST_WORDS) return null;
  let left = MOST_PAGE, styles = 0;
  const data = (address: string, from: string): string | null => {
    if (/^data:(?:image|font)\/[a-z0-9.+-]+[;,]/i.test(address)) return address;
    const at = placeOf(address, from, roots, files), type = at === null ? undefined : TYPES[posix.extname(at).toLowerCase()];
    if (at === null || type === undefined) return null;
    const f = files.get(at)!, bytes = f.bytes ?? Buffer.from(f.text ?? "", "utf8");
    if (bytes.length > MOST_ASSET || bytes.length * 1.4 > left) return null;
    left -= Math.ceil(bytes.length * 1.4);
    return `data:${type};base64,${bytes.toString("base64")}`;
  };
  /** A style with what it calls for written into it. Read from front to back once, whatever stands in it. */
  const style = (css: string, from: string, deep = 0): string => {
    // Styles can call for each other without end.
    if (styles > MOST_STYLES || css.length > MOST_WORDS || css.length > left) return "";
    left -= css.length;
    if (deep > 0) styles++;
    const out: string[] = [];
    let kept = 0, i = 0;
    const cut = (to: number): void => { out.push(css.slice(kept, i)); kept = to; i = to; };
    /** Past the string that begins here. A line that ends ends it too. */
    const text = (at: number): number => { const q = css[at]!; let k = at + 1; while (k < css.length && css[k] !== q && css[k] !== "\n") k += css[k] === "\\" ? 2 : 1; return Math.min(css.length, k + 1); };
    while (i < css.length) {
      const c = css[i]!;
      if (c === "/" && css[i + 1] === "*") { const to = css.indexOf("*/", i + 2); cut(to === -1 ? css.length : to + 2); continue; }
      if (c === '"' || c === "'") { i = text(i); continue; }
      if ((c === "u" || c === "U") && css.slice(i, i + 4).toLowerCase() === "url(") {
        let k = i + 4;
        while (k < css.length && SPACE.test(css[k]!)) k++;
        let address: string, to: number;
        if (css[k] === '"' || css[k] === "'") { const e = text(k); address = css.slice(k + 1, Math.max(k + 1, e - 1)); to = css.indexOf(")", e); }
        else { to = css.indexOf(")", k); address = css.slice(k, to === -1 ? css.length : to).trim(); }
        cut(to === -1 ? css.length : to + 1);
        const found = address.startsWith("#") ? address : address.length > MOST_ASSET * 2 ? null : data(address, from);
        out.push(found === null ? "url(data:,)" : `url("${found.replace(/["\\\n\r]/g, "")}")`);
        continue;
      }
      if (c === "@" && css.slice(i, i + 7).toLowerCase() === "@import") {
        let k = i + 7;
        while (k < css.length && css[k] !== ";" && css[k] !== "{" && css[k] !== "}") k = css[k] === '"' || css[k] === "'" ? text(k) : k + 1;
        const said = css.slice(i + 7, Math.min(k, i + 2_007)).trim();
        cut(css[k] === ";" ? k + 1 : k);
        const m = /^(?:url\()?\s{0,9}(?:"([^"]*)"|'([^']*)'|([^\s"')]+))\s{0,9}\)?/i.exec(said);
        const at = m === null ? null : placeOf(m[1] ?? m[2] ?? m[3] ?? "", from, roots, files), words = at === null || deep > 3 ? null : files.get(at)!.text;
        const when = m === null ? "" : said.slice(m[0].length).trim();
        if (typeof words === "string") { const its = style(words, at!, deep + 1); out.push(when === "" ? its : `@media ${when} {${its}}`); }
        continue;
      }
      i++;
    }
    out.push(css.slice(kept));
    // No tag can begin in it, wherever a browser takes it to end.
    const plain = out.join("");
    // An address can be written in two more ways: as a set of pictures, and with letters spelt by their number. Neither is worth reading.
    const safe = /image-set|\\[0-9a-f]/i.test(plain) ? plain.replace(/[^{};]+/g, (part) => (/image-set\s*\(/i.test(part) || (part.includes("(") && /\\[0-9a-f]/i.test(part)) ? "" : part)) : plain;
    return safe.replace(/<(?=[a-z/!?])/gi, "\\3c ");
  };
  const out: string[] = [];
  const words = (t: string): void => { if (t !== "") out.push(t.replace(/</g, "&lt;")); };
  // The page is read tag by tag and written anew, so what the browser gets is what was looked at here.
  for (let i = 0; i < html.length;) {
    const next = html.indexOf("<", i);
    if (next === -1) { words(html.slice(i)); break; }
    words(html.slice(i, next));
    if (html.startsWith("<!--", next)) { const to = html.indexOf("-->", next + 2); i = to === -1 ? html.length : to + 3; continue; }
    if (html[next + 1] === "!" || html[next + 1] === "?") { const to = html.indexOf(">", next); if (/^<!doctype\b/i.test(html.slice(next, next + 10))) out.push("<!doctype html>"); i = to === -1 ? html.length : to + 1; continue; }
    const tag = tagAt(html, next);
    if (tag === null) { out.push("&lt;"); i = next + 1; continue; }
    i = tag.end;
    if (GONE.has(tag.name)) { if (!tag.closes) i = restOf(html, tag.name, i).end; continue; }
    const its = (name: string): string | null => { const a = tag.with.find(([n]) => n === name); return a === undefined ? null : plainOf(a[1] ?? ""); };
    const media = (its("media") ?? "").replace(/[^\w\s:(),.<>=%/-]/g, "").replace(/</g, "&lt;");
    if (tag.name === "link" && !tag.closes && /\bstylesheet\b/i.test(its("rel") ?? "")) {
      const at = placeOf(its("href") ?? "", path, roots, files), text = at === null ? null : files.get(at)!.text;
      if (typeof text === "string") out.push(`<style${media === "" ? "" : ` media="${media}"`}>${style(text, at!)}</style>`);
    }
    if (BARE.has(tag.name) || !/^[a-z][a-z0-9-]*$/.test(tag.name) || (tag.name.startsWith("animate") && /href/i.test(its("attributename") ?? ""))) continue;
    if (tag.name === "style") { if (tag.closes) continue; const r = restOf(html, "style", i); i = r.end; out.push(`<style${media === "" ? "" : ` media="${media}"`}>${style(r.text, path)}</style>`); continue; }
    if (tag.closes) { out.push(`</${tag.name}>`); continue; }
    const kept = tag.with.flatMap(([name, value]): string[] => {
      if (!/^[a-z_:][a-z0-9_:.-]*$/.test(name) || NOT_KEPT.test(name)) return [];
      if (name === "src" || name === "href" || name === "xlink:href") {
        const address = plainOf(value ?? "").trim();
        // A link would lead the frame away from the page. It stays a link to look at.
        if (tag.name === "a") return [` ${name}="#" tabindex="-1"`];
        const to = address.startsWith("#") ? address : data(address, path);
        return to === null ? [] : [` ${name}="${to.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`];
      }
      const v = name === "style" ? style(plainOf(value ?? ""), path).replace(/&/g, "&amp;") : value;
      return [v === null ? ` ${name}` : ` ${name}="${v.replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`];
    });
    out.push(`<${tag.name}${kept.join("")}>`);
    // What stands in these is text to a browser, and so it is here.
    if (tag.name === "title" || tag.name === "textarea") { const r = restOf(html, tag.name, i); i = r.end; words(r.text); out.push(`</${tag.name}>`); }
  }
  const all = out.join("");
  return all.length > MOST_PAGE * 1.5 ? null : `${all}\n<style>a,button,input,select,textarea{pointer-events:none}</style>`;
}

/** The styles that a page calls for itself. */
function stylesOf(html: string): string[] {
  const out: string[] = [];
  for (let i = html.indexOf("<"); i !== -1 && out.length < 100;) {
    if (html.slice(i, i + 5).toLowerCase() !== "<link") { i = html.indexOf("<", i + 1); continue; }
    const tag = tagAt(html, i), href = tag?.with.find(([n]) => n === "href")?.[1];
    if (typeof href === "string") out.push(plainOf(href));
    i = html.indexOf("<", Math.max(i + 1, tag?.end ?? 0));
  }
  return out;
}

/** The pages that a change touches: changed themselves, or by a style of theirs. Empty for a project that has to be built first. */
export function pagesOf(code: Buffer, changed: readonly Pick<ChangedFile, "path" | "text">[]): PageView[] {
  if (!changed.some((c) => isPage(c.path) || isStyle(c.path))) return [];
  const was = packedFiles(code, (p) => isPage(p) || isStyle(p) || TYPES[posix.extname(p).toLowerCase()] !== undefined || p === "package.json");
  // One with something to build shows other pages than its files are.
  try { if ((JSON.parse(was.get("package.json")?.text ?? "{}") as { scripts?: { build?: unknown } }).scripts?.build !== undefined) return []; } catch { return []; }
  const now = new Map<string, Pick<PackedFile, "text" | "bytes">>(was);
  for (const c of changed) if (c.text === null) now.delete(c.path); else now.set(c.path, { text: c.text, bytes: null });
  const touched = new Set(changed.map((c) => c.path));
  const all = [...new Set([...was.keys(), ...now.keys()])].filter(isPage);
  // Written for one place to stand: the folder with the first page, or the folder a site is often kept in.
  const roots = (page: string): string[] => ["", "public", "site", "docs", posix.dirname(page)].filter((r, i, a) => a.indexOf(r) === i);
  const rests = (page: string): boolean => [was, now].some((files) => stylesOf((files.get(page)?.text ?? "").slice(0, MOST_WORDS)).some((href) => { const at = placeOf(href, page, roots(page), files); return at !== null && isStyle(at) && touched.has(at); }));
  const first = (p: string): number => (touched.has(p) ? 0 : 2) + (/(^|\/)index\.html?$/i.test(p) ? 0 : 1);
  return all.filter((p) => touched.has(p) || rests(p)).sort((a, b) => first(a) - first(b) || a.split("/").length - b.split("/").length || a.localeCompare(b, "en")).slice(0, MOST_PAGES)
    .map((path) => ({ path, before: pageOf(path, was, roots(path)), after: pageOf(path, now, roots(path)) })).filter((p) => p.before !== null || p.after !== null);
}
