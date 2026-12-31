// What Routes calls the programs and plans that the AIs here stand for, and those whose programs say how much is left.
import { TOOL_PREFIX } from "../answerer.ts";

export const STANDS: Record<string, [program: string, plan: string]> = {
  [`${TOOL_PREFIX}chatgpt`]: ["codex", "openai-chatgpt"], [`${TOOL_PREFIX}claude`]: ["claude-code", "anthropic-claude"], [`${TOOL_PREFIX}opencode`]: ["opencode", "opencode-go"],
};
export const TELLS: readonly string[] = ["ChatGPT", "Claude"];
/** The same two, as they are called here. With one of them connected, Routes has something to say. */
export const TELL_IDS: readonly string[] = [`${TOOL_PREFIX}chatgpt`, `${TOOL_PREFIX}claude`];
