// Who answers in Chat, and what it may be shown. One AI is chosen by the owner; when it cannot answer, Chat says so.
// It turns to another AI by itself only at a limit, and only where the owner allowed that: another AI may be a company the owner did
// not choose for this question.
import type { ChatMessage, ModelSettings, Picture, Used } from "../model/client.ts";
import { ModelError, streamChat } from "../model/client.ts";
import type { ChatSettings } from "../chat/settings.ts";
import { companyOf, onPlan } from "./adapters/companies.ts";
import { isHere } from "./address.ts";
import { PASSED_ON, passedOn } from "../model/passed-on.ts";
import { LOCAL_ID } from "./store.ts";
import type { Ais, AiStore, Keyed } from "./store.ts";
import { DoorError } from "./door-client.ts";
import type { DoorClient } from "./door-client.ts";
import { OverLimit } from "./meter.ts";
import type { Meter } from "./meter.ts";
import { TOOLS, isLoose } from "../../../../packages/engines/src/ai-door/tools.ts";
import { failureWords } from "./words.ts";
import type { Took } from "../../../../packages/shared/src/ai-use.ts";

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
  /** Whether it can be asked about a project's code. Whether its wall holds is found out by the part that runs it. */
  code?: true;
  /** Its program could use tools of its own, so it is not told of mail. */
  loose?: true;
  /** Null for the local AI, which keeps its own words for what went wrong. */
  words: ((e: unknown) => string) | null;
  /** `web` has it look things up on the web as it is now. Without it, nothing is looked up. `took` is told what it took, where that is known. `code`, packed, is what it may look around in. */
  stream: (messages: ChatMessage[], signal: AbortSignal, web?: boolean, took?: (t: Took) => void, code?: Buffer) => AsyncGenerator<string>;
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

export type Learnt = Partial<Pick<Keyed, "limitWord" | "saysUsed">>;

/** Pieces from an AI that may want something said another way: how long an answer may be, or that it is not asked how much it used. It is asked again, and the way is kept. */
export async function* streamKeyed(ai: Keyed, key: string | null, messages: ChatMessage[], signal: AbortSignal | undefined, learnt: (w: Learnt) => void, used?: (u: Used) => void): AsyncGenerator<string> {
  let now = ai;
  for (let tries = 0; ; tries++) {
    try {
      yield* streamChat({ ...keyedSettings(now, key), askUsed: now.saysUsed, used }, messages, signal);
      if (now !== ai) learnt({ limitWord: now.limitWord, saysUsed: now.saysUsed });
      return;
    } catch (e) {
      if (!(e instanceof ModelError) || e.status === null || e.status < 400 || e.status >= 500 || tries >= 2) throw e;
      if (now.saysUsed && /stream_options|include_usage/.test(e.detail)) now = { ...now, saysUsed: false };
      else if (now.limitWord === ai.limitWord && e.status === 400 && e.detail.includes(now.limitWord)) now = { ...now, limitWord: now.limitWord === "max_tokens" ? "max_completion_tokens" : "max_tokens" };
      else throw e;
    }
  }
}

/** One AI with a key, asked through the month's figure when it is a company's. */
export function askKeyed(store: AiStore, meter: Meter, ai: Keyed, key: string | null, messages: ChatMessage[], signal: AbortSignal | undefined, took?: (t: Took) => void): AsyncGenerator<string> {
  const learnt = (w: Learnt): void => { store.change((x) => { const k = x.keyed.find((y) => y.id === ai.id); if (k) Object.assign(k, w); }); };
  if (isHere(ai.root)) return streamKeyed(ai, key, messages, signal, learnt);
  return meter.through({ id: ai.id, name: ai.name, price: ai.price ?? { in: 0, out: 0 } }, messages, OUTSIDE_MAX_TOKENS, (used) => streamKeyed(ai, key, messages, signal, learnt, (u) => { used(u); took?.({ in: u.in, cached: 0, out: u.out }); }));
}

