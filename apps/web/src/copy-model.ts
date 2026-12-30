// T26-03: the plain text of an answer for the Copy button, and the button's words.

import { splitCitations } from "./cite-split.ts";
import type { AnswerSource } from "./answer.tsx";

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

/** The answer as plain text: the words as shown, each citation as [n], then the used sources by number. */
export function answerPlainText(a: CopyAnswer): string {
  if (typeof a?.text !== "string") throw new TypeError("text must be a string");
  if (!Array.isArray(a.sources)) throw new TypeError("sources must be an array");
  if (!Array.isArray(a.used)) throw new TypeError("used must be an array");
  if (!a.text.trim()) return "";
  const byNumber = new Map(a.sources.map((s) => [s.n, s]));
  const highest = a.sources.reduce((max, s) => (s.n > max ? s.n : max), 0);
  let words = "";
  for (const part of splitCitations(a.text, highest, { keepSpaceBefore: true })) {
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
export function draftIn(text: string): string | null {
  const line = /\n[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*(?:\n|$)/.exec(text);
  if (line === null) return null;
  const words = text.slice(0, line.index).split("\n").map((l) => l.replace(/^ {0,3}> ?/, "")).join("\n").replace(/ ?\[\d{1,3}\]/g, "").trim();
  return words === "" ? null : words;
}
