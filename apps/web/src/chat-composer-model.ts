// T66-08: whether the composer shows the kinds row: open when in use, shut when at rest.
// No React here, so the rule can be tested on its own.
import type { Kind } from "./api.ts";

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
