// The conversations kept in Chat: listed, opened, named, deleted, and an answer stopped.
import type { RecordStore } from "../record/record.ts";
import { keptFor, questionLimit, wordsLimit, writingIn } from "./route.ts";
import type { ChatState } from "./route.ts";
import { closedTurns, MAX_TITLE, notShown, sourceNow } from "./conversations.ts";
import type { Turn } from "./conversations.ts";
import { daysAndMail, lastAnswers, lessThan, questionOf, saidBefore } from "./second.ts";
import { LOCAL_ID } from "../ais/store.ts";

export interface ChatRouteDeps { store: RecordStore; chat: ChatState; /** A conversation was opened, so what is in it has been read. */ opened?: (id: string) => void }
export interface ChatReply { status: number; body: unknown; picture?: { type: string; data: Buffer } }
type ReadBody = (keys: string[]) => Promise<Record<string, unknown> | string>;

const ID = /^[A-Za-z0-9-]{1,64}$/;
const NO_CHAT: ChatReply = { status: 404, body: { error: "no such conversation" } };
const no = (error: string): ChatReply => ({ status: 400, body: { error } });

/** One turn for the screen, with each note as it stands today. */
function turnBody(deps: ChatRouteDeps, turn: Turn, all: Turn[], closed: boolean): Record<string, unknown> {
  const running = [...deps.chat.running.values(), deps.chat.standing].find((r) => r?.turnId === turn.id)?.text ?? null;
  // Nobody is writing it: its end could not be saved. The app must not wait for it.
  const lost = turn.state === "writing" && running === null;
  const sources: Record<string, unknown>[] = [];
  for (const { n, id } of turn.sources) {
    const item = sourceNow(deps.store, id)?.item;
    if (item === undefined) continue;
    sources.push({
      n, id, kind: item.kind, text: item.text, origin: item.origin, passage: item.passage, at: item.importedAt,
      source: { title: item.source.title, locator: item.source.locator, kind: item.source.kind },
    });
  }
  const first = all.find((t) => t.id === turn.also);
  const told = daysAndMail(turn), less = first === undefined ? [] : lessThan(first, turn);
  const project = turn.projectId === null ? null : deps.store.getProject(turn.projectId);
  return {
    id: turn.id, asked: turn.asked, ...(turn.files.length > 0 ? { files: turn.files } : {}), answer: running ?? turn.answer, state: lost ? "failed" : turn.state, problem: lost ? "The end of this answer could not be saved." : turn.problem, at: turn.askedAt,
    project: project ? { id: project.id, name: project.name } : null,
    ...(turn.by.id === LOCAL_ID ? {} : { by: { name: turn.by.name, notes: turn.by.notes, ...(turn.by.web ? { web: true, id: turn.by.id } : {}), ...(turn.by.code ? { code: true, id: turn.by.id } : {}) } }),
    // Who was asked, also when that is the local AI or it never answered.
    ai: turn.by.id, ...(turn.also === null ? {} : { also: turn.also }), ...(turn.picked === null ? {} : { picked: turn.picked }), ...(told.length > 0 ? { told } : {}), ...(less.length > 0 ? { less } : {}),
    unseen: notShown(turn, lastAnswers(saidBefore(all, questionOf(turn)))),
    sources, used: turn.used,
    // It rests on a note made confidential or taken back since, so the app keeps it off the device.
    ...(closed ? { closed: true } : {}),
  };
}

/** Answers a request about kept conversations, or null when the address is not one of these. */
export async function chatRoute(deps: ChatRouteDeps, method: string, path: string, query: URLSearchParams, body: ReadBody): Promise<ChatReply | null> {
  const { chat, store } = deps;
  const kept = keptFor(chat, store);

  if (path === "/api/chat/stop" && method === "POST") {
    const sent = await body(["conversationId"]);
    if (typeof sent === "string") return no(sent);
    if (typeof sent.conversationId !== "string" || !ID.test(sent.conversationId)) return no("conversationId must be 1 to 64 letters, digits or dashes");
    const mine = writingIn(chat, sent.conversationId);
    mine?.stop();
    return { status: 200, body: { stopped: mine !== undefined } };
  }

  if (path === "/api/chats" && method === "GET") {
    const words = (query.get("q") ?? "").trim();
    if (words.length > 200) return no("search with at most 200 characters");
    const before = query.get("before");
    if (before !== null && (before.length > 40 || Number.isNaN(Date.parse(before)))) return no("before must be a time");
    const list = kept.list(words, before);
    return { status: 200, body: { ...list, chats: list.chats.map((c) => (writingIn(chat, c.id) === undefined ? c : { ...c, writing: true })) } };
  }

  const file = /^\/api\/chats\/([A-Za-z0-9-]{1,64})\/files\/([1-9]\d{0,14})\/([1-9]\d?)$/.exec(path);
  if (file) {
    if (method !== "GET") return null;
    const found = kept.file(file[1]!, Number(file[2]), Number(file[3]));
    if (found === null) return { status: 404, body: { error: "no such file" } };
    return found.type === "text" ? { status: 200, body: { name: found.name, words: found.words } } : { status: 200, body: null, picture: { type: found.type, data: found.picture } };
  }

  const one = /^\/api\/chats\/([A-Za-z0-9-]{1,64})(\/name)?$/.exec(path);
  if (!one) return null;
  const id = one[1]!;
  if (one[2] === "/name") {
    if (method !== "POST") return null;
    const sent = await body(["title"]);
    if (typeof sent === "string") return no(sent);
    const title = typeof sent.title === "string" ? sent.title.replace(/[\s\p{Cc}]+/gu, " ").trim() : "";
    if (title === "" || [...title].length > MAX_TITLE) return no(`a name is 1 to ${MAX_TITLE} characters`);
    return kept.rename(id, title) ? { status: 200, body: { title } } : NO_CHAT;
  }
  if (method === "GET") {
    const title = kept.title(id);
    if (title === null) return NO_CHAT;
    deps.opened?.(id);
    const turns = kept.turns(id);
    const closed = closedTurns(store, turns);
    return { status: 200, body: { id, title, turns: turns.map((turn) => turnBody(deps, turn, turns, closed.has(turn.id))) } };
  }
  if (method === "DELETE") {
    const sent = await body([]);
    if (typeof sent === "string") return no(sent);
    writingIn(chat, id)?.stop();
    return kept.remove(id) ? { status: 200, body: { deleted: true } } : NO_CHAT;
  }
  return null;
}

export { questionLimit, wordsLimit };
