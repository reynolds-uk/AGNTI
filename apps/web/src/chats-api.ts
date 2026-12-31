// The conversations AGNTI keeps: the calls, and the shape of what comes back. No React here, so it can be tested on its own.
import type { AnswerSource } from "./answer.tsx";
import type { ChatProject, Said } from "./chat-store.ts";
import { LOCAL_AI_NAME } from "./ais-model.ts";
import { filesMark, readSaidFiles } from "./chat-files-model.ts";
import type { SaidFile } from "./chat-files-model.ts";
import { readTold } from "./chat-second-model.ts";
import type { Told } from "./chat-second-model.ts";
import { readPicked, samePicked } from "./picked-model.ts";
import type { Picked } from "./picked-model.ts";
import { signedOut } from "./signed-out.ts";
import { NOT_REACHED, plainReason, statusReason } from "./went-wrong.ts";

export interface ChatLine { id: string; title: string; lastAt: string; turns: number; found: string | null; /** An answer is being written in it. */ writing?: true }
export interface ChatList { chats: ChatLine[]; more: boolean }
export interface KeptTurn {
  id: number; asked: string; answer: string; state: "writing" | "done" | "stopped" | "failed"; problem: string | null;
  at: string; project: ChatProject | null; by?: { name: string; notes: boolean; /** The AI that looked it up on the web. */ web?: string; /** The AI that read it in the project's code. */ code?: string }; unseen: boolean; sources: AnswerSource[]; used: number[];
  files?: SaidFile[];
  /** The mail or event it was asked from. */
  picked?: Picked;
  /** The AI that was asked. */
  ai?: string;
  /** The turn it is a second opinion on. */
  also?: number;
  told?: Told[];
  less?: Told[];
  /** It rests on a note made confidential or taken back since. */
  closed?: true;
}
export interface KeptChat { id: string; title: string; turns: KeptTurn[] }

export const CHATS_UNREADABLE = "The answer from AGNTI could not be read. Try again.";
export const CHATS_UNREACHABLE = NOT_REACHED;
export const CHATS_OFFLINE = "You're offline. Try again when you're back online.";
/** The conversation was deleted, on this device or another. */
export class NoSuchChat extends Error {}

const ID = /^[A-Za-z0-9-]{1,64}$/;
const STATES = new Set(["writing", "done", "stopped", "failed"]);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const whole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const orNull = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

export function readChatList(v: unknown): ChatList | null {
  if (!isObj(v) || !Array.isArray(v.chats)) return null;
  const chats: ChatLine[] = [];
  for (const c of v.chats) {
    if (!isObj(c) || typeof c.id !== "string" || !ID.test(c.id) || typeof c.title !== "string" || typeof c.lastAt !== "string") return null;
    chats.push({ id: c.id, title: c.title, lastAt: c.lastAt, turns: whole(c.turns) ? c.turns : 0, found: orNull(c.found), ...(c.writing === true ? { writing: true as const } : {}) });
  }
  return { chats, more: v.more === true };
}

function readSource(v: unknown): AnswerSource | null {
  if (!isObj(v) || !whole(v.n) || !whole(v.id) || typeof v.kind !== "string" || typeof v.text !== "string" || typeof v.at !== "string" || !isObj(v.source)) return null;
  const origin = v.origin === "checked" || v.origin === "inferred" ? v.origin : "said";
  return {
    n: v.n, id: v.id, kind: v.kind, text: v.text, origin, at: v.at, passage: typeof v.passage === "string" ? v.passage : null,
    source: { title: String(v.source.title ?? ""), locator: orNull(v.source.locator), kind: String(v.source.kind ?? "") },
  };
}

