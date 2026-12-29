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
    // A row of a table with nothing in any of its cells.
    .filter((line) => !/^[-| ]+$/.test(line) || !line.includes("|"))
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

/** The most a table's row may hold and still be read as one line. Some old pages put everything in one row. */
const MAX_ROW = 400;
/** A cell that covers several columns or rows is said again in each, when it is this short: a heading or a price. */
const MAX_SPAN_TEXT = 40;
const MAX_SPAN_COLS = 12;
const MAX_SPAN_ROWS = 50;
/** Cells past this column are not carried down: each row has to look at every one that is. */
const MAX_SPAN_COL = 60;
/** The most that saying cells again may add to one page. */
const MAX_SPAN_ADDED = 50_000;

/** How many columns or rows a cell says it covers. */
const COLSPAN = /\scolspan\s{0,5}=\s{0,5}["']?\s{0,5}(\d{1,4})/i;
const ROWSPAN = /\srowspan\s{0,5}=\s{0,5}["']?\s{0,5}(\d{1,4})/i;
function spanOf(tag: string, span: RegExp, most: number): number {
  const n = Number(span.exec(tag)?.[1] ?? 1);
  return Math.max(1, Math.min(most, n));
}

/** The words of a page a reader would see, one block to a line. A table's row is one line, so that a price stays
 * beside the thing it is the price of. */
export function pageText(html: string): string {
  let out = "";
  let at = 0;
  /** Where the row being read began, and the cell in it, or -1 outside one. */
  let row = -1;
  let cell = -1;
  let filled = false;
  // Noted as it is written: to look back at the cell each time costs the whole page each time.
  // The same for its words: they are gathered beside the page, and no more of them than a cell said again may hold.
  let words = "";
  const say = (said: string) => { out += said; filled ||= /\S/.test(said); if (words.length < 200) words += said.slice(0, 200); };
  const inRow = () => row >= 0 && out.length - row < MAX_ROW;
  // An empty cell is said to be empty: without that, the next price along would stand under the wrong heading.
  // A cell over several columns or rows is said again in each, for the same reason.
  let col = 0;
  let cols = 1;
  let rows = 1;
  let again: { text: string; times: number } | null = null;
  let added = 0;
  const below = new Map<number, { text: string; left: number }>();
  const more = (text: string) => { if (inRow() && added < MAX_SPAN_ADDED) { out += ` | ${text}`; added += text.length + 3; } };
  const endCell = () => {
    if (cell < 0) return;
    if (!filled) out += "-";
    if (cols > 1 || rows > 1) {
      const short = words.length >= 200 ? "" : words.replace(/\s+/g, " ").trim();
      const text = short === "" || short.length > MAX_SPAN_TEXT ? "-" : short;
      if (cols > 1) again = { text, times: cols - 1 };
      if (rows > 1) for (let k = 0; k < cols && col + k < MAX_SPAN_COL; k++) below.set(col + k, { text, left: rows - 1 });
    }
    col += cols;
    cell = -1;
  };
  const sayAgain = () => { for (let k = 0; again !== null && k < again.times; k++) more(again.text); again = null; };
  const fromAbove = () => {
    for (let from = below.get(col); from !== undefined && from.left > 0; from = below.get(col)) {
      if (col === 0) { if (inRow() && added < MAX_SPAN_ADDED) { out += from.text; added += from.text.length; } } else more(from.text);
      from.left--;
      col++;
    }
  };
  const endRow = () => {
    endCell();
    // One cell across the whole row is a heading: once is enough.
    if (again !== null && col === cols) again = null;
    sayAgain();
    if (row >= 0) {
      if (col > 0) fromAbove();
      // A row that stopped short of a cell above it has still used up one of that cell's rows.
      for (const [at, from] of below) if (from.left === 0 || (at >= col && --from.left === 0)) below.delete(at);
    }
    col = 0;
  };
  const lower = lowered(html);
  while (at < html.length) {
    const open = html.indexOf("<", at);
    if (open < 0) { say(html.slice(at).replace(/\n/g, " ")); break; }
    say(html.slice(at, open).replace(/\n/g, " "));
    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      if (end < 0) break;
      at = end + 3;
      continue;
    }
    const name = /^\/?([a-z][a-z0-9-]{0,30})/.exec(lower.slice(open + 1, open + 34));
    if (name === null && !/[!?]/.test(html[open + 1] ?? "")) { say("<"); at = open + 1; continue; }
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
      // A tick is often drawn: something is there, and it is not known what.
      say(!inRow() ? "\n" : tag === "svg" ? " (picture) " : " ");
      continue;
    }
    if (tag === "tr" || tag === "table") {
      endRow();
      if (tag === "table") below.clear();
      out += "\n";
      row = tag === "tr" && !closing ? out.length : -1;
      continue;
    }
    if (inRow() && (tag === "td" || tag === "th")) {
      endCell();
      if (!closing) {
        sayAgain();
        fromAbove();
        if (out.length > row) out += " | ";
        cell = out.length;
        filled = false;
        words = "";
        const attrs = html.slice(open, Math.min(close, open + 1000));
        cols = spanOf(attrs, COLSPAN, MAX_SPAN_COLS);
        rows = spanOf(attrs, ROWSPAN, MAX_SPAN_ROWS);
      }
    } else if (inRow() && tag === "img") say(` ${/\balt\s*=\s*["']([^"'<>]{1,60})["']/i.exec(html.slice(open, Math.min(close, open + 1000)))?.[1] ?? "(picture)"} `);
    else if (inRow()) { if (!IN_LINE.has(tag)) { out += " "; if (words.length < 200) words += " "; } }
    else if (!IN_LINE.has(tag)) out += "\n";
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

/** True when the question asks for amounts: a part of a page that gives some is then worth more. */
export function asksForFigures(text: string): boolean {
  return /\b(how (much|many|long|far|big|fast|often)|costs?|prices?|pric(ed|ing)|average|cheap(er|est)?|expensive|spend(ing)?|fees?|rates?|sav(e|ing|ings)|budget|pay|salar(y|ies)|per cent|percentage|number of)\b/i.test(text);
}
const AMOUNT = /[£$€]\s?\d|\d\s?(?:%|per cent\b|pence\b|pounds\b|dollars\b|euros?\b)/i;

const MAX_BLOCK = 1200;
/** A line shorter than this says little alone: a heading, a row of prices, an item of a list, a word of a menu. */
const SHORT = 40;
/** Short lines that stand together are taken together, up to about this much. */
const MAX_RUN = 500;

interface Piece { first: number; last: number; block: string; cut: boolean }

/** A page's lines as parts worth taking whole: a long line with the heading above it, or short lines that stand together. */
function piecesOf(text: string): Piece[] {
  const lines = text.split("\n").slice(0, 20_000);
  const pieces: Piece[] = [];
  let run: number[] = [];
  const flush = () => {
    let from = 0;
    let size = 0;
    for (let k = 0; k <= run.length; k++) {
      const more = k < run.length ? lines[run[k]].length + 1 : 0;
      if (k === run.length || size + more > MAX_RUN) {
        // A run too short to say anything, unless what it says is a figure.
        if (size > SHORT || (size > 8 && /\d/.test(lines[run[k - 1]]))) pieces.push({ first: run[from], last: run[k - 1], block: run.slice(from, k).map((i) => lines[i]).join("\n"), cut: false });
        from = k;
        size = 0;
      }
      size += more;
    }
    run = [];
  };
  for (let i = 0; i < lines.length && pieces.length < 5000; i++) {
    if (lines[i].length < SHORT) { run.push(i); continue; }
    const heading = run.pop();
    flush();
    const head = heading === undefined ? "" : `${lines[heading]}\n`;
    pieces.push({ first: heading ?? i, last: i, block: head + lines[i].slice(0, MAX_BLOCK), cut: lines[i].length > MAX_BLOCK });
  }
  flush();
  return pieces;
}

/** The parts of a page that say the most about the question, in the page's own order, up to `most` characters, and how
 * much they say. A word that is all over the page tells its parts apart less than one that is rare on it.
 * When no part shares a word, the page from its start. gap: a line put where something between two parts was left out,
 * so that no quote can run from one to the other as if the page had them together. figures: the question asks for amounts.
 * The score is for telling pages apart: how many of the question's words the parts hold between them, and whether an
 * amount is there when one is asked for. Not how often: a long page that says a word a hundred times says no more. */
export function bestParts(text: string, words: readonly string[], most: number, gap = "", figures = false): { text: string; score: number } {
  const between = gap === "" ? 0 : gap.length + 1;
  const stems = [...new Set(words.map((w) => (w.length > 4 && /[^s]s$/.test(w) ? w.slice(0, -1) : w)))];
  const found = piecesOf(text).map((p) => {
    const has = p.block.toLowerCase();
    return { ...p, has: stems.map((w) => has.includes(w)) };
  });
  const weight = stems.map((_, k) => Math.log(1 + found.length / (1 + found.filter((p) => p.has[k]).length)));
  const blocks = found.map((p) => ({
    ...p,
    score: p.has.reduce((n, yes, k) => n + (yes ? weight[k] : 0), 0) + (figures && AMOUNT.test(p.block) ? 1.5 : 0),
  }));
  const about = blocks.some((b) => b.score > 0) ? blocks.filter((b) => b.score > 0) : blocks;
  const chosen: typeof blocks = [];
  let room = most;
  for (const b of about.sort((x, y) => y.score - x.score || x.first - y.first)) {
    if (b.block.length + 1 + between > room) continue;
    chosen.push(b);
    room -= b.block.length + 1 + between;
    if (room < 200) break;
  }
  const all = chosen.map((b) => b.block).join("\n");
  return {
    text: chosen.sort((x, y) => x.first - y.first)
      .map((b, k, kept) => (gap !== "" && k > 0 && (kept[k - 1].cut || kept[k - 1].last !== b.first - 1) ? `${gap}\n${b.block}` : b.block)).join("\n"),
    score: stems.filter((_, k) => chosen.some((b) => b.has[k])).length + (figures && AMOUNT.test(all) ? 1.5 : 0),
  };
}

export function partsAbout(text: string, words: readonly string[], most: number, gap = "", figures = false): string {
  return bestParts(text, words, most, gap, figures).text;
}
