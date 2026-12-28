// Opening a waiting change in every state, with made-up changes for a small building firm's quote app.
import type { ReviewMark } from "../change-review-model.ts";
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
  task: string;
  choose?: ReviewMark;
  replies: Record<string, Reply>;
}

function line(
  kind: "context" | "added" | "removed",
  text: string,
  oldLine: number | null,
  newLine: number | null,
) {
  return { kind, text, oldLine, newLine };
}

function hunk(header: string, lines: ReturnType<typeof line>[]) {
  return { header, lines };
}

function makeFile(input: {
  path: string;
  oldPath?: string | null;
  change?: "changed" | "new" | "deleted" | "renamed";
  binary?: boolean;
  hunks?: ReturnType<typeof hunk>[];
  cut?: boolean;
  added?: number;
  removed?: number;
}) {
  const hunks = input.hunks ?? [];
  let added = 0;
  let removed = 0;
  for (const item of hunks) {
    for (const entry of item.lines) {
      if (entry.kind === "added") added += 1;
      else if (entry.kind === "removed") removed += 1;
    }
  }
  return {
    path: input.path,
    oldPath: input.oldPath ?? null,
    change: input.change ?? "changed",
    added: input.added ?? added,
    removed: input.removed ?? removed,
    binary: input.binary ?? false,
    hunks,
    cut: input.cut ?? false,
  };
}

function makeDiff(files: ReturnType<typeof makeFile>[], cut = false) {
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

function changedFile(path: string, at: number, before: string, after: string) {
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

function changeReply(
  task: string,
  tooLarge: boolean,
  diff: ReturnType<typeof makeDiff>,
  kept?: { mark: ReviewMark | null; note: string; markedAt: string | null },
): Reply {
  return {
    status: 200,
    body: {
      task,
      tooLarge,
      diff,
      ...(kept === undefined ? {} : { mark: kept.mark, note: kept.note, markedAt: kept.markedAt }),
    },
  };
}

const MARKED_AT = "2026-12-20T10:00:00.000Z";

function keptMarkReply(task: string, mark: ReviewMark | null, note: string): Reply {
  return {
    status: 200,
    body: { task, mark, note, markedAt: mark === null && note === "" ? null : MARKED_AT },
  };
}

function changeKey(task: string): string {
  return `GET /api/factory/changes/${task}`;
}

function markKey(task: string): string {
  return `PUT /api/factory/changes/${task}/mark`;
}

function state(input: {
  state: string;
  note: string;
  lead?: boolean;
  task: string;
  reply: Reply;
  choose?: ReviewMark;
  markReply?: Reply;
}): GalleryState {
  const replies: Record<string, Reply> = { [changeKey(input.task)]: input.reply };
  if (input.markReply !== undefined) replies[markKey(input.task)] = input.markReply;
  return {
    surface: "Opening a change",
    state: input.state,
    note: input.note,
    ...(input.lead ? { lead: true } : {}),
    ...(input.choose === undefined ? {} : { choose: input.choose }),
    task: input.task,
    replies,
  };
}

export const states: GalleryState[] = [
  state({
    state: "Loading",
    note: "The review sheet while the reply for one waiting change has not come.",
    task: "quote-total",
    reply: { wait: true },
  }),
  state({
    state: "A small change",
    lead: true,
    note: "One file and two hunks fixing how a quote line total is worked out.",
    task: "quote-total",
    reply: changeReply("quote-total", false, SMALL_CHANGE),
  }),
  state({
    state: "Many files",
    note: "Eight changed files, all folded so only their names and counts show.",
    task: "tidy-quote-screens",
    reply: changeReply("tidy-quote-screens", false, MANY_FILES),
  }),
  state({
    state: "Too large to show whole",
    note: "A change cut short, with its plain note and a file too long to show whole.",
    task: "rewrite-quote-import",
    reply: changeReply("rewrite-quote-import", true, TOO_LARGE),
  }),
  state({
    state: "No such change",
    note: "The reply says the change is no longer waiting, so the sheet says so.",
    task: "old-quote",
    reply: {
      status: 404,
      body: { error: "This change is no longer waiting." },
    },
  }),
  state({
    state: "Reviewing changes is not set up",
    note: "The reply says reviewing changes is not set up, with the setting to name.",
    task: "quote-notes",
    reply: {
      status: 409,
      body: { error: "Reviewing changes is not set up." },
    },
  }),
  state({
    state: "The server could not be reached",
    note: "The server could not be reached, with its plain reason and Try again.",
    task: "quote-total",
    reply: {
      status: 503,
      body: { error: "The server could not be reached." },
    },
  }),
  state({
    state: "Marked looks right with a note",
    note: "A change that arrives with Looks right and a short note already kept.",
    task: "quote-total",
    reply: changeReply("quote-total", false, SMALL_CHANGE, {
      mark: "looks-right",
      note: "The rounding matches the quote.",
      markedAt: MARKED_AT,
    }),
  }),
  state({
    state: "A mark being kept",
    note: "Choosing Looks right sends the mark and waits for the server to keep it.",
    task: "quote-total",
    choose: "looks-right",
    reply: changeReply("quote-total", false, SMALL_CHANGE),
    markReply: { wait: true },
  }),
  state({
    state: "A mark kept",
    note: "Choosing Looks right is answered by the server with the mark and note it kept.",
    task: "quote-total",
    choose: "looks-right",
    reply: changeReply("quote-total", false, SMALL_CHANGE, {
      mark: null,
      note: "The rounding matches the quote.",
      markedAt: null,
    }),
    markReply: keptMarkReply("quote-total", "looks-right", "The rounding matches the quote."),
  }),
  state({
    state: "A mark refused",
    note: "The server refuses the mark and the sheet shows its plain words and Try again.",
    task: "quote-total",
    choose: "looks-right",
    reply: changeReply("quote-total", false, SMALL_CHANGE),
    markReply: {
      status: 500,
      body: { error: "The mark could not be kept." },
    },
  }),
  state({
    state: "Keeping marks not set up",
    note: "The change is still read, and the sheet says marks are not kept here.",
    task: "quote-total",
    choose: "looks-right",
    reply: changeReply("quote-total", false, SMALL_CHANGE),
    markReply: {
      status: 409,
      body: { error: "Keeping marks is not set up." },
    },
  }),
];
