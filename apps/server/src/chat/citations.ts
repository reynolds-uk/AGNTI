/** A bracketed citation: digits, optionally comma-separated, with flexible spacing inside. */
const CITATION_SOURCE = String.raw`\[\s*(\d+(?:\s*,\s*\d+)*)\s*\]`;
/** A Markdown code span, with matching runs of backticks. */
const CODE_SPAN_SOURCE = "(`+)[\\s\\S]*?\\1";

type Segment = { text: string; code: boolean };

/** Splits an answer into code spans and the plain text around them. */
function segments(answer: string): Segment[] {
  const out: Segment[] = [];
  const re = new RegExp(CODE_SPAN_SOURCE, "g");
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(answer)) !== null) {
    if (match.index > last) out.push({ text: answer.slice(last, match.index), code: false });
    out.push({ text: match[0], code: true });
    last = match.index + match[0].length;
  }
  if (last < answer.length) out.push({ text: answer.slice(last), code: false });
  return out;
}

/** The numbers inside every citation found in one plain-text segment, in order. */
function numbersIn(text: string): number[] {
  const re = new RegExp(CITATION_SOURCE, "g");
  const out: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    for (const piece of match[1].split(",")) out.push(Number(piece.trim()));
  }
  return out;
}

/** The source numbers cited in an answer, like [2] or [1, 3] or [1][3], in first-seen order, without repeats. */
export function citedNumbers(answer: string): number[] {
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
  return citedNumbers(answer).filter((n) => n >= 1 && n <= count);
}

/** The answer with any citation to a number outside 1..count removed (and the space before it), so no made-up number reaches the screen. */
export function stripInvalid(answer: string, count: number): string {
  const re = new RegExp(String.raw`([ \t]*)` + CITATION_SOURCE, "g");
  return segments(answer)
    .map((segment) => {
      if (segment.code) return segment.text;
      return segment.text.replace(re, (_match: string, space: string, list: string) => {
        const keep = list
          .split(",")
          .map((piece) => Number(piece.trim()))
          .filter((n) => n >= 1 && n <= count);
        if (keep.length === 0) return "";
        return `${space}[${keep.join(", ")}]`;
      });
    })
    .join("");
}
