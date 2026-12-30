// Which words of an answer rest on the owner's notes: the sentence a source number stands beside. No React here.
import type { Part } from "./cite-split.ts";

export type Marked = Part & { mark?: true };
const visible = (p: Part): boolean => "text" in p && p.text.trim() !== "";
/** After the stop that ends a sentence. A stop inside a number, a name's initial or "e.g." does not end one. */
const ENDS = /(?<=(?<!\b(?:[A-Z]|e\.g|i\.e|etc|approx|No|Mr|Mrs|Dr|St))[.!?]["'\u2019\u201d)\]]*)(?=\s)/u;

const CLOSING = /^[\u2060.,;:!?)\]"'\u2019\u201d]+$/u;

/** The parts of a line, cut where sentences end, with those marked that a source number belongs to. */
export function markParts(parts: readonly Part[]): Marked[] {
  const out: Marked[] = [];
  let sentence: number[] = [];
  let before: number[] = [];
  for (const part of parts) {
    if ("cite" in part) {
      // A number straight after the stop belongs to the sentence that has just ended.
      const mine = sentence.some((i) => visible(out[i]!)) ? sentence : before;
      for (const i of mine) if (visible(out[i]!)) out[i] = { ...out[i]!, mark: true };
      out.push({ ...part, mark: true });
      continue;
    }
    // Code is never cut: a stop in it ends nothing.
    const pieces = "code" in part && part.code ? [part.text] : part.text.split(ENDS);
    pieces.forEach((text, k) => {
      if (text === "") return;
      if (k > 0) { before = sentence; sentence = []; }
      // The stop that closes a marked sentence, after its number, is marked with it.
      const last = out.at(-1);
      out.push(last !== undefined && "cite" in last && CLOSING.test(text) ? { ...part, text, mark: true } : { ...part, text });
      sentence.push(out.length - 1);
    });
  }
  // The space before a marked sentence is not marked: at the end of a line it would be a sliver of yellow on its own.
  return out.flatMap((part, i) => {
    const space = part.mark && !out[i - 1]?.mark && "text" in part && !part.code ? /^\s+(?=\S)/.exec(part.text)?.[0] : undefined;
    if (space === undefined || !("text" in part)) return [part];
    const { mark, ...plain } = part;
    return [{ ...plain, text: space }, { ...plain, text: part.text.slice(space.length), mark }];
  });
}
