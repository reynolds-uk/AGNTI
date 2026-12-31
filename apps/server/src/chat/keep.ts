// An answer the owner keeps as a note: where the note says it came from, and whether it has to be kept confidential.
import type { RecordStore, SourceInput } from "../record/record.ts";
import { LOCAL_ID } from "../ais/store.ts";
import { answerPlace, answerTitle, isAnswerPlace } from "../../../../packages/shared/src/answer-place.ts";
import { Conversations, closedTurns, restingOn, sourceNow, wasSaid } from "./conversations.ts";
import type { Turn } from "./conversations.ts";

export const ANSWER_GONE = "The answer this came from is not there any more, so the note can't say who wrote it. Copy what you want to keep into a new note.";

export type AnswerSource = { ok: true; source: SourceInput; /** It rests on a note made confidential or taken back since. */ closed: boolean } | { ok: false; status: 400 | 409; error: string };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** `from` names the conversation and the turn. Who wrote it and what it rests on is read here, and not taken from the app. */
export function answerSource(store: RecordStore, kept: Conversations, from: unknown): AnswerSource {
  if (!isObj(from) || Object.keys(from).some((k) => k !== "conversationId" && k !== "turnId") || typeof from.conversationId !== "string" || !Number.isSafeInteger(from.turnId)) {
    return { ok: false, status: 400, error: "from must name a conversation and a turn" };
  }
  const turns = kept.turns(from.conversationId);
  const turn = turns.find((t) => t.id === from.turnId);
  if (turn === undefined || !wasSaid(turn)) return { ok: false, status: 409, error: ANSWER_GONE };
  const name = turn.by.id === LOCAL_ID ? "Local AI" : turn.by.name;
  return {
    ok: true, closed: closedTurns(store, turns).has(turn.id),
    source: { kind: "conversation", title: answerTitle(`${name}${turn.by.web ? ", from the web" : turn.by.code ? ", from the code" : ""}`, kept.title(from.conversationId) ?? "a conversation"), locator: answerPlace(from.conversationId), sourceDate: turn.askedAt },
  };
}

interface KeptNote { id: number; chatId: string; /** When its question was asked, by which the turn is known. */ askedAt: string }

/** The notes that were kept from answers. The mark of a promise that is done or was moved repeats its words, so it is one too. */
function keptNotes(store: RecordStore): KeptNote[] {
  const rows = store.db.prepare(`SELECT r.id, s.locator, s.source_date FROM records r JOIN sources s ON s.id = r.source_id
    WHERE r.origin = 'inferred' AND (s.locator LIKE '/chat/%' OR s.locator LIKE 'promise:%') ORDER BY r.id`).all() as { id: number; locator: string; source_date: string | null }[];
  const notes = new Map<number, KeptNote>();
  for (const { id, locator, source_date: askedAt } of rows) {
    const promise = notes.get(Number(/^promise:(\d+):/.exec(locator)?.[1] ?? 0));
    if (promise !== undefined) notes.set(id, { ...promise, id });
    else if (isAnswerPlace(locator)) notes.set(id, { id, chatId: locator.slice(answerPlace("").length), askedAt: askedAt ?? "" });
  }
  return [...notes.values()];
}

/**
 * Notes kept from an answer that rests on a note taken back or made confidential since: they can repeat its words. An AI that
 * is not on this computer is not told them. When the answer itself was deleted, nobody can tell any more what it rested on.
 */
export function closedNotes(store: RecordStore): Set<number> {
  const closed = new Set<number>(), notes = keptNotes(store);
  if (notes.length === 0) return closed;
  const kept = new Conversations(store), chats = [...new Set(notes.map((n) => n.chatId))].map((id) => ({ id, turns: kept.turns(id) }));
  const known = new Map<number, boolean>();
  const gone = (id: number): boolean => {
    let is = known.get(id);
    if (is === undefined) known.set(id, is = sourceNow(store, id)?.open !== true);
    return is || closed.has(id);
  };
  // One kept note can stand behind an answer from which another was kept.
  for (let before = -1; before !== closed.size;) {
    before = closed.size;
    for (const { id, turns } of chats) {
      const resting = restingOn(turns, gone), at = new Set(turns.filter((t) => resting.has(t.id)).map((t) => t.askedAt));
      for (const n of notes) if (n.chatId === id && at.has(n.askedAt)) closed.add(n.id);
    }
  }
  return closed;
}

/**
 * What repeats the answers that a second AI is not told: the notes kept from them, and the turns that are a copy, as in the
 * conversation of a standing job that was made from one. A copy keeps the moment its question was asked, and by that it is known.
 * What other AIs answered to the question it was copied from goes the same way.
 */
export function repeats(store: RecordStore, chatId: string, told: Pick<Turn, "askedAt">[], left: Pick<Turn, "id" | "askedAt">[]): { items: number[]; turns: number[] } {
  const before = new Set(told.map((t) => t.askedAt)), at = new Set(left.map((t) => t.askedAt)), turns = new Set(left.map((t) => t.id));
  const kept = new Conversations(store), same = store.db.prepare("SELECT id, chat_id FROM chat_turns WHERE asked_at = ?");
  for (const t of left) for (const copy of same.all(t.askedAt) as { id: number; chat_id: string }[]) {
    turns.add(copy.id);
    if (copy.chat_id !== chatId) for (const o of kept.turns(copy.chat_id)) if (o.also === copy.id) { turns.add(o.id); at.add(o.askedAt); }
  }
  const items = keptNotes(store).filter((n) => at.has(n.askedAt) || (n.chatId === chatId && !before.has(n.askedAt))).map((n) => n.id);
  return { items, turns: [...turns] };
}
