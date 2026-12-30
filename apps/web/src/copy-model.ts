// T26-03: the plain text of an answer for the Copy button, and the button's words.

import { splitCitations } from "./cite-split.ts";
import type { AnswerSource } from "./answer.tsx";
import { noteWords } from "./note-words.ts";

export type CopyState = "idle" | "copied" | "failed";

/** How long the button says Copied or Couldn't copy before returning to Copy. */
export const COPY_WORDS_MS = 2000;

/** The accessible name and title of the quiet copy icon under an answer in Chat. */
export const COPY_ANSWER_LABEL = "Copy answer";

export function copyStateAfter(ok: boolean): CopyState {
  return ok ? "copied" : "failed";
}

export function copyLabel(state: CopyState): string {
  if (state === "copied") return "Copied";
  if (state === "failed") return "Couldn't copy";
  return "Copy";
}

/** What the live region says after a copy: "" at rest, "Copied." or "Couldn't copy.". */
export function copyAnnouncement(state: CopyState): string {
  if (state === "copied") return "Copied.";
  if (state === "failed") return "Couldn't copy.";
  return "";
}

export interface CopyAnswer {
  text: string;
  sources: AnswerSource[];
  used: number[];
}

/** Letters that take no room, and marks that turn the direction of writing. Words can be written in them that nobody sees. */
const UNSEEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0d\ufeff\uffa0\ufff9-\ufffb\u{e0000}-\u{e0fff}]/gu;
/** Joiners that letters and faces need: one is enough. */
const JOINERS = /([\u200c\u200d\ufe0e\ufe0f])[\u200c\u200d\ufe0e\ufe0f]+/g;
/** The title behind a link is not on the screen either. */
const LINK_TITLE = /(\]\( {0,3}<?[^\s<>]{1,2000}) {1,3}(?:"[^"\n]{0,300}"|'[^'\n]{0,300}')(?= {0,3}\))/g;
/** What is copied is what can be seen: a stranger's mail could have an AI hide the owner's notes in a draft they are about to send. */
const onlySeen = (words: string): string => words.replace(/\r\n?/g, "\n").replace(UNSEEN, "").replace(JOINERS, "$1").replace(LINK_TITLE, "$1");

const WORDS = /[\p{L}\p{N}]+/gu;
/** The first line of a block of code. Its first word is the language, which is shown over it. */
const FENCE_WORD = /^([ \t>*+-]*(?:\d{1,9}[.)] *)?(?:`{3,}|~{3,}))[ \t]*[^\s`]{0,40}/gm;
const ITEM_NUMBER = /^[ \t>]*\d{1,9}[.)](?=\s)/gm;
/** An answer with its Markdown, to be pasted elsewhere. Where that holds a word that is not on the screen, the words that are. */
function asSeen(answer: string): string {
  const text = onlySeen(answer), shown = noteWords(text, 0), words = new Set(shown.match(WORDS));
  const written = text.replace(FENCE_WORD, "$1").replace(ITEM_NUMBER, "").match(WORDS) ?? [];
  return written.every((w) => words.has(w) || (w.length > 2 && shown.includes(w))) ? text : shown;
}

/** The answer as plain text: the words as shown, each citation as [n], then the used sources by number. */
export function answerPlainText(a: CopyAnswer): string {
  if (typeof a?.text !== "string") throw new TypeError("text must be a string");
  if (!Array.isArray(a.sources)) throw new TypeError("sources must be an array");
  if (!Array.isArray(a.used)) throw new TypeError("used must be an array");
  if (!a.text.trim()) return "";
  const byNumber = new Map(a.sources.map((s) => [s.n, s]));
  const highest = a.sources.reduce((max, s) => (s.n > max ? s.n : max), 0);
  let words = "";
  for (const part of splitCitations(asSeen(a.text), highest, { keepSpaceBefore: true })) {
    if ("text" in part) {
      words += part.text;
    } else if (byNumber.has(part.cite)) {
      words += `[${part.cite}]`;
    } else if (words.endsWith(" ")) {
      words = words.slice(0, -1);
    }
  }
  if (!words) return "";
  const used = new Set(a.used);
  const lines = a.sources
    .filter((s) => used.has(s.n))
    .sort((x, y) => x.n - y.n)
    .map((s) => {
      const title = s.source.title.replace(/\s+/g, " ").trim();
      return title ? `[${s.n}] ${title}` : `[${s.n}]`;
    });
  if (lines.length === 0) return words;
  return `${words}\n\nSources:\n${lines.join("\n")}`;
}

export const COPY_DRAFT_LABEL = "Copy the draft";
/** An answer that is a draft of a mail, without what is said about it under the line, and without numbers of notes. Null when it holds none. */
export function draftIn(answer: string): string | null {
  const text = onlySeen(answer), line = /\n[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*(?:\n|$)/.exec(text);
  if (line === null) return null;
  // The words as the screen draws them, and nothing it leaves out. Any number in brackets is a note's.
  const words = noteWords(text.slice(0, line.index), 999);
  return words === "" ? null : words;
}
