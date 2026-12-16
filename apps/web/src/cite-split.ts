// L3-09: split an answer into text and the citation numbers the screen shows inline (B17).

export type Part = { text: string } | { cite: number };

const CITATION = /^\[\s*(\d+(?:\s*,\s*\d+)*)\s*\]/;

/**
 * "Yes [1]. And [2, 3]." -> [{text:"Yes "},{cite:1},{text:". And "},{cite:2},{cite:3},{text:"."}]
 * Numbers outside 1..count are dropped. Text inside backticks is left alone.
 */
export function splitCitations(answer: string, count: number): Part[] {
  const parts: Part[] = [];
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
          flush();
          for (const cite of cites) parts.push({ cite });
        } else if (text.endsWith(" ")) {
          // Nothing remains of the bracket, so the space before it goes too.
          text = text.slice(0, -1);
        }

        i += match[0].length;
        continue;
      }
    }

    text += ch;
    i += 1;
  }

  flush();
  return parts;
}
