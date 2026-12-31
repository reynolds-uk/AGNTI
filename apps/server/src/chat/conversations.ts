// The conversations kept in Chat, beside the record in the same file. A conversation is not a part of what the owner knows:
// nothing here is searched for an answer, and an answer is never a source. The owner can delete one, and then it is gone.
import { clearClosedLines, behindTurn, turnAgain } from "../brief/project-brief.ts";
import type { DatabaseSync } from "node:sqlite";
import type { Item, RecordStore } from "../record/record.ts";
import type { ChatMessage } from "../model/client.ts";
import { LOCAL_ID } from "../ais/store.ts";
import { withFiles } from "./files.ts";
import type { TurnFile } from "./files.ts";
import { fromMark, isPickedMark, pickedMark } from "./picked.ts";
import type { Picked } from "./picked.ts";

/** A conversation holds this many questions at most, so that it still opens at once on a phone. */
export const MAX_TURNS = 200;
export const MAX_TITLE = 120;
/** An answer is ended here. No honest one is this long, and without an end one could fill the memory. */
export const MAX_ANSWER = 200_000;
export const CUT_BY_RESTART = "AGNTI was restarted while this answer was being written.";
const LIST_LIMIT = 50;

export type TurnState = "writing" | "done" | "stopped" | "failed";

/** Who answered a turn, and what it could read. `calendars` are those it may be told of, and the mailboxes: a name says which it is. */
export interface TurnBy { id: string; name: string; model: string | null; notes: boolean; /** It was asked to look on the web, and then it was shown no notes. */ web?: true; /** It was asked about the code of the project, and looked around in it. */ code?: true; calendars?: readonly string[] }

export interface Turn {
  id: number;
  projectId: number | null;
  asked: string;
  answer: string;
  state: TurnState;
  problem: string | null;
  by: TurnBy;
  /** The notes it was shown: the number each had, and the item. */
  sources: { n: number; id: number }[];
  /** Items behind the words of a project's brief it was shown, by their number alone. */
  rests: number[];
  /** The calendars and mailboxes it was told of, itself or by way of an earlier turn it was shown. */
  calendars: string[];
  /** The earlier turns it was shown, by their number. */
  earlier: number[];
  used: number[];
  askedAt: string;
  /** What went with the question, by name. `filesOf` has what is in it. */
  files: { n: number; name: string; picture: boolean }[];
  /** The turn this is a second opinion on: the same question, put to another AI. */
  also: number | null;
  /** The mail or the event it was asked from. */
  picked: Picked | null;
}

export interface ChatLine { id: string; title: string; lastAt: string; turns: number; found: string | null }

type Row = Record<string, unknown>;

