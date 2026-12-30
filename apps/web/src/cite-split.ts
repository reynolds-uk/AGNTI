// L3-09: split an answer into text and the citation numbers the screen shows inline (B17).

import type { Run } from "./answer-shape.ts";
import { MARK_SOURCE, markNumbers } from "../../../packages/shared/src/source-marks.ts";

export type Part = Run | { cite: number };

export type AnswerBlock =
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "code"; text: string };

const CITATION = new RegExp(`^${MARK_SOURCE}`);
/** Without the spaces at the end. Counted from the end: a pattern would try every run of spaces in a long answer. */
export function withoutTrailingSpace(text: string): string {
  let end = text.length;
  while (end > 0 && (text[end - 1] === " " || text[end - 1] === "\t")) end--;
  return text.slice(0, end);
}
const PUNCTUATION = new Set([".", ",", ";", ":", "!", "?", ")"]);
const CODE_FENCE = /^\s*```/;
const BULLET = /^\s*[-*]\s+/;
const NUMBERED = /^\s*\d+[.)]\s+/;
// T66-18: no line break between a word, its source mark and the punctuation after it.
const WORD_JOINER = "\u2060";

function keepTogether(parts: Part[]): Part[] {
  const glued: Part[] = [];
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index]!;
    if ("cite" in part) {
      const previous = glued[glued.length - 1];
      if (previous && "cite" in previous) glued.push({ text: WORD_JOINER });
      glued.push(part);
      continue;
    }
    let text = part.text;
    const next = parts[index + 1];
    const previous = parts[index - 1];
    if (next && "cite" in next && text !== "" && !/\s$/.test(text)) {
      text += WORD_JOINER;
    }
    if (previous && "cite" in previous && text !== "" && !/^[\r\n]/.test(text)) {
      text = WORD_JOINER + text;
    }
    glued.push({ ...part, text });
  }
  return glued;
}

export interface SplitOptions {
  /** Keep the space before a citation as written, for copying plain text. */
  keepSpaceBefore?: boolean;
  /** The words are one piece of a line that is already taken apart, so backticks in them mean nothing. */
  piece?: boolean;
}

/**
 * "Yes [1]. And [2, 3]." -> [{text:"Yes"},{cite:1},{text:". And"},{cite:2},{cite:3},{text:"."}]
 * Numbers outside 1..count are dropped. Text inside backticks is left alone.
 * A citation sits against the word before it, with no space before following punctuation.
 */
export function splitCitations(answer: string, count: number, options: SplitOptions = {}): Part[] {
  const parts: Part[] = [];
  const keepSpaceBefore = options.keepSpaceBefore === true;
  let text = "";
  let inCode = false;

  const flush = () => {
    if (text !== "") {
      parts.push({ text });
      text = "";
    }
  };

  let i = 0;
  while (i < answer.length) {
    const ch = answer[i];

    if (ch === "`" && options.piece !== true) {
      inCode = !inCode;
      text += ch;
      i += 1;
      continue;
    }

    if (!inCode && (ch === "[" || ch === "【")) {
      const match = CITATION.exec(answer.slice(i));
      const cites = match === null ? null : markNumbers(match[0], count);
      if (match && cites !== null) {

        if (cites.length > 0) {
          if (!keepSpaceBefore) text = withoutTrailingSpace(text);
          flush();
          for (const cite of cites) parts.push({ cite });
          i += match[0].length;
          if (!keepSpaceBefore) {
            let j = i;
            while (answer[j] === " " || answer[j] === "\t") j += 1;
            if (j > i && PUNCTUATION.has(answer[j])) i = j;
          }
          continue;
        }

        // Nothing remains of the bracket, so the space before it goes too.
        text = withoutTrailingSpace(text);
        i += match[0].length;
        continue;
      }
    }

    text += ch;
    i += 1;
  }

  flush();
  return keepSpaceBefore || options.piece === true ? parts : keepTogether(parts);
}

/** The same for a line whose bold words, code and links are already told apart. Code and links hold no source numbers. */
export function citeRuns(runs: Run[], count: number): Part[] {
  const parts: Part[] = [];
  for (const run of runs) {
    if (run.code || run.href !== undefined) { parts.push(run); continue; }
    const { text, ...look } = run;
    for (const part of splitCitations(text, count, { piece: true })) parts.push("cite" in part ? part : { ...look, ...part });
  }
  return keepTogether(parts);
}

