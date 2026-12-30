// What differs between two versions of a file, line by line, as the review screen draws it.
export interface DiffLine { kind: "context" | "added" | "removed"; text: string; oldLine: number | null; newLine: number | null }
export interface DiffHunk { header: string; lines: DiffLine[] }
export interface DiffFile { path: string; oldPath: string | null; change: "changed" | "new" | "deleted" | "renamed"; added: number; removed: number; binary: boolean; hunks: DiffHunk[]; cut: boolean }
export interface Diff { files: DiffFile[]; added: number; removed: number; cut: boolean }

const AROUND = 3;
const MAX_LINES = 1_500;
/** Pairs of lines compared: for one file, and for all of a change. */
const MAX_WORK = 2_000_000;
const MAX_ALL = 12_000_000;

const linesOf = (text: string): string[] => { const l = text.split("\n"); if (l.at(-1) === "") l.pop(); return l; };

/** The lines both have, in order, as pairs of places. Past a certain size, the whole middle is taken as changed. */
function shared(a: string[], b: string[], room: { left: number }): [number, number][] {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let end = 0;
  while (end < a.length - head && end < b.length - head && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const [n, m] = [a.length - head - end, b.length - head - end];
  const out: [number, number][] = Array.from({ length: head }, (_, i) => [i, i]);
  if (n > 0 && m > 0 && n * m <= Math.min(MAX_WORK, room.left)) {
    room.left -= n * m;
    const width = m + 1;
    const best = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i * width + j] = a[head + i] === b[head + j] ? best[(i + 1) * width + j + 1]! + 1 : Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!);
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[head + i] === b[head + j]) { out.push([head + i, head + j]); i++; j++; } else if (best[(i + 1) * width + j]! >= best[i * width + j + 1]!) i++; else j++;
    }
  }
  for (let k = end; k > 0; k--) out.push([a.length - k, b.length - k]);
  return out;
}

export function diffFile(path: string, before: string | null, after: string | null, room = { left: MAX_ALL }): DiffFile {
  const a = before === null ? [] : linesOf(before), b = after === null ? [] : linesOf(after);
  // Whether the last line ends with a new line is a difference as well, and one that nobody would see.
  if (before !== null && after !== null && a.length > 0 && b.length > 0 && before.endsWith("\n") !== after.endsWith("\n")) (before.endsWith("\n") ? b : a)[(before.endsWith("\n") ? b : a).length - 1] += "\n";
  const words = (line: string): string => (line.endsWith("\n") ? `${line.slice(0, -1)}  (no new line at the end)` : line);
  const all: DiffLine[] = [];
  let i = 0, j = 0;
  for (const [x, y] of [...shared(a, b, room), [a.length, b.length]]) {
    while (i < x!) all.push({ kind: "removed", text: words(a[i]!), oldLine: ++i, newLine: null });
    while (j < y!) all.push({ kind: "added", text: words(b[j]!), oldLine: null, newLine: ++j });
    if (x! < a.length && y! < b.length) all.push({ kind: "context", text: words(a[x!]!), oldLine: ++i, newLine: ++j });
  }
  const near = new Uint8Array(all.length);
  all.forEach((l, k) => { if (l.kind !== "context") near.fill(1, Math.max(0, k - AROUND), k + AROUND + 1); });
  const hunks: DiffHunk[] = [];
  let shown = 0, cut = false;
  for (let k = 0; k < all.length; k++) {
    if (near[k] === 0) continue;
    if (shown >= MAX_LINES) { cut = true; break; }
    if (k === 0 || near[k - 1] === 0) hunks.push({ header: "", lines: [] });
    hunks.at(-1)!.lines.push(all[k]!);
    shown++;
  }
  for (const h of hunks) {
    const olds = h.lines.filter((l) => l.oldLine !== null), news = h.lines.filter((l) => l.newLine !== null);
    h.header = `@@ -${olds[0]?.oldLine ?? 0},${olds.length} +${news[0]?.newLine ?? 0},${news.length} @@`;
  }
  return {
    path, oldPath: null, change: before === null ? "new" : after === null ? "deleted" : "changed", binary: false, hunks, cut,
    added: all.filter((l) => l.kind === "added").length, removed: all.filter((l) => l.kind === "removed").length,
  };
}

export function diffOf(files: readonly { path: string; before: string | null; after: string | null }[]): Diff {
  const room = { left: MAX_ALL };
  const out = files.map((f) => diffFile(f.path, f.before, f.after, room));
  return { files: out, added: out.reduce((n, f) => n + f.added, 0), removed: out.reduce((n, f) => n + f.removed, 0), cut: out.some((f) => f.cut) };
}
