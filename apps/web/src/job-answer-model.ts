// A checked answer as the Record kept it: the words, then a "Sources:" list the Workshop's own software wrote.
// Each source names a note by its file name and quotes it, so a number in the answer can lead back to that note.
import type { GivenNote } from "./job-notes-model.ts";

export interface AnswerQuote {
  n: number;
  itemId: number;
  quote: string;
}

export interface JobAnswer {
  /** The answer without its sources list, or the whole text when that list could not be read. */
  text: string;
  quotes: AnswerQuote[];
}

const HEADING = "\n\nSources:\n";
const SOURCE = /(\d{1,3})\. item-([1-9]\d{0,15})\.md: "([\s\S]*?)"(?:\n(?=\d{1,3}\. item-)|$)/y;

/**
 * Reads an answer's sources list. It is taken apart only when every line of it is in the shape the
 * Workshop writes and names a note this job was given; otherwise the text is shown exactly as it came.
 */
export function readJobAnswer(value: string, given: readonly GivenNote[]): JobAnswer {
  const whole: JobAnswer = { text: value, quotes: [] };
  const at = value.lastIndexOf(HEADING);
  if (at < 1) return whole;
  const list = value.slice(at + HEADING.length).trimEnd();
  const known = new Set(given.map((note) => note.id));
  const quotes: AnswerQuote[] = [];
  SOURCE.lastIndex = 0;
  while (SOURCE.lastIndex < list.length) {
    const found = SOURCE.exec(list);
    if (found === null) return whole;
    const quote: AnswerQuote = { n: Number(found[1]), itemId: Number(found[2]), quote: found[3].trim() };
    if (!known.has(quote.itemId) || quotes.some((other) => other.n === quote.n)) return whole;
    quotes.push(quote);
  }
  return quotes.length === 0 ? whole : { text: value.slice(0, at).trimEnd(), quotes };
}
