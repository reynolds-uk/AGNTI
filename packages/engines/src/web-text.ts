// A web page as plain words, and the parts of it that bear on a question. Plain software, no packages.
// The page is untrusted: every step here takes time in proportion to its length, whatever it holds.

/** Elements whose whole content is left out: code, and the parts of a page that are not its text. */
const LEFT_OUT = new Set(["script", "style", "noscript", "template", "svg", "math", "iframe", "object", "nav", "header", "footer", "aside", "form", "button", "select", "textarea", "title"]);
/** Elements that sit inside a line. Any other element starts a new one. */
const IN_LINE = new Set(["a", "abbr", "b", "bdi", "cite", "code", "data", "del", "dfn", "em", "font", "i", "img", "ins", "kbd", "mark", "q", "s", "samp", "small", "span", "strong", "sub", "sup", "time", "u", "var", "wbr"]);
const NAMED: Record<string, string> = {
  shy: "",
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  hellip: "…", pound: "£", euro: "€", copy: "©", reg: "®", deg: "°", middot: "·", bull: "•", times: "×", eacute: "é", egrave: "è", uuml: "ü", ouml: "ö", auml: "ä",
};
// Control characters, and the ones that hide or turn round what follows them.
const UNSEEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u034F\u061C\u180E\uFE00-\uFE0F\u{E0080}-\u{E01EF}\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu;

function entities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]{2,8}));/g, (all, dec, hex, name) => {
    if (name !== undefined) return Object.hasOwn(NAMED, name) ? NAMED[name] : all;
    const n = dec !== undefined ? Number(dec) : parseInt(hex, 16);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : " ";
  });
}

function tidy(text: string): string {
  return entities(text).replace(UNSEEN, "").split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "")
    // The marks the prompt puts round each file: a page may not close its own.
    .map((line) => line.replace(/<{3,}|>{3,}/g, "..."))
    .join("\n");
}

/** Lower case for finding tags. Only the letters tags are made of: some others grow when lowered (a dotted capital I
 * becomes two), and every place found after one would then be the wrong place in the page itself. */
function lowered(html: string): string {
  return html.replace(/[A-Z]+/g, (s) => s.toLowerCase());
}

/** The words of a page a reader would see, one block to a line. */
export function pageText(html: string): string {
  let out = "";
  let at = 0;
  const lower = lowered(html);
  while (at < html.length) {
    const open = html.indexOf("<", at);
    if (open < 0) { out += html.slice(at).replace(/\n/g, " "); break; }
    out += html.slice(at, open).replace(/\n/g, " ");
    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      if (end < 0) break;
      at = end + 3;
      continue;
    }
    const name = /^\/?([a-z][a-z0-9-]{0,30})/.exec(lower.slice(open + 1, open + 34));
    if (name === null && !/[!?]/.test(html[open + 1] ?? "")) { out += "<"; at = open + 1; continue; }
    const close = html.indexOf(">", open + 1);
    if (close < 0) break;
    at = close + 1;
    if (name === null) continue;
    const tag = name[1];
    const closing = html[open + 1] === "/";
    if (!closing && LEFT_OUT.has(tag) && html[close - 1] !== "/") {
      const end = lower.indexOf(`</${tag}`, at);
      if (end < 0) break;
      const after = html.indexOf(">", end);
      if (after < 0) break;
      at = after + 1;
      out += "\n";
      continue;
    }
    if (!IN_LINE.has(tag)) out += "\n";
  }
  return tidy(out);
}

/** A page's own title, or null. */
export function pageTitle(html: string): string | null {
  const lower = lowered(html);
  const open = lower.indexOf("<title");
  if (open < 0) return null;
  const start = html.indexOf(">", open);
  const end = start < 0 ? -1 : lower.indexOf("</title", start);
  if (end < 0) return null;
  const title = tidy(html.slice(start + 1, Math.min(end, start + 2000)).replace(/\n/g, " ")).replace(/\n/g, " ").slice(0, 200).trim();
  return title === "" ? null : title;
}

const COMMON = new Set("about after also and any are been but can did does for from had has have her his how into its more most not now off only our out over she should some than that the their them then there these they this those was were what when where which who why will with would you your".split(" "));

/** The words of a question that say what it is about. */
export function subjectWords(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  return [...new Set(words.filter((w) => !COMMON.has(w)))].slice(0, 40);
}

const MAX_BLOCK = 1200;

/** The parts of a page that share the most words with the question, in the page's own order, up to `most` characters.
 * When no part shares a word, the page from its start. gap: a line put where something between two parts was left out,
 * so that no quote can run from one to the other as if the page had them together. */
export function partsAbout(text: string, words: readonly string[], most: number, gap = ""): string {
  const between = gap === "" ? 0 : gap.length + 1;
  const blocks = text.split("\n").map((b, i) => ({ b, i })).filter(({ b }) => b.length >= 40).slice(0, 5000)
    .map(({ b, i }) => {
      const block = b.slice(0, MAX_BLOCK);
      const has = block.toLowerCase();
      return { i, block, cut: b.length > MAX_BLOCK, score: words.reduce((n, w) => n + (has.includes(w) ? 1 : 0), 0) };
    });
  const about = blocks.some((b) => b.score > 0) ? blocks.filter((b) => b.score > 0) : blocks;
  const chosen: typeof blocks = [];
  let room = most;
  for (const b of about.sort((x, y) => y.score - x.score || x.i - y.i)) {
    if (b.block.length + 1 + between > room) continue;
    chosen.push(b);
    room -= b.block.length + 1 + between;
    if (room < 200) break;
  }
  return chosen.sort((x, y) => x.i - y.i)
    .map((b, k, all) => (gap !== "" && k > 0 && (all[k - 1].cut || all[k - 1].i !== b.i - 1) ? `${gap}\n${b.block}` : b.block)).join("\n");
}
