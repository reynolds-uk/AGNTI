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