function parsed(text: unknown): unknown[] {
  try {
    const value: unknown = JSON.parse(String(text));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

/** Stands among a turn's sources when it was looked up on the web. No note stands beside it: such a question is given none. */
const FROM_WEB = "web";
/** Stands there when the AI looked around in the project's code for it. */
const FROM_CODE = "code";
/** Stands there too, with the number of the turn whose question another AI was asked. */
const ALSO = "also:";
const IS_ALSO = `sources LIKE '%"${ALSO}%'`;

const whole = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
/** The calendars among what is kept with a turn: its sources by number and item, items by their number alone, calendars by name. */
export const calendarsIn = (sources: unknown): string[] => parsed(sources).filter((v): v is string => typeof v === "string" && v !== FROM_WEB && v !== FROM_CODE && !v.startsWith(ALSO) && !isPickedMark(v));

function toTurn(r: Row): Turn {
  return {
    id: Number(r.id),
    projectId: r.project_id === null ? null : Number(r.project_id),
    asked: String(r.asked),
    answer: String(r.answer),
    state: r.state as TurnState,
    problem: r.problem === null ? null : String(r.problem),
    by: { id: String(r.ai), name: String(r.ai_name), model: r.ai_model === null ? null : String(r.ai_model), notes: Number(r.ai_notes) === 1, ...(parsed(r.sources).includes(FROM_WEB) ? { web: true as const } : {}), ...(parsed(r.sources).includes(FROM_CODE) ? { code: true as const } : {}) },
    sources: parsed(r.sources).filter((s): s is { n: number; id: number } => {
      const v = s as { n?: unknown; id?: unknown } | null;
      return typeof v === "object" && v !== null && whole(v.n) && whole(v.id);
    }),
    rests: parsed(r.sources).filter(whole),
    calendars: calendarsIn(r.sources),
    earlier: parsed(r.earlier).filter(whole),
    used: parsed(r.used).filter(whole),
    askedAt: String(r.asked_at),
    files: [],
    also: parsed(r.sources).map((v) => (typeof v === "string" && v.startsWith(ALSO) ? Number(v.slice(ALSO.length)) : 0)).find(whole) ?? null,
    picked: parsed(r.sources).map((v) => (typeof v === "string" ? fromMark(v) : null)).find((p) => p !== null) ?? null,
  };
}

/** A conversation is named by the first words of its first question, until the owner names it. */
export function titleOf(question: string): string {
  const line = question.replace(/\u0000/g, "").split("\n").map((l) => l.replace(/^[#>*\-\s]+/, "").replace(/\s+/g, " ").trim()).find((l) => l !== "") ?? "";
  const letters = [...line];
  if (letters.length === 0) return "New conversation";
  if (letters.length <= 60) return line;
  const cut = letters.slice(0, 60).join("");
  const space = cut.lastIndexOf(" ");
  return `${(space > 30 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/, "")}…`;
}

/** The words around the first place a search was found, on one line. */
function around(text: string, words: string): string | null {
  const at = text.toLowerCase().indexOf(words.toLowerCase());
  if (at === -1) return null;
  const end = at + words.length;
  // Cut at a space on either side, so no word is broken unless it is a very long one.
  const before = text.slice(Math.max(0, at - 40), at);
  const lead = at > 40 ? before.replace(/^\S*\s+/, "") : before;
  const after = text.slice(end, end + 80);
  const tail = end + 80 < text.length ? after.replace(/\s+\S*$/, "") : after;
  return `${at > 40 ? "…" : ""}${`${lead}${text.slice(at, end)}${tail}`.replace(/\s+/g, " ").trim()}${end + 80 < text.length ? "…" : ""}`;
}

export class Conversations {
  private readonly db: DatabaseSync;
  private readonly now: () => string;
  private readonly store: RecordStore | null;

  /** Given a database alone, as for an export, it can read and not delete: what a brief took from a conversation must go with it. */
  constructor(from: RecordStore | DatabaseSync, now: () => string = () => new Date().toISOString()) {
    this.store = "db" in from ? from : null;
    const db = "db" in from ? from.db : from;
    this.db = db;
    this.now = now;
    // What is deleted, by the owner or for a new try, is overwritten and not only let go of.
    db.exec("PRAGMA secure_delete = ON");
  }

  /** An answer that was being written when AGNTI last stopped will not be finished. Called once, at the start. */
  closeUnfinished(): number {
    return Number(this.db.prepare("UPDATE chat_turns SET state = 'failed', problem = ?, ended_at = ? WHERE state = 'writing'")
      .run(CUT_BY_RESTART, this.now()).changes);
  }

  has(id: string): boolean {
    return this.db.prepare("SELECT 1 FROM chats WHERE id = ?").get(id) !== undefined;
  }

  title(id: string): string | null {
    const row = this.db.prepare("SELECT title FROM chats WHERE id = ?").get(id) as Row | undefined;
    return row === undefined ? null : String(row.title);
  }

  /** The turns of one conversation, oldest first. A second opinion stands after the answer it goes with, whenever it was asked for. */
  turns(id: string): Turn[] {
    const turns = (this.db.prepare("SELECT * FROM chat_turns WHERE chat_id = ? ORDER BY id ASC").all(id) as Row[]).map(toTurn);
    const byId = new Map(turns.map((t) => [t.id, t]));
    const files = this.db.prepare("SELECT f.turn_id, f.n, f.name, f.type FROM chat_files f JOIN chat_turns t ON t.id = f.turn_id WHERE t.chat_id = ? ORDER BY f.turn_id, f.n").all(id) as Row[];
    for (const f of files) byId.get(Number(f.turn_id))?.files.push({ n: Number(f.n), name: String(f.name), picture: f.type !== "text" });
    for (const t of turns) if (t.also !== null && !byId.has(t.also)) t.also = null;
    return turns.sort((a, b) => (a.also ?? a.id) - (b.also ?? b.id) || Number(a.also !== null) - Number(b.also !== null) || a.id - b.id);
  }

  /** What went with a question, and what is in it. */
  filesOf(turnId: number): TurnFile[] {
    return (this.db.prepare("SELECT name, type, words, picture FROM chat_files WHERE turn_id = ? ORDER BY n").all(turnId) as Row[]).map((r) => (r.type === "text"
      ? { name: String(r.name), type: "text", words: String(r.words) }
      : { name: String(r.name), type: r.type as Exclude<TurnFile["type"], "text">, picture: Buffer.from(r.picture as Uint8Array) }));
  }

  /** One file of one conversation. */
  file(chatId: string, turnId: number, n: number): TurnFile | null {
    if (this.db.prepare("SELECT 1 FROM chat_turns WHERE id = ? AND chat_id = ?").get(turnId, chatId) === undefined) return null;
    const at = (this.db.prepare("SELECT n FROM chat_files WHERE turn_id = ? ORDER BY n").all(turnId) as Row[]).findIndex((r) => Number(r.n) === n);
    return at === -1 ? null : this.filesOf(turnId)[at]!;
  }

  /** How many conversations there are. */
  count(): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM chats").get() as Row).n);
  }

  /** The newest first. With words, only those that hold them in the name, a question or an answer. */
  list(words = "", before: string | null = null): { chats: ChatLine[]; more: boolean } {
    const like = `%${words.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = this.db.prepare(`
      SELECT c.id, c.title, c.last_at, (SELECT COUNT(*) FROM chat_turns t WHERE t.chat_id = c.id AND NOT t.${IS_ALSO}) AS turns
      FROM chats c
      WHERE (?1 = '' OR c.title LIKE ?2 ESCAPE '\\' OR EXISTS (
        SELECT 1 FROM chat_turns t WHERE t.chat_id = c.id AND (t.asked LIKE ?2 ESCAPE '\\' OR t.answer LIKE ?2 ESCAPE '\\')))
        AND (?3 IS NULL OR c.last_at < ?3)
      ORDER BY c.last_at DESC, c.id ASC LIMIT ${LIST_LIMIT + 1}`).all(words, like, before) as Row[];
    const found = (id: string): string | null => {
      const row = this.db.prepare(`SELECT asked, answer FROM chat_turns
        WHERE chat_id = ? AND (asked LIKE ? ESCAPE '\\' OR answer LIKE ? ESCAPE '\\') ORDER BY id DESC LIMIT 1`).get(id, like, like) as Row | undefined;
      return row === undefined ? null : around(String(row.asked), words) ?? around(String(row.answer), words);
    };
    return {
      chats: rows.slice(0, LIST_LIMIT).map((r) => ({
        id: String(r.id), title: String(r.title), lastAt: String(r.last_at), turns: Number(r.turns), found: words === "" ? null : found(String(r.id)),
      })),
      more: rows.length > LIST_LIMIT,
    };
  }

  /**
   * A question is kept before it is answered. `instead` names an earlier turn this one is a new try of: only the last turn of
   * the same conversation, with the same words, is taken away for it. Nothing else is being written when this is called. Null when the conversation is full.
   * `also` names the turn whose question this puts to another AI. Of these a new try takes away only one that gave no answer.
   */
  ask(chatId: string, question: string, by: TurnBy, projectId: number | null, sources: { n: number; id: number }[], instead: number | null, earlier: number[] = [], files: readonly TurnFile[] = [], rests: readonly number[] = [], calendars: readonly string[] = [], also: number | null = null, picked: Picked | null = null): number | null {
    const at = this.now();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("INSERT INTO chats (id, title, created_at, last_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET last_at = excluded.last_at")
        .run(chatId, titleOf(question), at, at);
      let again = false;
      const behind = instead === null ? [] : behindTurn(this.db, instead);
      const was = instead === null ? undefined : this.db.prepare("SELECT ai, ai_model, ai_notes FROM chat_turns WHERE id = ?").get(instead) as Row | undefined;
      const sameAi = was !== undefined && was.ai === by.id && was.ai_model === by.model && (Number(was.ai_notes) === 1) === by.notes;
      if (instead !== null) {
        again = (also === null
          ? this.db.prepare(`DELETE FROM chat_turns WHERE id = ? AND chat_id = ? AND asked = ?
          AND id = (SELECT MAX(id) FROM chat_turns WHERE chat_id = ? AND NOT ${IS_ALSO})`).run(instead, chatId, question, chatId)
          : this.db.prepare("DELETE FROM chat_turns WHERE id = ? AND chat_id = ? AND sources LIKE ? AND (state = 'failed' OR trim(answer) = '')").run(instead, chatId, `%"${ALSO}${also}"%`)).changes > 0;
      }
      const n = Number((this.db.prepare("SELECT COUNT(*) AS n FROM chat_turns WHERE chat_id = ?").get(chatId) as Row).n);
      if (n >= MAX_TURNS) {
        this.db.exec("ROLLBACK");
        return null;
      }
      const made = this.db.prepare(`INSERT INTO chat_turns (chat_id, project_id, asked, state, ai, ai_name, ai_model, ai_notes, sources, earlier, asked_at)
        VALUES (?, ?, ?, 'writing', ?, ?, ?, ?, ?, ?, ?)`)
        .run(chatId, projectId, question, by.id, by.name, by.model, by.notes ? 1 : 0, JSON.stringify([...sources.map(({ n: number, id }) => ({ n: number, id })), ...rests, ...calendars, ...(by.web ? [FROM_WEB] : []), ...(by.code ? [FROM_CODE] : []), ...(also === null ? [] : [`${ALSO}${also}`]), ...(picked === null ? [] : [pickedMark(picked)])]), JSON.stringify(earlier), at);
      const turnId = Number(made.lastInsertRowid);
      if (again && instead !== null) turnAgain(this.db, instead, turnId, behind, sameAi);
      // A second opinion on the old answer is one on the new: it was asked the same. It never becomes something said before it.
      if (again && also === null) this.db.prepare("UPDATE chat_turns SET sources = replace(sources, ?, ?) WHERE chat_id = ?").run(`"${ALSO}${instead}"`, `"${ALSO}${turnId}"`, chatId);
      const put = this.db.prepare("INSERT INTO chat_files (turn_id, n, name, type, words, picture) VALUES (?, ?, ?, ?, ?, ?)");
      files.forEach((f, i) => put.run(turnId, i + 1, f.name, f.type, f.type === "text" ? f.words : null, f.type === "text" ? null : f.picture));
      this.db.exec("COMMIT");
      return turnId;
    } catch (e) {
      // A disk that is full has ended it already, and that is what is told then.
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
  }

  /** How a turn ended. A turn that was deleted meanwhile stays deleted. */
  end(turnId: number, state: Exclude<TurnState, "writing">, answer: string, used: number[] = [], problem: string | null = null): void {
    const words = answer.replace(/\u0000/g, "");
    const kept = words.length <= MAX_ANSWER ? words : words.slice(0, MAX_ANSWER);
    this.db.prepare("UPDATE chat_turns SET state = ?, answer = ?, used = ?, problem = ?, ended_at = ? WHERE id = ? AND state = 'writing'")
      .run(state, kept, JSON.stringify(used), problem === null || problem === "" ? null : problem.slice(0, 500), this.now(), turnId);
  }

  /**
   * Begins a conversation with an answer from another one: the first of a standing job. All that it rests on is copied with it,
   * so that it closes with a note that is taken back. It is a turn that was shown nothing before it, so it names no other turn.
   */
  begin(chatId: string, title: string, turnId: number): number {
    const at = this.now();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const { sources } = this.db.prepare("SELECT sources FROM chat_turns WHERE id = ?").get(turnId) as Row;
      this.db.prepare("INSERT INTO chats (id, title, created_at, last_at) VALUES (?, ?, ?, ?)").run(chatId, title, at, at);
      const made = this.db.prepare(`INSERT INTO chat_turns (chat_id, project_id, asked, answer, state, ai, ai_name, ai_model, ai_notes, sources, used, asked_at, ended_at)
        SELECT ?, project_id, asked, answer, state, ai, ai_name, ai_model, ai_notes, ?, used, asked_at, ended_at FROM chat_turns WHERE id = ?`)
        .run(chatId, JSON.stringify(parsed(sources).filter((v) => typeof v !== "string" || (!v.startsWith(ALSO) && !isPickedMark(v)))), turnId);
      this.db.exec("COMMIT");
      return Number(made.lastInsertRowid);
    } catch (e) {
      // A disk that is full has ended it already, and that is what is told then.
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw e;
    }
  }

  rename(id: string, title: string): boolean {
    return this.db.prepare("UPDATE chats SET title = ? WHERE id = ?").run(title, id).changes > 0;
  }

  /** The words leave the file, and the file of late changes beside it. Copies made before, such as a backup, still hold them. */
  remove(id: string): boolean {
    if (this.store === null) throw new Error("a conversation is deleted with the whole record open");
    const gone = this.db.prepare("DELETE FROM chats WHERE id = ?").run(id).changes > 0;
    if (gone) {
      // What a project's brief took from it goes with it.
      clearClosedLines(this.store);
      try {
        this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      } catch {
        // Something else is reading the record: the late changes are cleared when it is done, or when AGNTI stops.
      }
    }
    return gone;
  }
}

/** The item as it stands today, and whether it may still be shown to an AI: a later version may have been made confidential. */
export function sourceNow(store: RecordStore, id: number): { item: Item; open: boolean } | null {
  const item = store.get(id);
  if (!item) return null;
  let last = item;
  for (let i = 0; i < 1_000 && last.supersededBy !== null; i++) {
    const next = store.get(last.supersededBy);
    if (!next) break;
    if (next.confidential) return { item, open: false };
    last = next;
  }
  return { item, open: !item.confidential && item.retractedAt === null && last.retractedAt === null };
}

/**
 * Whether an AI may be shown an earlier turn. The local AI may read what was said in the same place. Another AI is shown only
 * its own: what the local AI answered was built from private notes, and what one company answered is not passed to another.
 * Behind one connection another model can be another company's, so the model counts too. A place is one project, or none.
 * A turn that was told of a calendar or a mailbox is closed to it once the owner no longer lets it see that one.
 */
export function mayRead(by: TurnBy, projectId: number | null, turn: Pick<Turn, "by" | "projectId"> & { calendars?: readonly string[] }): boolean {
  if (turn.projectId !== projectId) return false;
  if (by.id === LOCAL_ID) return true;
  return turn.by.id === by.id && turn.by.model === by.model && (by.notes || !turn.by.notes) && (turn.calendars ?? []).every((id) => by.calendars?.includes(id));
}

/**
 * What a question for the web may be shown of its conversation: what this same AI looked up there before. Nothing that a note
 * or a file went into, and nothing that was shown such a turn: what an AI has read can end up in what it searches for.
 */
export function webTurns(turns: Turn[], by: TurnBy, projectId: number | null): Turn[] {
  const clean = new Set<number>();
  return turns.filter((t) => {
    const is = t.by.web === true && !t.by.notes && t.sources.length === 0 && t.rests.length === 0 && t.files.length === 0
      && t.earlier.every((id) => clean.has(id)) && mayRead(by, projectId, t);
    if (is) clean.add(t.id);
    return is;
  });
}

/** The turns that say what stood on a page of the web or in a project's code, and those that were shown one of them. */
export function lookedUp(turns: Pick<Turn, "id" | "by" | "earlier">[], where: readonly ("web" | "code")[] = ["web", "code"]): Set<number> {
  const out = new Set<number>();
  for (const t of turns) if (where.some((w) => t.by[w] === true) || t.earlier.some((id) => out.has(id))) out.add(t.id);
  return out;
}
export const fromTheWeb = (turns: Pick<Turn, "id" | "by" | "earlier">[]): Set<number> => lookedUp(turns, ["web"]);

export const wasSaid = (t: Pick<Turn, "state" | "answer">): boolean => (t.state === "done" || t.state === "stopped") && t.answer.trim() !== "";

/** Whether the AI that answered a turn was kept from the question before it: `before` are the answers to that one. */
export function notShown(turn: Pick<Turn, "by" | "projectId" | "earlier" | "calendars">, before: Turn[]): boolean {
  if (before.length === 0) return false;
  return turn.by.web === true ? before.some(wasSaid) && !before.some((t) => turn.earlier.includes(t.id))
    : !before.some((t) => mayRead({ ...turn.by, calendars: turn.calendars }, turn.projectId, t));
}

// Each question is shown notes of its own, so an old answer's numbers would point at the wrong ones.
const NUMBER = / ?\[\d+(?:, ?\d+)*\]/g;

/** Takes the source numbers out of an earlier answer, and leaves everything between backticks alone. */
export function withoutNumbers(text: string): string {
  return text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/).map((piece, i) => (i % 2 === 1 ? piece : piece.replace(NUMBER, ""))).join("");
}

/**
 * The turns that rest on an item nobody may be shown any more, by their number. A turn was also shown what stood before it, so
 * it can repeat words from a note it was never given itself: a turn that was shown a closed one is closed too.
 */
export function restingOn(turns: (Pick<Turn, "id" | "sources" | "earlier"> & { rests?: number[] })[], gone: (itemId: number) => boolean): Set<number> {
  const closed = new Set<number>();
  for (const turn of turns) {
    if (turn.sources.some((s) => gone(s.id)) || turn.rests?.some(gone) || turn.earlier.some((id) => closed.has(id))) closed.add(turn.id);
  }
  return closed;
}

export function closedTurns(store: RecordStore, turns: Turn[]): Set<number> {
  const known = new Map<number, boolean>();
  return restingOn(turns, (id) => {
    let gone = known.get(id);
    if (gone === undefined) known.set(id, gone = sourceNow(store, id)?.open !== true);
    return gone;
  });
}

/**
 * What was said before, for the next question: the newest turns that fit in `room` characters, in the order they were said.
 * `without` is the turn being tried again. It is left out, yet a turn that rests on it still counts as resting on it.
 * What went with an earlier question goes again while `files` has room for it: an AI remembers nothing by itself.
 */
export function earlierFor(store: RecordStore, turns: Turn[], by: TurnBy, projectId: number | null, room: number, without: number | null = null,
  files: { of: (turnId: number) => TurnFile[]; words: number; pictures: number; /** The files take of the same room as the talk. */ shared?: boolean } = { of: () => [], words: 0, pictures: 0 }): { messages: ChatMessage[]; turns: number[] } {
  const out: ChatMessage[] = [];
  const shown: number[] = [];
  const closed = closedTurns(store, turns);
  let left = room;
  const asSaid = (asked: string, turn: Turn): ChatMessage => {
    if (turn.files.length === 0) return { role: "user", content: asked };
    const had = files.shared ? Math.min(files.words, Math.max(0, left)) : files.words;
    // A picture goes again only to the model that was given it: another may not be able to see one.
    const same = turn.by.id === by.id && turn.by.model === by.model;
    const space = { words: had, pictures: same ? files.pictures : 0 };
    const said = withFiles(asked, files.of(turn.id), space);
    files.words -= had - space.words;
    if (same) files.pictures = space.pictures;
    if (files.shared) left -= said.content.length - asked.length;
    return said;
  };
  for (const turn of [...turns].reverse()) {
    if (!wasSaid(turn) || !mayRead(by, projectId, turn)) continue;
    if (closed.has(turn.id) || turn.id === without) continue;
    // A number on a page of the web must not pass for the number of a note.
    const answer = turn.by.notes || (turn.by.web && by.notes) ? withoutNumbers(turn.answer) : turn.answer;
    const size = turn.asked.length + answer.length;
    if (size > left) {
      // The turn just before is what a question most often leans on, so it is cut rather than left out.
      if (out.length > 0 || left < 400) break;
      const half = Math.floor(left / 2);
      const asked = turn.asked.slice(0, Math.max(half, left - answer.length));
      const rest = answer.slice(0, left - asked.length);
      left = 0;
      out.unshift(asSaid(asked, turn), { role: "assistant", content: rest });
      shown.push(turn.id);
      break;
    }
    left -= size;
    shown.push(turn.id);
    out.unshift(asSaid(turn.asked, turn), { role: "assistant", content: answer });
  }
  return { messages: out, turns: shown.reverse() };
}
