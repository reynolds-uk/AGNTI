// L3-15: the chat route, wired together. Settings are read once when the server starts;
// one answer runs at a time, and nothing about a chat is logged.
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import type { RecordStore } from "../record/record.ts";
import { buildContext } from "../record/context.ts";
import { buildMessages, MAX_QUESTION, outsidePrompt } from "./prompt.ts";
import { chatOffWords, chatSettings } from "./settings.ts";
import type { ChatSettings } from "./settings.ts";
import { Turns } from "./turns.ts";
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
  turns: Turns;
  busy: boolean;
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
    turns: new Turns({ maxTurns: 6, idleMs: 20 * 60_000, maxConversations: 20 }),
    busy: false,
  };
}

export interface ChatDeps {
  req: IncomingMessage;
  store: RecordStore;
  /** Which sign-in session asked. Conversations never mix across sessions. */
  sessionId: string;
  chat: ChatState;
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
 * Answers one chat request. Validation failures are HTTP 400 JSON; once a chat starts,
 * events are newline-delimited JSON: sources, delta..., then done or error.
 */
export async function handleChat(
  deps: ChatDeps,
  body: unknown,
  res: ServerResponse,
): Promise<void> {
  const keys = bodyKeys(body);
  if (keys === null) {
    jsonError(res, 400, "send a JSON object");
    return;
  }
  for (const key of keys) {
    if (key !== "question" && key !== "conversationId" && key !== "projectId") {
      jsonError(res, 400, "unexpected field");
      return;
    }
  }
  const rawQuestion = own(body, "question");
  const trimmed = typeof rawQuestion === "string" ? rawQuestion.trim() : "";
  if (trimmed.length < 1 || trimmed.length > MAX_QUESTION) {
    jsonError(res, 400, `question must be 1 to ${MAX_QUESTION} characters`);
    return;
  }
  const rawConversationId = own(body, "conversationId");
  const conversationId = typeof rawConversationId === "string" ? rawConversationId : "";
  if (!CONVERSATION_ID.test(conversationId)) {
    jsonError(res, 400, "conversationId must be 1 to 64 letters, digits or dashes");
    return;
  }
  // T78-01: a question may be asked inside one project. Then only that project's items can
  // reach the context, so the answer and its sources come from that project alone. A project
  // only ever narrows what the model is shown; it never adds to it.
  const rawProject = own(body, "projectId");
  let projectId: number | undefined;
  if (rawProject !== undefined) {
    if (typeof rawProject !== "number" || !Number.isSafeInteger(rawProject) || rawProject < 1) {
      jsonError(res, 400, "project must be a project number");
      return;
    }
    if (!deps.store.getProject(rawProject)) {
      jsonError(res, 404, "no such project");
      return;
    }
    projectId = rawProject;
  }
  // Cut before anything else sees the question, including the context search.
  const question = trimmed.slice(0, MAX_QUESTION);

  const chat = deps.chat;
  const chosen = chosenFor(chat);
  if (!chosen.ok) {
    startNdjson(res);
    writeEvent(res, { type: "error", kind: "off", message: chosen.reason });
    res.end();
    return;
  }
  // Read once, here: a choice changed while this answer is written does not change what it was shown.
  const by: Answerer = chosen.answerer;

  if (chat.busy) {
    startNdjson(res);
    writeEvent(res, { type: "error", kind: "busy", message: ERROR_WORDS.busy });
    res.end();
    return;
  }

  chat.busy = true;
  const { req, store } = deps;
  let onClose: (() => void) | undefined;

  try {
    // An AI that may not see the notes is not shown them, and the record is not even searched for it.
    const pack = by.notes ? buildContext(store, question, {
      ...(chat.settings === null ? {} : { words: chat.settings.contextWords }),
      ...(projectId === undefined ? {} : { projectId }),
    }) : NO_NOTES;
    const turnKey = keyOf(deps.sessionId, conversationId, projectId, by);
    const earlier = chat.turns.get(turnKey);
    const messages = by.id === LOCAL_ID ? buildMessages(question, pack, earlier)
      : buildMessages(question, pack, earlier, outsidePrompt(by.notes, dayWords(new Date())));
    const sources = pack.sources.map((source) => ({
      ...source,
      at: store.get(source.id)?.importedAt ?? null,
    }));

    startNdjson(res);
    if (by.id !== LOCAL_ID) writeEvent(res, { type: "by", name: by.name, outside: by.outside, notes: by.notes });
    writeEvent(res, { type: "sources", sources });

    const control = new AbortController();
    const abortIfGone = () => {
      // A normal request also closes `req` right after its body is read; only a broken
      // response or socket means the client has gone.
      if (!res.writableEnded && (res.destroyed || req.socket?.destroyed)) control.abort();
    };
    onClose = abortIfGone;
    req.on("close", onClose);
    res.on("close", onClose);

    let fullAnswer = "";
    try {
      for await (const piece of by.stream(messages, control.signal)) {
        if (control.signal.aborted || res.destroyed) break;
        fullAnswer += piece;
        writeEvent(res, { type: "delta", text: piece });
      }

      if (control.signal.aborted || res.destroyed) return;

      chat.turns.add(turnKey, { role: "user", content: question }, deps.sessionId);
      chat.turns.add(turnKey, { role: "assistant", content: stripInvalid(fullAnswer, 0) }, deps.sessionId);

      writeEvent(res, { type: "done", used: validCitations(fullAnswer, sources.length) });
      res.end();
    } catch (e) {
      if (by.words !== null && !control.signal.aborted && !res.destroyed && !res.writableEnded) {
        console.error("the chosen AI could not answer");
        writeEvent(res, { type: "error", kind: e instanceof ModelError ? e.kind : "refused", message: by.words(e) });
        res.end();
      } else if (e instanceof ModelError) {
        console.error(e.kind);
        if (!control.signal.aborted && !res.destroyed && !res.writableEnded) {
          writeEvent(res, { type: "error", kind: e.kind, message: ERROR_WORDS[e.kind] });
          res.end();
        }
      } else {
        if (control.signal.aborted || res.destroyed || res.writableEnded) return;
        console.error("chat error");
        writeEvent(res, { type: "error", kind: "bad-reply", message: ERROR_WORDS["bad-reply"] });
        res.end();
      }
    }
  } catch {
    // Never log the question, notes or answer.
    console.error("chat");
    if (!res.headersSent) jsonError(res, 500, "something went wrong");
    else {
      writeEvent(res, { type: "error", kind: "bad-reply", message: ERROR_WORDS["bad-reply"] });
      if (!res.writableEnded) res.end();
    }
  } finally {
    if (onClose) {
      req.off("close", onClose);
      res.off("close", onClose);
    }
    chat.busy = false;
  }
}

/**
 * The conversation key is the session id plus a colon plus the conversation id.
 * Turns only accepts letters, digits and dashes (up to 64), so the key is kept as a
 * fixed-length hex digest of that exact pair: different sessions never share turns.
 *
 * T96-01: the project asked in is part of the key too. An earlier answer was built from one
 * project's notes, so it is never put in the prompt of a question asked inside another project
 * (or outside any): a project can only narrow what a model is shown.
 *
 * So are the AI that answers and whether it may see the notes. What the local AI answered was built from private notes: it is
 * never in the prompt of a question sent to a company, and what one company answered is never sent to another. The model is
 * part of it too: behind one connection, another model can be another company's.
 */
function keyOf(sessionId: string, conversationId: string, projectId: number | undefined, by: Pick<Answerer, "id" | "notes" | "model">): string {
  const place = projectId === undefined ? "all" : `project-${projectId}`;
  const scope = by.id === LOCAL_ID ? place : `${place}:${by.id}:${by.notes ? "notes" : "no-notes"}:${JSON.stringify(by.model)}`;
  return createHash("sha256").update(`${sessionId}:${conversationId}:${scope}`).digest("hex");
}