export const keyWords = (name: string): string => `${name}'s own tool is signed in with a key, so AGNTI cannot see or stop what it costs. Sign it in to your plan, or add the key itself under Your AIs, where your monthly limit counts it.`;
/** Whether the company's tool says that it is paid for by use. One that does not say how it is paid for is still asked when the owner asks it. */
async function billedByUse(door: DoorClient, tool: string): Promise<boolean> {
  const state = await door.look(tool);
  // Without its word on how it is paid for, nothing is sent.
  if (state.state !== "open") throw new DoorError(state.state);
  return state.tools.find((t) => t.id === tool)?.billed === "use";
}

export const priceWords = (name: string): string => `Say what ${name} costs under Your AIs, so that AGNTI can stop at your monthly limit.`;

/** The AI chosen for Chat, or the one that is named. `other` asks it with another model than the one the owner chose for it, where that adds to no bill. */
export function chooseAnswerer(store: AiStore, door: DoorClient, meter: Meter, local: ChatSettings | null, localOff: string, named: string | null = null, other: string | null = null): Chosen {
  const ais = store.get();
  const id = named ?? ais.chat;
  if (id === LOCAL_ID) {
    if (local === null) return { ok: false, id, name: LOCAL_NAME, reason: localOff };
    return { ok: true, answerer: { id, name: LOCAL_NAME, outside: false, notes: true, model: local.model, pictures: true, words: null, stream: (m, s) => streamChat(local, m, s) } };
  }
  if (id.startsWith(TOOL_PREFIX)) {
    const tool = id.slice(TOOL_PREFIX.length);
    const known = TOOLS.find((t) => t.id === tool), kept = ais.tools[tool] ?? (other === null || known === undefined ? undefined : { name: known.name, model: other, notes: false, tried: null }), choice = kept === undefined || other === null ? kept : { ...kept, model: other };
    if (choice === undefined) return { ok: false, id, name: tool, reason: "The AI chosen for Chat is no longer here. Pick another under Your AIs." };
    const name = choice.name;
    if (known?.here !== undefined) return { ok: false, id, name, reason: `${name} builds software, and answers no questions. Pick another under Your AIs.` };
    return { ok: true, answerer: {
      id, name, outside: true, notes: choice.notes, model: choice.model, pictures: (TOOLS.find((t) => t.id === tool)?.pictures ?? null) !== null, web: TOOLS.find((t) => t.id === tool)?.web === true, ...(isLoose(tool) ? { loose: true as const } : {}), ...(known?.build === undefined ? {} : { code: true as const }), words: (e) => failureWords(e, name),
      async *stream(m, s, web, took, code) {
        if (await billedByUse(door, tool)) throw new OverLimit(keyWords(name));
        if (code !== undefined) {
          const { system, prompt } = asOneQuestion(m);
          yield* door.readCode({ tool, model: choice.model, system, prompt, code: code.toString("base64") }, s, took);
          return;
        }
        yield* door.ask({ tool, model: choice.model, ...asOneQuestion(m), ...(web === true ? { web } : {}) }, s, took);
      },
    } };
  }
  const own = ais.keyed.find((k) => k.id === id);
  // Its price is that of the model the owner chose, so another one is asked only where there is none.
  if (own && other !== null && other !== own.model && !isHere(own.root) && !onPlan(own)) return { ok: false, id, name: own.name, reason: `${own.name} is paid by use. Choose the model under Your AIs first, with what it costs.` };
  const ai = own && other !== null ? { ...own, model: other } : own;
  if (!ai) return { ok: false, id, name: "This AI", reason: "The AI chosen for Chat is no longer here. Pick another under Your AIs." };
  if (ai.model === null) return { ok: false, id, name: ai.name, reason: `Choose a model for ${ai.name} under Your AIs.` };
  if (isHere(ai.root) && passedOn(ai.model)) return { ok: false, id, name: ai.name, reason: PASSED_ON };
  if (!isHere(ai.root) && ai.price === null && !onPlan(ai)) return { ok: false, id, name: ai.name, reason: priceWords(ai.name) };
  // A plan's address can name other models too, and those would be billed.
  if (companyOf(ai.company)?.plan?.only?.includes(ai.model) === false) return { ok: false, id, name: ai.name, reason: `${ai.model} is not in your ${ai.name} plan. Choose another model under Your AIs.` };
  const key = ai.hasKey ? store.readKey(ai.id) : null;
  if (ai.hasKey && key === null) return { ok: false, id, name: ai.name, reason: `The key for ${ai.name} cannot be read. Put it in again under Your AIs.` };
  return { ok: true, answerer: {
    id, name: ai.name, outside: !isHere(ai.root), notes: ai.notes, model: ai.model, pictures: true, words: (e) => failureWords(e, ai.name),
    stream: (m, s, _web, took) => askKeyed(store, meter, ai, key, m, s, took),
  } };
}