/** A run of parts drawn as one group, or a single part drawn on its own. */
export type PartRun = Part | Part[];

const MAX_GROUP_WORD = 24;
const LAST_SPACE = /[ \t\r\n]/;

function splitLastWord(text: string): { prefix: string; word: string } {
  let cut = text.length;
  while (cut > 0 && !LAST_SPACE.test(text[cut - 1]!)) cut -= 1;
  return { prefix: text.slice(0, cut), word: text.slice(cut) };
}

function takePunctuation(text: string): { taken: string; rest: string } {
  let at = 0;
  while (at < text.length && text[at] === WORD_JOINER) at += 1;
  let end = at;
  while (end < text.length && PUNCTUATION.has(text[end]!)) end += 1;
  if (end === at) return { taken: "", rest: text };
  return { taken: text.slice(0, end), rest: text.slice(end) };
}

/**
 * T66-43: group each run of source marks with the last word before it and the
 * punctuation straight after it. A group is drawn with no line break inside;
 * the parts outside every group stay on their own and wrap as before.
 */
export function groupParts(parts: Part[]): PartRun[] {
  if (!Array.isArray(parts)) return [];
  const list = [...parts];
  const out: PartRun[] = [];
  let group: Part[] | null = null;
  let i = 0;

  while (i < list.length) {
    const part = list[i]!;
    if ("cite" in part) {
      if (!group) group = [];
      group.push(part);
      i += 1;
      continue;
    }

    if (group) {
      const next = list[i + 1];
      if (next && "cite" in next && part.text.replaceAll(WORD_JOINER, "") === "") {
        group.push(part);
        i += 1;
        continue;
      }
      const { taken, rest } = takePunctuation(part.text);
      if (taken !== "") {
        group.push({ ...part, text: taken });
        out.push(group);
        group = null;
        if (rest === "") i += 1;
        else list[i] = { ...part, text: rest };
        continue;
      }
      out.push(group);
      group = null;
      continue;
    }

    const next = list[i + 1];
    if (next && "cite" in next) {
      const { prefix, word } = splitLastWord(part.text);
      const visible = word.replaceAll(WORD_JOINER, "");
      if (visible !== "" && visible.length <= MAX_GROUP_WORD) {
        if (prefix !== "") out.push({ ...part, text: prefix });
        group = [{ ...part, text: word }];
        i += 1;
        continue;
      }
    }

    out.push(part);
    i += 1;
  }

  if (group) out.push(group);
  return out;
}

/** Break an answer into readable paragraphs, list items and fenced code blocks. */
export function answerBlocks(answer: string): AnswerBlock[] {
  if (typeof answer !== "string") return [];
  const blocks: AnswerBlock[] = [];
  const lines = answer.replace(/\r\n?/g, "\n").split("\n");
  let paragraph: string[] = [];
  let list: string[] | null = null;
  let code: string[] | null = null;

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    const text = paragraph.join("\n");
    paragraph = [];
    if (text.trim() !== "") blocks.push({ kind: "paragraph", text });
  };
  const flushList = () => {
    if (list && list.length > 0) blocks.push({ kind: "list", items: list });
    list = null;
  };
  const flushCode = () => {
    if (code !== null) blocks.push({ kind: "code", text: code.join("\n") });
    code = null;
  };

  for (const line of lines) {
    if (code !== null) {
      if (CODE_FENCE.test(line)) flushCode();
      else code.push(line);
      continue;
    }
    if (CODE_FENCE.test(line)) {
      flushParagraph();
      flushList();
      code = [];
      continue;
    }
    if (BULLET.test(line) || NUMBERED.test(line)) {
      flushParagraph();
      if (!list) list = [];
      list.push(line.replace(BULLET, "").replace(NUMBERED, ""));
      continue;
    }
    if (line.trim() === "") {
      flushParagraph();
      flushList();
      continue;
    }
    flushList();
    paragraph.push(line);
  }

  flushParagraph();
  flushList();
  flushCode();
  return blocks;
}
