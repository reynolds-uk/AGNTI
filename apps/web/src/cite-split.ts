// L3-09: split an answer into text and the citation numbers the screen shows inline (B17).

export type Part = { text: string } | { cite: number };

export type AnswerBlock =
  | { kind: "paragraph"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "code"; text: string };

const CITATION = /^\[\s*(\d+(?:\s*,\s*\d+)*)\s*\]/;
const TRAILING_SPACE = /[ \t]+$/;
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
    glued.push({ text });
  }
  return glued;
}

export interface SplitOptions {
  /** Keep the space before a citation as written, for copying plain text. */
  keepSpaceBefore?: boolean;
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

    if (ch === "`") {
      inCode = !inCode;
      text += ch;
      i += 1;
      continue;
    }

    if (!inCode && ch === "[") {
      const match = CITATION.exec(answer.slice(i));
      if (match) {
        const cites = match[1]
          .split(",")
          .map((n) => Number(n.trim()))
          .filter((n) => n >= 1 && n <= count);

        if (cites.length > 0) {
          if (!keepSpaceBefore) text = text.replace(TRAILING_SPACE, "");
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
        text = text.replace(TRAILING_SPACE, "");
        i += match[0].length;
        continue;
      }
    }

    text += ch;
    i += 1;
  }

  flush();
  return keepSpaceBefore ? parts : keepTogether(parts);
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
