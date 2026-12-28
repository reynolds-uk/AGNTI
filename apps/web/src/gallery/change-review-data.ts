// The review screen in every state, with made-up changes for a small building firm's quote app.
import type { DiffFile, DiffHunk, DiffLine, ParsedDiff, ReviewMark } from "../change-review-model.ts";

interface GalleryReply {
  status: number;
  body: unknown;
}

type Reply = GalleryReply | { fail: true } | { wait: true };

export interface GalleryState {
  surface: string;
  state: string;
  note?: string;
  lead?: boolean;
  replies: Record<string, Reply>;
  task: string;
  diff: ParsedDiff;
  mark?: ReviewMark | null;
  markNote?: string;
  saving?: boolean;
  problem?: string | null;
}

function line(
  kind: DiffLine["kind"],
  text: string,
  oldLine: number | null,
  newLine: number | null,
): DiffLine {
  return { kind, text, oldLine, newLine };
}

function hunk(header: string, lines: DiffLine[]): DiffHunk {
  return { header, lines };
}

function countLines(hunks: DiffHunk[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const entry of hunks) {
    for (const item of entry.lines) {
      if (item.kind === "added") added += 1;
      else if (item.kind === "removed") removed += 1;
    }
  }
  return { added, removed };
}

function makeFile(input: {
  path: string;
  oldPath?: string | null;
  change?: DiffFile["change"];
  binary?: boolean;
  hunks?: DiffHunk[];
  cut?: boolean;
  added?: number;
  removed?: number;
}): DiffFile {
  const hunks = input.hunks ?? [];
  const counted = countLines(hunks);
  return {
    path: input.path,
    oldPath: input.oldPath ?? null,
    change: input.change ?? "changed",
    added: input.added ?? counted.added,
    removed: input.removed ?? counted.removed,
    binary: input.binary ?? false,
    hunks,
    cut: input.cut ?? false,
  };
}

function makeDiff(files: DiffFile[], cut = false): ParsedDiff {
  return {
    files,
    added: files.reduce((total, file) => total + file.added, 0),
    removed: files.reduce((total, file) => total + file.removed, 0),
    cut,
  };
}

const SMALL_CHANGE = makeDiff([
  makeFile({
    path: "apps/web/src/quotes/total.ts",
    hunks: [
      hunk("@@ -10,7 +10,8 @@ export function quoteTotal(lines: QuoteLine[]): number {", [
        line("context", "  let total = 0;", 10, 10),
        line("context", "  for (const line of lines) {", 11, 11),
        line("removed", "    total += line.price;", 12, null),
        line("added", "    total += Math.round(line.price * line.quantity);", null, 12),
        line("added", "    if (line.delivery) total += line.delivery;", null, 13),
        line("context", "  }", 13, 14),
        line("context", "  return total;", 14, 15),
      ]),
      hunk("@@ -22,7 +24,9 @@ export function lineWords(line: QuoteLine): string {", [
        line("context", "  const unit = line.unit ?? \"item\";", 22, 24),
        line("context", "  const count = Math.max(0, line.quantity);", 23, 25),
        line("removed", "  return `${count} ${unit}`;", 24, null),
        line("added", "  const suffix = line.waste ? ` plus ${Math.round(line.waste * 100)} percent waste` : \"\";", null, 26),
        line("added", "  return `${count} ${unit}${suffix}`;", null, 27),
        line("context", "}", 25, 28),
      ]),
    ],
  }),
]);

const NEW_AND_RENAMED = makeDiff([
  makeFile({
    path: "apps/web/src/quotes/notes.ts",
    change: "new",
    hunks: [
      hunk("@@ -0,0 +1,4 @@", [
        line("added", "export interface QuoteNote {", null, 1),
        line("added", "  day: string;", null, 2),
        line("added", "  text: string;", null, 3),
        line("added", "}", null, 4),
      ]),
    ],
  }),
  makeFile({
    path: "apps/web/src/quotes/pricing/tables/price-list.ts",
    oldPath: "apps/web/src/quotes/pricing/legacy/old-price-list.ts",
    change: "renamed",
    hunks: [
      hunk("@@ -1,3 +1,3 @@", [
        line("context", "export const PRICE_LIST = {", 1, 1),
        line("removed", "  oak: 1250,", 2, null),
        line("added", "  oak: 1310,", null, 2),
        line("context", "};", 3, 3),
      ]),
    ],
  }),
]);

const DELETED = makeDiff([
  makeFile({
    path: "apps/web/src/quotes/old-rates.ts",
    change: "deleted",
    hunks: [
      hunk("@@ -1,3 +0,0 @@", [
        line("removed", "export const OLD_RATE = 15;", 1, null),
        line("removed", "export const OLD_MARKUP = 12;", 2, null),
        line("removed", "export const OLD_MINIMUM = 80;", 3, null),
      ]),
    ],
  }),
]);

const BINARY = makeDiff([
  makeFile({
    path: "apps/web/public/floor-plan.png",
    binary: true,
  }),
]);

function changedFile(path: string, at: number, before: string, after: string): DiffFile {
  return makeFile({
    path,
    hunks: [
      hunk(`@@ -${at},3 +${at},3 @@`, [
        line("context", "export function quoteLine(items: QuoteLine[]) {", at, at),
        line("removed", before, at + 1, null),
        line("added", after, null, at + 1),
        line("context", "  return total;", at + 2, at + 2),
      ]),
    ],
  });
}

