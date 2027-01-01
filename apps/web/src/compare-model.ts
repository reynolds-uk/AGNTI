// Comparing AIs: one task for several, chosen without names. The shapes, the calls and the words. No React here.
import type { Ai, Ais } from "./ais-api.ts";
import { aiUsable } from "./ais-model.ts";

export const COMPARE_PATH = "/compare";
export const COMPARE_TITLE = "Compare AIs";
export const COMPARE_LINE = "The same work for several, and you choose without knowing whose is whose";
export const COMPARE_MOST = 5;
export const COMPARE_SEES = "They see only what you write here, not your notes. Each one is asked once.";
export const COMPARE_BLIND = "The names stay hidden until you choose, so that you go by the answer and not by the name.";

/** What an address asks for: a comparison, the page to begin one (""), or neither (null). */
export const readCompareLink = (address: string): string | null => (address === COMPARE_PATH || address === `${COMPARE_PATH}/` ? "" : /^\/compare\/([0-9a-f]{16})$/.exec(address)?.[1] ?? null);

export type AnswerState = "waiting" | "writing" | "done" | "failed";
export interface OneAnswer { letter: string; state: AnswerState; text: string; name: string | null; model: string | null; problem: string | null; ms: number | null }
export interface Compared {
  id: string; task: string; at: string; state: "working" | "ready"; named: boolean; took: string[]; pick: string | null; answers: OneAnswer[];
  best: { name: string; state: AnswerState; text: string; problem: string | null } | null;
}
export interface ComparedRow { id: string; task: string; at: string; answers: number; done: number; state: "working" | "ready"; /** Chosen, "none of them" among it. */ settled: boolean; pick: string | null }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const whole = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);
const state = (v: unknown): AnswerState => (v === "waiting" || v === "writing" || v === "done" ? v : "failed");

export function readCompared(v: unknown): Compared | null {
  const c = isObj(v) ? v.compared : null;
  if (!isObj(c) || text(c.id) === null || !Array.isArray(c.answers)) return null;
  const b = c.best;
  return {
    id: String(c.id), task: text(c.task) ?? "", at: text(c.at) ?? "", state: c.state === "working" ? "working" : "ready", named: c.named === true, took: (Array.isArray(c.took) ? c.took : []).filter((t): t is string => typeof t === "string"), pick: text(c.pick),
    answers: c.answers.flatMap((a) => (isObj(a) && text(a.letter) !== null ? [{ letter: String(a.letter), state: state(a.state), text: text(a.text) ?? "", name: text(a.name), model: text(a.model), problem: text(a.problem), ms: typeof a.ms === "number" ? a.ms : null }] : [])),
    best: isObj(b) ? { name: text(b.name) ?? "The AI", state: state(b.state), text: text(b.text) ?? "", problem: text(b.problem) } : null,
  };
}
export const readComparedRows = (v: unknown): ComparedRow[] | null => (isObj(v) && Array.isArray(v.all) ? v.all.flatMap((c) => (isObj(c) && text(c.id) !== null ? [{ id: String(c.id), task: text(c.task) ?? "", at: text(c.at) ?? "", answers: whole(c.answers), done: whole(c.done), state: c.state === "working" ? "working" as const : "ready" as const, settled: c.settled === true, pick: text(c.pick) }] : [])) : null);

/** One of those that get the task. */
export interface Entrant { ai: string; model: string | null }
export const entrantKey = (e: Entrant): string => `${e.ai}|${e.model ?? ""}`;
/** Those that can be asked now. */
export const canCompare = (ais: Ais): Ai[] => ais.ais.filter(aiUsable);
/** Those that can be added: also one that only waits for a model, because a model is chosen here. */
export const canAdd = (ais: Ais): Ai[] => ais.ais.filter((a) => aiUsable(a) || (a.kind === "tool" && a.only === undefined && a.state === "needs-model" && a.models.length > 0));
/** Another model costs nothing more only on a plan, or on the owner's own computer. */
export const otherModels = (ai: Ai): boolean => ai.kind !== "local" && ai.billed !== "use" && (ai.kind === "key" || ai.models.length > 1 || ai.state === "needs-model");
/** The first three that are ready begin chosen. */
export const firstEntrants = (ais: Ais): Entrant[] => canCompare(ais).slice(0, 3).map((a) => ({ ai: a.id, model: a.model }));
export const modelName = (ai: Ai | undefined, model: string | null): string => model ?? ai?.model ?? "Its own choice of model";

export function askLabel(n: number): string { return n < 2 ? "Choose two or more" : `Give it to ${n} AIs`; }
export function paidLine(ais: Ais, entrants: readonly Entrant[]): string | null {
  const paid = [...new Set(entrants.flatMap((e) => { const a = ais.ais.find((x) => x.id === e.ai); return a?.billed === "use" ? [a.name] : []; }))];
  return paid.length === 0 ? null : `${paid.join(" and ")} ${paid.length === 1 ? "is" : "are"} paid by use. It counts towards your monthly limit.`;
}
/** Who puts the answers together: first one that did not take part, so that nobody judges its own. */
export function combiners(ais: Ais, took: readonly string[]): Ai[] {
  const all = canCompare(ais), part = (a: Ai): number => (took.includes(a.id) ? 1 : 0);
  return [...all].sort((a, b) => part(a) - part(b));
}

export function progressWords(c: Compared): string {
  const done = c.answers.filter((a) => a.state === "done" || a.state === "failed").length;
  return done === 0 ? `${c.answers.length} AIs are at work` : `${done} of ${c.answers.length} are done`;
}
export function answerTitle(a: OneAnswer): string { return a.name === null ? `Answer ${a.letter}` : a.name; }
export function answerLine(a: OneAnswer, c: Compared): string {
  const words = a.text.split(/\s+/).filter((w) => w !== "").length;
  const parts = a.state === "done" ? [`${words.toLocaleString("en-GB")} ${words === 1 ? "word" : "words"}`] : [];
  if (a.name !== null) { parts.unshift(`It was answer ${a.letter}${a.model === null ? "" : `, by ${a.model}`}`); if (a.ms !== null && a.state === "done") { const s = Math.max(1, Math.round(a.ms / 1000)); parts.push(s === 1 ? "1 second" : `${s} seconds`); }; }
  return `${c.pick === a.letter ? "Your choice. " : ""}${parts.join(". ")}`;
}
/** What was made of them: the result, and what was taken from which. */
export function bestParts(text_: string): { result: string; why: string | null } {
  const at = text_.lastIndexOf("\n---\n");
  return at <= 0 ? { result: text_, why: null } : { result: text_.slice(0, at).trim(), why: text_.slice(at + 5).trim() || null };
}
export function rowLine(r: ComparedRow): string {
  if (r.state === "working") return "They are at work";
  return r.pick !== null ? `You chose ${r.pick}` : r.settled ? "You chose none of them" : r.done === 0 ? "No answer" : r.done === 1 ? "One answer" : `${r.done} answers`;
}
