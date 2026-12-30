// An answer as the words of a note: plain, without source numbers or Markdown, with the address beside each link.
import { answerShape, lineRuns } from "./answer-shape.ts";
import type { Block } from "./answer-shape.ts";
import { splitCitations } from "./cite-split.ts";
import { addressShown } from "./link-words.ts";

function line(text: string): string {
  return lineRuns(text, false).map((run) => (run.href === undefined ? run.text : `${run.text}${addressShown(run.text, run.href) === "" ? "" : ` (${run.href})`}`)).join("");
}

function wordsOf(block: Block): string {
  switch (block.kind) {
    case "paragraph": case "heading": return line(block.text);
    case "list": return block.items.map((item, i) => `${block.start === null ? "-" : `${block.start + i}.`} ${item.map(wordsOf).join("\n").replace(/\n/g, "\n   ")}`).join("\n");
    case "quote": return block.blocks.map(wordsOf).join("\n\n");
    case "table": return block.rows.map((row) => row.map((cell, i) => (i === 0 || (block.head[i] ?? "") === "" ? line(cell) : `${line(block.head[i]!)}: ${line(cell)}`)).filter((c) => c !== "").join(", ")).join("\n");
    case "code": return block.text;
    case "rule": return "";
  }
}

/** `highest` is the highest number of a source it was given: a number above it, or any when it was given none, is the AI's own. */
export function noteWords(answer: string, highest: number): string {
  const plain = highest === 0 ? answer : splitCitations(answer, highest).map((part) => ("text" in part ? part.text : "")).join("").replace(/\u2060/g, "");
  return answerShape(plain).map(wordsOf).filter((w) => w.trim() !== "").join("\n\n").trim();
}