const MANY_FILES = makeDiff([
  changedFile("apps/web/src/quotes/total.ts", 12, "  total += item.price;", "  total += item.price * item.quantity;"),
  changedFile("apps/web/src/quotes/lines.ts", 8, "  const count = item.quantity;", "  const count = Math.max(0, item.quantity);"),
  changedFile("apps/web/src/quotes/labels.ts", 5, "  return item.name;", "  return item.name.trim();"),
  changedFile("apps/web/src/quotes/subtotal.ts", 16, "  return rows.length;", "  return rows.reduce((sum, row) => sum + row.price, 0);"),
  changedFile("apps/web/src/quotes/tax.ts", 9, "  return total * 0.2;", "  return Math.round(total * 0.2);"),
  changedFile("apps/web/src/quotes/print.ts", 21, "  const title = quote.title;", "  const title = quote.title || \"Quote\";"),
  changedFile("apps/web/test/quote-total.test.ts", 14, "  assert.equal(total, 1200);", "  assert.equal(total, 1260);"),
  changedFile("docs/site/src/content/docs/use/quotes.md", 4, "The total rounds to the nearest pound.", "The total rounds each line to the nearest pound."),
]);

const TOO_LARGE = makeDiff([
  makeFile({
    path: "apps/web/src/quotes/import.ts",
    cut: true,
    added: 182,
    removed: 47,
    hunks: [
      hunk("@@ -1,4 +1,5 @@", [
        line("context", "export function readQuote(text: string) {", 1, 1),
        line("removed", "  return JSON.parse(text);", 2, null),
        line("added", "  const rows = text.split(\"\\n\");", null, 2),
        line("added", "  return rows.map((row) => row.trim());", null, 3),
        line("context", "}", 3, 4),
      ]),
    ],
  }),
], true);

const NOTHING = makeDiff([]);

export const states: GalleryState[] = [
  {
    surface: "Review a change",
    state: "A small change",
    lead: true,
    note: "One file and two hunks fixing how a quote line total is worked out.",
    replies: {},
    task: "quote-total",
    diff: SMALL_CHANGE,
  },
  {
    surface: "Review a change",
    state: "A new file and a rename",
    note: "A new notes file and a renamed price list, both open to show their lines.",
    replies: {},
    task: "quote-notes",
    diff: NEW_AND_RENAMED,
  },
  {
    surface: "Review a change",
    state: "A deleted file",
    note: "An old rates file that has gone, open with its removed lines.",
    replies: {},
    task: "drop-old-rates",
    diff: DELETED,
  },
  {
    surface: "Review a change",
    state: "A binary file",
    note: "A changed floor plan image with no lines to show, only its note.",
    replies: {},
    task: "add-floor-plan",
    diff: BINARY,
  },
  {
    surface: "Review a change",
    state: "Many files",
    note: "Eight changed files, all folded so only their names and counts show.",
    replies: {},
    task: "tidy-quote-screens",
    diff: MANY_FILES,
  },
  {
    surface: "Review a change",
    state: "Too large to show whole",
    note: "A change cut short, with the whole-change note and a file too long to show.",
    replies: {},
    task: "rewrite-quote-import",
    diff: TOO_LARGE,
  },
  {
    surface: "Review a change",
    state: "Nothing to show",
    note: "An empty change with no files, only the task name and summary.",
    replies: {},
    task: "no-change",
    diff: NOTHING,
  },
  {
    surface: "Review a change",
    state: "Marked looks right",
    note: "The review screen with Looks right chosen and its meaning under the marks.",
    replies: {},
    task: "quote-total",
    diff: SMALL_CHANGE,
    mark: "looks-right",
    markNote: "",
    saving: false,
    problem: null,
  },
  {
    surface: "Review a change",
    state: "Set aside, with a note",
    note: "The review screen with Set aside chosen and a short note beside it.",
    replies: {},
    task: "quote-notes",
    diff: NEW_AND_RENAMED,
    mark: "set-aside",
    markNote: "Hold this until the delivery charge is checked.",
    saving: false,
    problem: null,
  },
  {
    surface: "Review a change",
    state: "Needs a reader",
    note: "The review screen with Needs a reader chosen for a change that touches a closed place.",
    replies: {},
    task: "rewrite-quote-import",
    diff: TOO_LARGE,
    mark: "needs-a-reader",
    markNote: "",
    saving: false,
    problem: null,
  },
  {
    surface: "Review a change",
    state: "Saving a mark",
    note: "The review screen while a mark is being saved, with the marks disabled and Saving shown.",
    replies: {},
    task: "quote-total",
    diff: SMALL_CHANGE,
    mark: "looks-right",
    markNote: "The rounding matches the quote.",
    saving: true,
    problem: null,
  },
  {
    surface: "Review a change",
    state: "A mark could not be saved",
    note: "The review screen after a mark could not be saved, with its calm problem line and Try again.",
    replies: {},
    task: "quote-total",
    diff: SMALL_CHANGE,
    mark: "needs-a-reader",
    markNote: "Check the tax line before this is applied.",
    saving: false,
    problem: "The mark could not be saved.",
  },
];
