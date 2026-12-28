// T66-08: whether the composer shows the kinds row: open when in use, shut when at rest.
// No React here, so the rule can be tested on its own.
import type { Kind } from "./api.ts";

/** The one-line hint in the empty composer: short enough to fit a 320 px phone. */
export const CHAT_COMPOSER_HINT = "Ask, or keep a note";

export interface ComposerOpenInput {
  focused: boolean;
  text: string;
  kind: Kind | null;
}

/** True while the composer is in use: its field has focus, it holds words, or a kind is chosen. */
export function composerOpen({ focused, text, kind }: ComposerOpenInput): boolean {
  if (focused === true) return true;
  if (kind !== null && kind !== undefined) return true;
  return typeof text === "string" && text.trim() !== "";
}

/** The quiet line above the composer while a question is asked inside one project. */
export function chatProjectLine(name: string): string {
  const clean = typeof name === "string" ? name.trim() : "";
  return `Asking in ${clean === "" ? "this project" : clean}`;
}

/** The clear control beside the project line. */
export const CHAT_WHOLE_RECORD_LABEL = "Ask the whole record";

/** The server's words when the chosen project no longer exists. */
export const CHAT_NO_SUCH_PROJECT = "no such project";

/** True when a chat refusal is the server saying the project is gone. */
export function isNoSuchProject(kind: string, message: string): boolean {
  return kind === "refused"
    && typeof message === "string"
    && message.trim().toLowerCase() === CHAT_NO_SUCH_PROJECT;
}