function readTurn(v: unknown): KeptTurn | null {
  if (!isObj(v) || !whole(v.id) || typeof v.asked !== "string" || typeof v.answer !== "string" || !STATES.has(String(v.state)) || !Array.isArray(v.sources)) return null;
  const sources = v.sources.map(readSource);
  if (sources.some((s) => s === null)) return null;
  const project = isObj(v.project) && whole(v.project.id) && typeof v.project.name === "string" ? { id: v.project.id, name: v.project.name } : null;
  return {
    id: v.id, asked: v.asked, answer: v.answer, state: v.state as KeptTurn["state"], problem: orNull(v.problem), at: String(v.at ?? ""), project,
    // Only a plain no means the notes were kept from it.
    ...(isObj(v.by) && typeof v.by.name === "string" ? { by: { name: v.by.name, notes: v.by.notes !== false, ...(v.by.web === true && typeof v.by.id === "string" ? { web: v.by.id } : {}), ...(v.by.code === true && typeof v.by.id === "string" ? { code: v.by.id } : {}) } } : {}),
    unseen: v.unseen === true, sources: sources as AnswerSource[], used: Array.isArray(v.used) ? v.used.filter(whole) : [],
    ...(readSaidFiles(v.files) === undefined ? {} : { files: readSaidFiles(v.files) }),
    ...(typeof v.ai === "string" && v.ai !== "" ? { ai: v.ai, ...(whole(v.also) ? { also: v.also } : {}) } : {}),
    ...(readPicked(v.picked) === null ? {} : { picked: readPicked(v.picked)! }),
    ...(readTold(v.told).length > 0 ? { told: readTold(v.told) } : {}), ...(readTold(v.less).length > 0 ? { less: readTold(v.less) } : {}),
    ...(v.closed === true ? { closed: true as const } : {}),
  };
}

export function readChat(v: unknown): KeptChat | null {
  if (!isObj(v) || typeof v.id !== "string" || typeof v.title !== "string" || !Array.isArray(v.turns)) return null;
  const turns = v.turns.map(readTurn);
  return turns.some((t) => t === null) ? null : { id: v.id, title: v.title, turns: turns as KeptTurn[] };
}