/** Every AI that could be asked now, in the order they are listed under Your AIs. */
export function connected(ais: Ais, named: (id: string) => Chosen): Answerer[] {
  return [LOCAL_ID, ...Object.keys(ais.tools).map((t) => `${TOOL_PREFIX}${t}`), ...ais.keyed.map((k) => k.id)].flatMap((id) => {
    const c = named(id);
    return c.ok ? [c.answerer.name === "" ? { ...c.answerer, name: LOCAL_NAME } : c.answerer] : [];
  });
}

/** Whether the last try of this AI did not work. The local one is never tried. */
export const lastFailed = (ais: Ais, id: string): boolean =>
  (id.startsWith(TOOL_PREFIX) ? ais.tools[id.slice(TOOL_PREFIX.length)] : ais.keyed.find((k) => k.id === id))?.tried?.ok === false;

/** The connected AIs that can be asked to look on the web. One whose last try did not work is not named, unless it answers in Chat. */
export function webAis(ais: Ais): { id: string; name: string }[] {
  return TOOLS.filter((t) => t.web === true).flatMap(({ id }) => {
    const choice = ais.tools[id];
    return choice !== undefined && (choice.tried?.ok !== false || ais.chat === `${TOOL_PREFIX}${id}`) ? [{ id: `${TOOL_PREFIX}${id}`, name: choice.name }] : [];
  });
}

/** Whether asking this AI adds to no bill: the local one, or a company's tool that is signed in to a plan and says so, or asks only the plan's own models. */
export type Paid = "nothing more" | "limited" | "by use" | "cannot tell" | "away" | "signed out";

export const costsNothingMore = async (door: DoorClient, id: string, store?: AiStore): Promise<boolean> => (await howPaid(door, id, store)) === "nothing more";

/** What asking this AI would add to a bill: nothing, something that the monthly limit stops, something it cannot see, or that its tool does not say; or that nobody can say just now: its program cannot be reached, or it is signed out. */
export async function howPaid(door: DoorClient, id: string, store?: AiStore): Promise<Paid> {
  if (id === LOCAL_ID || store?.get().keyed.some((k) => k.id === id && onPlan(k)) === true) return "nothing more";
  if (!id.startsWith(TOOL_PREFIX)) return "limited";
  const name = id.slice(TOOL_PREFIX.length);
  // Asked by its name it is asked afresh: the list of all of them may be an hour old, and it may be signed in with a key since.
  const state = await door.look(name);
  const tool = state.state === "open" ? state.tools.find((t) => t.id === name) : undefined;
  if (tool === undefined) return "away";
  if (tool.signedIn === false) return "signed out";
  if (tool.billed === "use") return "by use";
  return tool.billed === "plan" || TOOLS.some((t) => t.id === name && (t.planOnly ?? t.here) !== undefined) ? "nothing more" : "cannot tell";
}
