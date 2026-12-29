// Who answers in Chat, and what it may be shown. One AI is chosen by the owner; when it cannot answer, Chat says so.
// It never turns to another AI by itself, because another AI may be a company the owner did not choose for this question.
import type { ChatMessage, ModelSettings, Picture } from "../model/client.ts";
import { ModelError, streamChat } from "../model/client.ts";
import type { ChatSettings } from "../chat/settings.ts";
import { isHere } from "./address.ts";
import { LOCAL_ID } from "./store.ts";
import type { AiStore, Keyed } from "./store.ts";
import type { DoorClient } from "./door-client.ts";
import { TOOLS } from "../../../../packages/engines/src/ai-door/tools.ts";
import { failureWords } from "./words.ts";

export const LOCAL_NAME = "Local AI";
export const TOOL_PREFIX = "tool:";
/** An outside AI writes longer answers than a small local model, and is quicker about it. */
export const OUTSIDE_MAX_TOKENS = 4_000;
export const OUTSIDE_TIMEOUT_MS = 180_000;

export interface Answerer {
  id: string;
  name: string;
  /** True when the question leaves this computer. */
  outside: boolean;
  /** Whether it may be shown the owner's notes. */
  notes: boolean;
  model: string | null;
  /** Whether it can be handed a picture. Some models still refuse one. */
  pictures: boolean;
  /** Whether it can be asked to look things up on the web as it is now. */
  web?: boolean;
  /** Null for the local AI, which keeps its own words for what went wrong. */
  words: ((e: unknown) => string) | null;
  stream: (messages: ChatMessage[], signal: AbortSignal, web?: boolean) => AsyncGenerator<string>;
}
export type Chosen = { ok: true; answerer: Answerer } | { ok: false; id: string; name: string; reason: string };

export function keyedSettings(ai: Keyed, key: string | null, model = ai.model ?? ""): ModelSettings {
  return {
    baseUrl: ai.root, root: ai.root, limitWord: ai.limitWord, model,
    timeoutMs: OUTSIDE_TIMEOUT_MS, gapMs: 90_000, maxTokens: OUTSIDE_MAX_TOKENS, ...(key === null ? {} : { apiKey: key }),
  };
}

/** The conversation as one piece of writing, for a tool that takes a single question. */
export function asOneQuestion(messages: ChatMessage[]): { system: string; prompt: string; pictures: Picture[] } {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const talk = messages.filter((m) => m.role !== "system");
  const last = talk.at(-1)?.content ?? "";
  const before = talk.slice(0, -1).map((m) => `${m.role === "user" ? "Me" : "You"}: ${m.content}`).join("\n\n");
  // In the order their names stand in the words.
  const pictures = talk.flatMap((m) => m.pictures ?? []);
  return { system, pictures, prompt: before === "" ? last : `Our conversation so far:\n\n${before}\n\nMy message now:\n\n${last}` };
}

/** Pieces from an AI that may want the answer's length said the other way; it is asked again once, and the way is kept. */
export async function* streamKeyed(ai: Keyed, key: string | null, messages: ChatMessage[], signal: AbortSignal | undefined, learnt: (w: Keyed["limitWord"]) => void): AsyncGenerator<string> {
  try {
    yield* streamChat(keyedSettings(ai, key), messages, signal);
  } catch (e) {
    const other = ai.limitWord === "max_tokens" ? "max_completion_tokens" : "max_tokens";
    if (!(e instanceof ModelError) || e.status !== 400 || !e.detail.includes(ai.limitWord)) throw e;
    yield* streamChat(keyedSettings({ ...ai, limitWord: other }, key), messages, signal);
    learnt(other);
  }
}

/** The AI chosen for Chat, or the one that is named. */
export function chooseAnswerer(store: AiStore, door: DoorClient, local: ChatSettings | null, localOff: string, named: string | null = null): Chosen {
  const ais = store.get();
  const id = named ?? ais.chat;
  if (id === LOCAL_ID) {
    if (local === null) return { ok: false, id, name: LOCAL_NAME, reason: localOff };
    return { ok: true, answerer: { id, name: LOCAL_NAME, outside: false, notes: true, model: local.model, pictures: true, words: null, stream: (m, s) => streamChat(local, m, s) } };
  }
  if (id.startsWith(TOOL_PREFIX)) {
    const tool = id.slice(TOOL_PREFIX.length);
    const choice = ais.tools[tool];
    if (choice === undefined) return { ok: false, id, name: tool, reason: "The AI chosen for Chat is no longer here. Pick another under Your AIs." };
    const name = choice.name;
    return { ok: true, answerer: {
      id, name, outside: true, notes: choice.notes, model: choice.model, pictures: (TOOLS.find((t) => t.id === tool)?.pictures ?? null) !== null, web: TOOLS.find((t) => t.id === tool)?.web === true, words: (e) => failureWords(e, name),
      stream: (m, s, web) => door.ask({ tool, model: choice.model, ...asOneQuestion(m), ...(web === true ? { web: true } : {}) }, s),
    } };
  }
  const ai = ais.keyed.find((k) => k.id === id);
  if (!ai) return { ok: false, id, name: "This AI", reason: "The AI chosen for Chat is no longer here. Pick another under Your AIs." };
  if (ai.model === null) return { ok: false, id, name: ai.name, reason: `Choose a model for ${ai.name} under Your AIs.` };
  const key = ai.hasKey ? store.readKey(ai.id) : null;
  if (ai.hasKey && key === null) return { ok: false, id, name: ai.name, reason: `The key for ${ai.name} cannot be read. Put it in again under Your AIs.` };
  return { ok: true, answerer: {
    id, name: ai.name, outside: !isHere(ai.root), notes: ai.notes, model: ai.model, pictures: true, words: (e) => failureWords(e, ai.name),
    stream: (m, s) => streamKeyed(ai, key, m, s, (w) => { store.change((x) => { const k = x.keyed.find((y) => y.id === id); if (k) k.limitWord = w; }); }),
  } };
}

/** Whether asking this AI adds to no bill: the local one, or a company's tool that is signed in to a plan and says so, or asks only the plan's own models. */
export const costsNothingMore = async (door: DoorClient, id: string): Promise<boolean> => (await howPaid(door, id)) === "nothing more";

/** What asking this AI would add to a bill, or that nobody can say just now: its program cannot be reached, or it is signed out. */
export async function howPaid(door: DoorClient, id: string): Promise<"nothing more" | "by use" | "away" | "signed out"> {
  if (id === LOCAL_ID) return "nothing more";
  if (!id.startsWith(TOOL_PREFIX)) return "by use";
  const name = id.slice(TOOL_PREFIX.length);
  const state = await door.look();
  const tool = state.state === "open" ? state.tools.find((t) => t.id === name) : undefined;
  if (tool === undefined) return "away";
  if (tool.signedIn === false) return "signed out";
  if (tool.billed === "use") return "by use";
  return tool.billed === "plan" || TOOLS.find((t) => t.id === name)?.planOnly !== undefined ? "nothing more" : "by use";
}