async function call(method: string, path: string, body?: unknown): Promise<unknown> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error(CHATS_OFFLINE);
  let res: Response;
  try {
    res = await fetch(path, {
      method, credentials: "same-origin", headers: { "X-AGNTI": "1", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error(CHATS_UNREACHABLE);
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    if (res.ok) throw new Error(CHATS_UNREADABLE);
  }
  if (res.ok) return data;
  if (res.status === 401) signedOut();
  const words = isObj(data) && typeof data.error === "string" && data.error !== "" ? plainReason(data.error) : statusReason(res.status);
  throw res.status === 404 ? new NoSuchChat(words) : new Error(words);
}

function sure<T>(value: T | null): T {
  if (value === null) throw new Error(CHATS_UNREADABLE);
  return value;
}

export const chatsApi = {
  list: async (words = "", before: string | null = null): Promise<ChatList> => {
    const query = new URLSearchParams({ ...(words === "" ? {} : { q: words }), ...(before === null ? {} : { before }) }).toString();
    return sure(readChatList(await call("GET", `/api/chats${query === "" ? "" : `?${query}`}`)));
  },
  open: async (id: string): Promise<KeptChat> => sure(readChat(await call("GET", `/api/chats/${encodeURIComponent(id)}`))),
  rename: async (id: string, title: string): Promise<void> => { await call("POST", `/api/chats/${encodeURIComponent(id)}/name`, { title }); },
  remove: async (id: string): Promise<void> => { await call("DELETE", `/api/chats/${encodeURIComponent(id)}`, {}); },
  stop: async (id: string): Promise<void> => { await call("POST", "/api/chat/stop", { conversationId: id }); },
};

export const STOPPED = "Stopped before anything was written.";

/** A kept turn as the screen shows it. */
export function saidOf(turn: KeptTurn, key: number): Said {
  const error = turn.state === "failed" ? turn.problem ?? "The answer could not be finished."
    : turn.state === "stopped" && turn.answer.trim() === "" ? STOPPED : null;
  return {
    key, text: turn.asked, kind: "note", state: "kept", asked: true, turnId: turn.id, askedInProject: turn.project !== null, ...(turn.files === undefined ? {} : { files: turn.files }), ...(turn.closed ? { closed: true as const } : {}),
    ...(turn.picked === undefined ? {} : { picked: { ...turn.picked, ...(turn.ai === undefined ? {} : { to: { id: turn.ai, name: turn.by?.name ?? LOCAL_AI_NAME } }) } }),
    ...(turn.by?.web === undefined ? {} : { web: { id: turn.by.web, name: turn.by.name } }),
    ...(turn.by?.code === undefined ? {} : { code: { id: turn.by.code, name: turn.by.name } }),
    ...(turn.also === undefined || turn.ai === undefined ? {} : { also: { first: turn.also, to: turn.ai, name: turn.by?.name ?? LOCAL_AI_NAME } }),
    answer: {
      text: turn.answer, sources: turn.sources, used: turn.used, writing: turn.state === "writing", error,
      ...(turn.by === undefined ? {} : { by: { name: turn.by.name, notes: turn.by.notes, ...(turn.ai === undefined ? {} : { id: turn.ai }) } }), ...(turn.unseen ? { unseen: true } : {}),
      ...(turn.told === undefined ? {} : { told: turn.told }), ...(turn.less === undefined ? {} : { less: turn.less }),
    },
  };
}

/**
 * The conversation as AGNTI keeps it, with what only this device knows put back in its place: notes kept while talking stand
 * after the question they followed, and a question that never reached AGNTI stays, so it can be sent again. One that did get
 * there, though the line broke before this device was told its number, is the kept one: it is not shown twice.
 */
export function mergeSaid(here: Said[], turns: KeptTurn[], nextKey: () => number): Said[] {
  const keys = new Map(here.filter((s) => s.turnId !== undefined).map((s) => [s.turnId!, s.key]));
  const known = new Set(turns.map((t) => t.id));
  const places = new Map<number, number>();
  // The newest first, and never one that is answered here: that is an older question with the same words.
  const unsent = here.filter((s) => s.asked === true && s.turnId === undefined
    && !(s.answer && !s.answer.writing && s.answer.error === null && s.answer.text.trim() !== "")).reverse();
  for (const turn of [...turns].reverse()) {
    if (keys.has(turn.id)) continue;
    const same = unsent.find((s) => !places.has(s.key) && s.text === turn.asked && filesMark(s.files) === filesMark(turn.files) && (s.web !== undefined) === (turn.by?.web !== undefined) && (s.code !== undefined) === (turn.by?.code !== undefined) && samePicked(s.picked, turn.picked)
      && s.also?.first === turn.also && (s.also === undefined || s.also.to === turn.ai));
    if (same) { keys.set(turn.id, same.key); places.set(same.key, turn.id); }
  }
  const after = new Map<number, Said[]>();
  let last = 0;
  for (const s of here) {
    const id = s.turnId ?? places.get(s.key);
    if (id !== undefined) {
      if (known.has(id)) last = id;
    } else after.set(last, [...(after.get(last) ?? []), s]);
  }
  return [...(after.get(0) ?? []), ...turns.flatMap((t) => [saidOf(t, keys.get(t.id) ?? nextKey()), ...(after.get(t.id) ?? [])])];
}

const DAY = 86_400_000;
const midnight = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Conversations under the day or month they were last used in, newest first. */
export function chatGroups(chats: ChatLine[], now = new Date()): { label: string; chats: ChatLine[] }[] {
  const out: { label: string; chats: ChatLine[] }[] = [];
  for (const chat of chats) {
    const at = new Date(chat.lastAt);
    const days = Math.round((midnight(now) - midnight(at)) / DAY);
    const label = Number.isNaN(days) ? "Earlier" : days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? "The last seven days"
      : `${MONTHS[at.getMonth()]}${at.getFullYear() === now.getFullYear() ? "" : ` ${at.getFullYear()}`}`;
    const group = out.at(-1);
    if (group?.label === label) group.chats.push(chat);
    else out.push({ label, chats: [chat] });
  }
  return out;
}
