import { MARK_SOURCE, markNumbers } from "../../../../packages/shared/src/source-marks.ts";

/** A citation written as it was asked for: digits, optionally comma-separated, with flexible spacing inside. */
const CITATION_SOURCE = String.raw`\[\s*(\d+(?:\s*,\s*\d+)*)\s*\]`;

type Segment = { text: string; code: boolean };

interface BacktickRun {
  at: number;
  length: number;
}

/** Splits an answer into code spans and the plain text around them. */
function segments(answer: string): Segment[] {
  const out: Segment[] = [];
  const runs: BacktickRun[] = [];
  let i = 0;
  while (i < answer.length) {
    if (answer[i] === "`") {
      let j = i + 1;
      while (j < answer.length && answer[j] === "`") j++;
      runs.push({ at: i, length: j - i });
      i = j;
    } else {
      i++;
    }
  }
  let last = 0;
  let r = 0;
  while (r < runs.length) {
    const open = runs[r];
    if (open.at < last) {
      r++;
      continue;
    }
    let closeIndex = -1;
    for (let s = r + 1; s < runs.length; s++) {
      if (runs[s].length === open.length) {
        closeIndex = s;
        break;
      }
    }
    if (closeIndex === -1) {
      r++;
      continue;
    }
    const close = runs[closeIndex];
    const end = close.at + close.length;
    if (open.at > last) out.push({ text: answer.slice(last, open.at), code: false });
    out.push({ text: answer.slice(open.at, end), code: true });
    last = end;
    r = closeIndex + 1;
  }
  if (last < answer.length) out.push({ text: answer.slice(last), code: false });
  return out;
}

/** A citation number as written, or null when it cannot be held exactly. */
function citationNumber(piece: string): number | null {
  const n = Number(piece.trim());
  return Number.isSafeInteger(n) ? n : null;
}

/** A usable source count: a finite positive number, otherwise zero. */
function limitOf(count: unknown): number {
  return typeof count === "number" && Number.isFinite(count) && count > 0 ? count : 0;
}

/** The numbers inside every citation found in one plain-text segment, in order. */
function numbersIn(text: string): number[] {
  const re = new RegExp(CITATION_SOURCE, "g");
  const out: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    for (const piece of match[1].split(",")) {
      const n = citationNumber(piece);
      if (n !== null) out.push(n);
    }
  }
  return out;
}

/** The source numbers cited in an answer, like [2] or [1, 3] or [1][3], in first-seen order, without repeats. */
export function citedNumbers(answer: string): number[] {
  if (typeof answer !== "string") return [];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const segment of segments(answer)) {
    if (segment.code) continue;
    for (const n of numbersIn(segment.text)) {
      if (seen.has(n)) continue;
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}

/** Keeps only numbers that exist in the pack (1..count). */
export function validCitations(answer: string, count: number): number[] {
  if (typeof answer !== "string") return [];
  const limit = limitOf(count);
  if (limit === 0) return [];
  const out = new Set<number>();
  for (const segment of segments(answer)) {
    if (segment.code) continue;
    for (const [mark] of segment.text.matchAll(new RegExp(MARK_SOURCE, "g"))) for (const n of markNumbers(mark, limit) ?? []) out.add(n);
  }
  return [...out];
}

/** The answer with any citation to a number outside 1..count removed (and the space before it), so no made-up number reaches the screen. The rest are written as [1, 3]. */
export function stripInvalid(answer: string, count: number): string {
  if (typeof answer !== "string") return "";
  const limit = limitOf(count);
  return segments(answer)
    .map((segment) => {
      if (segment.code) return segment.text;
      const re = new RegExp(MARK_SOURCE, "g");
      let out = "";
      let from = 0;
      for (let match = re.exec(segment.text); match !== null; match = re.exec(segment.text)) {
        const keep = markNumbers(match[0], limit);
        if (keep === null) continue;
        // The spaces before it are counted from the bracket back: a pattern would try every run of spaces in the answer.
        let end = match.index;
        if (keep.length === 0) while (end > from && (segment.text[end - 1] === " " || segment.text[end - 1] === "\t")) end--;
        out += segment.text.slice(from, end) + (keep.length === 0 ? "" : `[${keep.join(", ")}]`);
        from = match.index + match[0].length;
      }
      return out + segment.text.slice(from);
    })
    .join("");
}
