// The one mail, event or recording a question is asked from. The app names it and no more: what stands in it is read here, and only for an AI
// that the owner lets see that mailbox or calendar, or read the notes. A turn keeps the name, so that the same rule is asked again each time.
import type { Answerer } from "../ais/answerer.ts";
import { LOCAL_ID } from "../ais/store.ts";

export interface Picked { kind: "mail" | "event" | "recording"; id: string }
/** Why an AI is told nothing of it. "gone" and "key" are the same for every AI. */
export type WhyNot = "gone" | "key" | "notes" | "loose" | "closed" | "private";
export type PickedTold =
  | { ok: true; /** What stands in it, as it is put to the AI. */ text: string; /** What is asked of the AI. */ how: string; /** The mailboxes or calendars it is in. */ ids: string[] }
  | { ok: false; why: WhyNot; error: string };
/** What AGNTI does with it, for one AI. */
export type TellPicked = (picked: Picked, by: Pick<Answerer, "id" | "name" | "outside" | "notes" | "loose">, now: Date) => PickedTold;

const ID = /^[A-Za-z0-9_-]{22}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** { mail: "..." }, { event: "..." } or { recording: "..." }, and nothing else. */
export function readPicked(v: unknown): Picked | null {
  if (!isObj(v)) return null;
  const [kind, ...more] = Object.keys(v), id = kind === undefined ? undefined : v[kind];
  return (kind === "mail" || kind === "event" || kind === "recording") && more.length === 0 && typeof id === "string" && ID.test(id) ? { kind, id } : null;
}

const MARK = "on:";
export const isPickedMark = (v: string): boolean => v.startsWith(MARK);
export const pickedMark = (p: Picked): string => `${MARK}${p.kind}:${p.id}`;
export function fromMark(v: string): Picked | null {
  const [, kind, id = ""] = v.split(":");
  return isPickedMark(v) ? readPicked({ [kind ?? ""]: id }) : null;
}

/** An AI at the start of a sentence. */
export const nameOfAi = (ai: { id: string; name: string }): string => (ai.id === LOCAL_ID ? "The local AI" : ai.name || "That AI");

export interface PickedDeps { tell: TellPicked; /** The AIs that could be asked now. */ ais: () => Answerer[]; now: () => Date }

/** For the app, before anything is sent: which AIs may be told of it, and why another may not. */
export function pickedRoute(d: PickedDeps, query: URLSearchParams): { status: number; body: unknown } {
  const picked = readPicked(Object.fromEntries(query));
  if (picked === null) return { status: 400, body: { error: "name one mail, one event or one recording" } };
  const now = d.now(), ais = d.ais().map((ai) => ({ ai, told: d.tell(picked, ai, now) }));
  // With no AI connected it can still be said that it is gone.
  const any = ais[0]?.told ?? d.tell(picked, { id: LOCAL_ID, name: "", outside: false, notes: true }, now);
  if (!any.ok && any.why === "gone") return { status: 200, body: { gone: any.error, ais: [] } };
  return { status: 200, body: { ais: ais.map(({ ai, told }) => ({ id: ai.id, name: ai.name, ...(told.ok ? { may: true } : { may: false, why: told.why, words: told.error }) })) } };
}
