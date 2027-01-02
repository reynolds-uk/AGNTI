// T66-08: whether the composer shows the kinds row: open when in use, shut when at rest.
// No React here, so the rule can be tested on its own.
import type { Kind } from "./api.ts";

/** The one-line hint in the empty composer: short enough to fit a 320 px phone. */
export const CHAT_COMPOSER_HINT = "Ask anything";

/** What is typed is asked, unless the owner says here that it is to be kept. */
export const KEEP_INSTEAD_LABEL = "Keep it instead";
/** What each kind is for, beside its name. */
export const KEEP_AS: Record<Kind, { label: string; line: string }> = {
  note: { label: "Keep as a note", line: "Something worth remembering" },
  decision: { label: "Keep as a decision", line: "Something you settled" },
  fact: { label: "Keep as a fact", line: "Something that is so" },
  commitment: { label: "Keep as a promise", line: "Something you will do, with its day" },
};
/** Said in the box once a kind is chosen. */
export const keepingWords = (kind: Kind): string => `${KEEP_AS[kind].label.replace("Keep", "This is kept")}. No AI is asked.`;
export const ASK_INSTEAD_LABEL = "Ask it instead";

export interface ComposerOpenInput {
  focused: boolean;
  text: string;
  kind: Kind | null;
  /** How many files are in the box. */
  files?: number;
}

/** True while the composer is in use: its field has focus, it holds words or files, or a kind is chosen. */
export function composerOpen({ focused, text, kind, files = 0 }: ComposerOpenInput): boolean {
  if (focused === true || files > 0) return true;
  if (kind !== null && kind !== undefined) return true;
  return typeof text === "string" && text.trim() !== "";
}

/** The line that confirms a kept item: names the project when kept in one. */
export function chatKeptLine(kindLabel: string, projectName?: string | null): string {
  const clean = typeof projectName === "string" ? projectName.trim() : "";
  return clean === "" ? `Kept as a ${kindLabel.toLowerCase()}` : `Kept in ${clean}`;
}

export interface WholeRecordOfferInput {
  askedInProject?: boolean;
  answer?: {
    text: string;
    sources: readonly { n: number }[];
    used: readonly number[];
    writing: boolean;
    error: string | null;
  } | null;
}

/** True when a finished answer given inside a project used no sources. */
export function chatWholeRecordOfferShown(input: WholeRecordOfferInput): boolean {
  const answer = input.answer;
  if (input.askedInProject !== true || !answer) return false;
  if (answer.writing || answer.error !== null || answer.text.trim() === "") return false;
  const wanted = new Set(answer.used);
  const seen = new Set<number>();
  for (const source of answer.sources) {
    if (wanted.has(source.n)) seen.add(source.n);
  }
  return seen.size === 0;
}

/** The quiet line above the composer while a question is asked inside one project. */
export function chatProjectLine(name: string): string {
  const clean = typeof name === "string" ? name.trim() : "";
  return `Asking in ${clean === "" ? "this project" : clean}`;
}

/** The clear control beside the project line. */
export const CHAT_WHOLE_RECORD_LABEL = "Ask about all your notes";

/** The server's words when the chosen project no longer exists. */
export const CHAT_NO_SUCH_PROJECT = "no such project";

/** True when a chat refusal is the server saying the project is gone. */
export function isNoSuchProject(kind: string, message: string): boolean {
  return kind === "refused"
    && typeof message === "string"
    && message.trim().toLowerCase() === CHAT_NO_SUCH_PROJECT;
}
