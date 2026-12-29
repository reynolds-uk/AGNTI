// L3-15: the chat route, wired together. Settings are read once when the server starts;
// one answer runs at a time, and nothing about a chat is logged.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { RecordStore } from "../record/record.ts";
import { buildContext } from "../record/context.ts";
import { buildMessages, LOCAL_MAX_QUESTION, MAX_NOTES_CHARS, MAX_QUESTION, outsidePrompt } from "./prompt.ts";
import { chatOffWords, chatSettings } from "./settings.ts";
import type { ChatSettings } from "./settings.ts";
import { Conversations, CUT_BY_RESTART, earlierFor, MAX_ANSWER, mayRead } from "./conversations.ts";
import type { TurnBy } from "./conversations.ts";
import { encodeEvent, ERROR_WORDS } from "./events.ts";
import { validCitations, stripInvalid } from "./citations.ts";
import { streamChat, ModelError } from "../model/client.ts";
import type { Answerer, Chosen } from "../ais/answerer.ts";
import { LOCAL_ID } from "../ais/store.ts";

const CONVERSATION_ID = /^[A-Za-z0-9-]{1,64}$/;

export interface ChatState {
  /** null when chat is off: no model named, or settings refused. */
  settings: ChatSettings | null;
  /** Why chat is off, for the `off` event. */
  offReason: string;
  /** The conversations kept beside the record. Made from the record's file when first needed. */
  kept?: Conversations;
  busy: boolean;
  /** The answer being written now. It goes on when the app is closed, and ends when it is stopped. */
  running?: { chatId: string; turnId: number; text: string; stop: () => void; /** AGNTI is stopping: what is there is kept. */ cut: () => void };
  /** The AI the owner chose for Chat. Left out, the local AI answers. */
  pick?: () => Chosen;
}

/** The local AI, or the one the owner chose. */
function chosenFor(chat: ChatState): Chosen {
  if (chat.pick !== undefined) return chat.pick();
  const settings = chat.settings;
  if (settings === null) return { ok: false, id: LOCAL_ID, name: "", reason: chat.offReason };
  return { ok: true, answerer: { id: LOCAL_ID, name: "", outside: false, notes: true, model: settings.model, words: null, stream: (m, s) => streamChat(settings, m, s) } };
}

const NO_NOTES = { text: "", sources: [], words: 0, budget: 0 };

/** "Tuesday 29th December 2026" */
function dayWords(now: Date): string {
  const d = now.getDate();
  const end = d % 10 === 1 && d !== 11 ? "st" : d % 10 === 2 && d !== 12 ? "nd" : d % 10 === 3 && d !== 13 ? "rd" : "th";
  const part = (o: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat("en-GB", o).format(now);
  return `${part({ weekday: "long" })} ${d}${end} ${part({ month: "long" })} ${now.getFullYear()}`;
}

/** Reads the settings once, when the server starts. A bad setting turns chat off instead of stopping the server. */
export function createChatState(env: Record<string, string | undefined> = process.env): ChatState {
  let settings: ChatSettings | null = null;
  let offReason = "";
  try {
    settings = chatSettings(env);
    if (!settings) offReason = chatOffWords(env);
  } catch (e) {
    settings = null;
    offReason = e instanceof Error ? e.message : String(e);
  }
  return {
    settings,
    offReason,
    busy: false,
  };
}

export interface ChatDeps {
  req: IncomingMessage;
  store: RecordStore;
  chat: ChatState;
}

/** How many characters of what was said before go with a question. A small local model holds far less than a company's. */
export const LOCAL_ROOM = 8_000;
export const OUTSIDE_ROOM = 80_000;
/** The program that hands a question to a company's own tool takes 400 KB in all. */
const OUTSIDE_BYTES = 380 * 1024;
const FULL = "This conversation is full. Start a new one.";

/** The longest question the AI that answers can take. */
export function questionLimit(id: string): number {
  return id === LOCAL_ID ? LOCAL_MAX_QUESTION : MAX_QUESTION;
}

export function keptFor(chat: ChatState, store: RecordStore): Conversations {
  return chat.kept ??= new Conversations(store.db);
}

function roomFor(id: string, question: string): number {
  if (id === LOCAL_ID) return Math.max(0, LOCAL_ROOM - question.length);
  // Three bytes is the most one character of a language takes here.
  return Math.max(0, Math.min(OUTSIDE_ROOM, Math.floor((OUTSIDE_BYTES - Buffer.byteLength(question) - MAX_NOTES_CHARS * 3) / 3)));
}

const NDJSON = "application/x-ndjson";

function jsonError(res: ServerResponse, status: number, error: string): void {
  if (res.headersSent) return;
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify({ error }));
}

