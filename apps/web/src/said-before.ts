// What was said in Chat, for a change to build: the last answers, in pieces the owner can press into the box.
import type { SaidBefore } from "./building-model.ts";
import type { Said } from "./chat-store.ts";
import { noteParts } from "./note-words.ts";

/** Further back, an answer is about something else. */
const LAST = 3;

/**
 * Whether an answer may be offered for a builder at all. Not one that was told of a mail, an event or a file, and not one that
 * rests on a note made confidential or taken back since: such words don't go to a company by one press.
 */
export const mayBuildFrom = (s: Said): boolean => s.closed !== true && s.files === undefined && s.picked === undefined && s.answer !== undefined
  && s.answer.error === null && !s.answer.writing && (s.answer.told ?? []).length === 0 && s.answer.text.trim() !== "";

/** The last answers up to one of them, or all, the newest first. `local` is the name of the AI on this computer. */
export function saidBefore(said: readonly Said[], local: string, until?: number): SaidBefore[] {
  const at = until === undefined ? said.length : said.findIndex((s) => s.key === until) + 1;
  return said.slice(0, at).filter(mayBuildFrom).slice(-LAST).reverse().map((s) => {
    const answer = s.answer!, plain = answer.by?.notes === false;
    return {
      key: s.key, by: s.web?.name ?? s.also?.name ?? answer.by?.name ?? local,
      // An AI that may read the notes can have used one without naming it.
      notes: !plain && s.web === undefined, parts: noteParts(answer.text, plain ? 0 : answer.sources.reduce((max, x) => Math.max(max, x.n), 0)),
    };
  });
}