function startNdjson(res: ServerResponse): void {
  if (res.headersSent) return;
  res.writeHead(200, {
    "Content-Type": NDJSON,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
}

function writeEvent(res: ServerResponse, event: Parameters<typeof encodeEvent>[0]): void {
  if (!res.destroyed && !res.writableEnded) res.write(encodeEvent(event));
}

/** Reads one own property without following the prototype or letting a hostile getter throw. */
function own(value: unknown, key: string): unknown {
  try {
    if (typeof value !== "object" || value === null) return undefined;
    if (!Object.hasOwn(value, key)) return undefined;
    return (value as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
}

/** The keys of a plain body object, or null when the body is not one or cannot be read. */
function bodyKeys(value: unknown): string[] | null {
  try {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    return Object.keys(value);
  } catch {
    return null;
  }
}

/**
 * Answers one chat request. Validation failures are HTTP 400 JSON; once a chat starts, events are newline-delimited JSON:
 * turn, sources, delta..., then done or error. The question is kept before it is answered, and the answer is written to its
 * end and kept even when the app that asked is closed: a phone that locks must not cost the owner an answer.
 */
export async function handleChat(deps: ChatDeps, body: unknown, res: ServerResponse): Promise<void> {
  const keys = bodyKeys(body);
  if (keys === null) return jsonError(res, 400, "send a JSON object");
  for (const key of keys) {
    if (key !== "question" && key !== "conversationId" && key !== "projectId" && key !== "instead") return jsonError(res, 400, "unexpected field");
  }
  const rawQuestion = own(body, "question");
  const question = typeof rawQuestion === "string" ? rawQuestion.replace(/\u0000/g, "").trim() : "";
  if (question.length < 1 || question.length > MAX_QUESTION) return jsonError(res, 400, `question must be 1 to ${MAX_QUESTION} characters`);
  const rawConversationId = own(body, "conversationId");
  const conversationId = typeof rawConversationId === "string" ? rawConversationId : "";
  if (!CONVERSATION_ID.test(conversationId)) return jsonError(res, 400, "conversationId must be 1 to 64 letters, digits or dashes");
  // T78-01: a question may be asked inside one project. Then only that project's items can
  // reach the context, so the answer and its sources come from that project alone. A project
  // only ever narrows what the model is shown; it never adds to it.
  const rawProject = own(body, "projectId");
  let projectId: number | undefined;
  if (rawProject !== undefined) {
    if (typeof rawProject !== "number" || !Number.isSafeInteger(rawProject) || rawProject < 1) return jsonError(res, 400, "project must be a project number");
    if (!deps.store.getProject(rawProject)) return jsonError(res, 404, "no such project");
    projectId = rawProject;
  }
  const rawInstead = own(body, "instead");
  if (rawInstead !== undefined && (typeof rawInstead !== "number" || !Number.isSafeInteger(rawInstead) || rawInstead < 1)) {
    return jsonError(res, 400, "instead must be a turn's number");
  }

  const chat = deps.chat;
  const chosen = chosenFor(chat);
  const refuse = (kind: "off" | "busy", message: string, other?: string): void => {
    startNdjson(res);
    writeEvent(res, { type: "error", kind, message, ...(other === undefined ? {} : { other }) });
    res.end();
  };
  if (!chosen.ok) return refuse("off", chosen.reason);
  // Read once, here: a choice changed while this answer is written does not change what it was shown.
  const by: Answerer = chosen.answerer;
  const limit = questionLimit(by.id);
  if (question.length > limit) {
    return jsonError(res, 400, `This is longer than the local AI can read. Keep it to ${limit.toLocaleString("en-GB")} characters, or choose another AI.`);
  }
  if (chat.busy) return refuse("busy", ERROR_WORDS.busy, chat.running?.chatId);

  chat.busy = true;
  const { store } = deps;
  let turnId: number | null = null;
  let kept: Conversations | null = null;
  let answer = "";
  let offered = 0;
  // Numbers in brackets mean notes only to an AI that was shown some.
  const written = (): string => (by.notes ? stripInvalid(answer, offered) : answer);
  try {
    kept = keptFor(chat, store);
    // An AI that may not see the notes is not shown them, and the record is not even searched for it.
    const pack = by.notes ? buildContext(store, question, {
      ...(chat.settings === null ? {} : { words: chat.settings.contextWords }),
      ...(projectId === undefined ? {} : { projectId }),
    }) : NO_NOTES;
    const who: TurnBy = { id: by.id, name: by.name, model: by.model, notes: by.notes };
    const place = projectId ?? null;
    const instead = typeof rawInstead === "number" ? rawInstead : null;
    const turns = kept.turns(conversationId);
    const earlier = earlierFor(store, turns, who, place, roomFor(by.id, question), instead);
    const messages = by.id === LOCAL_ID ? buildMessages(question, pack, earlier.messages)
      : buildMessages(question, pack, earlier.messages, outsidePrompt(by.notes, dayWords(new Date())));
    const sources = pack.sources.map((source) => ({ ...source, at: store.get(source.id)?.importedAt ?? null }));

    offered = sources.length;
    turnId = kept.ask(conversationId, question, who, place, pack.sources.map((s) => ({ n: s.n, id: s.id })), instead, earlier.turns);
    if (turnId === null) return jsonError(res, 409, FULL);

    const control = new AbortController();
    const mine = turnId;
    const running = {
      chatId: conversationId, turnId, text: "", stop: () => control.abort(),
      cut: () => { kept!.end(mine, "failed", written(), [], CUT_BY_RESTART); control.abort(); },
    };
    chat.running = running;
    // Nothing is listened to on the connection: a write to an app that has gone is dropped, and the answer goes on.
    res.on("error", () => {});
    startNdjson(res);
    const last = turns.filter((turn) => turn.id !== instead).at(-1);
    writeEvent(res, { type: "turn", id: turnId, unseen: last !== undefined && !mayRead(who, place, last) });
    if (by.id !== LOCAL_ID) writeEvent(res, { type: "by", name: by.name, outside: by.outside, notes: by.notes });
    writeEvent(res, { type: "sources", sources });

    try {
      for await (const piece of by.stream(messages, control.signal)) {
        if (control.signal.aborted) break;
        const fits = piece.slice(0, MAX_ANSWER - answer.length);
        answer += fits;
        running.text = answer;
        writeEvent(res, { type: "delta", text: fits });
        // Leaving the loop closes the line to the AI.
        if (answer.length >= MAX_ANSWER) break;
      }
      const used = validCitations(answer, offered);
      kept.end(turnId, control.signal.aborted ? "stopped" : "done", written(), used);
      writeEvent(res, { type: "done", used });
    } catch (e) {
      if (control.signal.aborted) {
        const used = validCitations(answer, offered);
        kept.end(turnId, "stopped", written(), used);
        writeEvent(res, { type: "done", used });
      } else {
        const kind = e instanceof ModelError ? e.kind : by.words !== null ? "refused" : "bad-reply";
        const message = by.words !== null ? by.words(e) : ERROR_WORDS[kind];
        // Never the question, the notes or the answer.
        console.error(by.words !== null ? "the chosen AI could not answer" : e instanceof ModelError ? e.kind : "chat error");
        kept.end(turnId, "failed", written(), [], message);
        writeEvent(res, { type: "error", kind, message });
      }
    }
    if (!res.writableEnded) res.end();
  } catch {
    console.error("chat");
    try {
      if (turnId !== null) kept?.end(turnId, "failed", written(), [], ERROR_WORDS["bad-reply"]);
    } catch {
      // The record cannot be written: the start of the server closes what was left open.
    }
    if (!res.headersSent) jsonError(res, 500, "something went wrong");
    else {
      writeEvent(res, { type: "error", kind: "bad-reply", message: ERROR_WORDS["bad-reply"] });
      if (!res.writableEnded) res.end();
    }
  } finally {
    chat.running = undefined;
    chat.busy = false;
  }
}
