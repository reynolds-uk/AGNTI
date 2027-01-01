// L3-15: the chat route, wired together. Settings are read once when the server starts;
// a few answers are written side by side, each in a conversation of its own, and nothing about a chat is logged.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { RecordStore } from "../record/record.ts";
import { dbWords } from "../record/db-words.ts";
import { dayWords } from "../brief/keeper.ts";
import type { BriefKeeper } from "../brief/keeper.ts";
import { OUTSIDE_WORDS_OF_NOTES, wholePicture } from "./whole-picture.ts";
import type { Picture } from "./whole-picture.ts";
import { buildMessages, EARLIER_FROM_THE_CODE, EARLIER_FROM_THE_WEB, LOCAL_MAX_QUESTION, LOOK_ON_THE_WEB, lookInTheCode, MAX_QUESTION, outsidePrompt } from "./prompt.ts";
import { chatOffWords, chatSettings } from "./settings.ts";
import type { ChatSettings } from "./settings.ts";
import { Conversations, CUT_BY_RESTART, earlierFor, fromTheWeb, lookedUp, MAX_ANSWER, mayRead, notShown, restingOn, webTurns } from "./conversations.ts";
import { closedNotes, repeats } from "./keep.ts";
import { answeredBy, daysAndMail, firstAnswer, lastAnswers, lessThan, saidBefore } from "./second.ts";
import type { Turn, TurnBy } from "./conversations.ts";
import type { TurnFile } from "./files.ts";
import { readPicked } from "./picked.ts";
import type { Picked, TellPicked } from "./picked.ts";
import { hasPicture, MAX_FILES, OUTSIDE_WORDS, readFiles, withFiles, wordsIn } from "./files.ts";
import { encodeEvent, ERROR_WORDS } from "./events.ts";
import { validCitations, stripInvalid } from "./citations.ts";
import { streamChat, ModelError } from "../model/client.ts";
import type { Answerer, Chosen } from "../ais/answerer.ts";
import { LOCAL_ID } from "../ais/store.ts";
import { UNFINISHED } from "../ais/words.ts";
import type { Told } from "../calendar/told.ts";
import type { MailTold } from "../mail/told.ts";
import { NoCode } from "../building/to-read.ts";
import type { CodeToRead } from "../building/to-read.ts";

/** Said at the end of an answer that is longer than one can be. */
const CUT_WORDS = "\n\n(This answer was too long, so AGNTI stopped it here.)";
const CONVERSATION_ID = /^[A-Za-z0-9-]{1,64}$/;

export interface Running { chatId: string; turnId: number; text: string; stop: () => void; /** AGNTI is stopping: what is there is kept. */ cut: () => void }

export interface ChatState {
  /** null when chat is off: no model named, or settings refused. */
  settings: ChatSettings | null;
  /** Why chat is off, for the `off` event. */
  offReason: string;
  /** The conversations kept beside the record. Made from the record's file when first needed. */
  kept?: Conversations;
  /** The conversations with an answer on its way, and whether an AI on this computer writes it. */
  busy: Map<string, { here: boolean }>;
  /** The answers being written now, by their conversation. Each goes on when the app is closed, and ends when it is stopped. */
  running: Map<string, Running>;
  /** An answer is there that took a while, and nobody had it open. */
  ready?: (chatId: string) => void;
  /** What a standing job is writing. It has a place of its own, so that it never keeps the owner waiting. */
  standing?: Running;
  /** Writes where each project stands. */
  keeper?: BriefKeeper;
  /** The AI the owner chose for Chat. Left out, the local AI answers. */
  pick?: () => Chosen;
  /** An AI by its id, for a question that is put to that one and no other. */
  named?: (id: string) => Chosen;
  /** What a standing job tells its AI beside the usual, when this question in this conversation is its own. */
  standingWords?: (chatId: string, question: string) => string | undefined;
  /** What an AI may be told of the owner's calendars. */
  calendar?: (outside: boolean, now: Date) => Told | null;
  /** What an AI may be told of the owner's mail. */
  mail?: (outside: boolean, now: Date) => MailTold | null;
  /** The recordings an AI may be told of, by the names that are kept with a turn. One made confidential since is not among them. */
  recorded?: (loose: boolean) => string[];
  /** What stands in the one mail, event or recording a question is asked from, for an AI that may be told of it. */
  picked?: TellPicked;
  /** Where the code of a project is, for a question about it. */
  code?: (projectId: number) => CodeToRead | null;
  /** Whether this AI is known to be at its limit now. */
  atLimit?: (id: string) => boolean;
  /** Who may answer in place of one that is at its limit: the AI, or only its name where the owner has not allowed that another one takes over. */
  next?: (than: Answerer, tried: ReadonlySet<string>, letters: number) => Promise<{ by: Answerer } | { offer: string } | null>;
}

/** The local AI, or the one the owner chose. */
export function localAnswerer(chat: ChatState): Chosen {
  const { settings } = chat;
  if (settings === null) return { ok: false, id: LOCAL_ID, name: "", reason: chat.offReason };
  return { ok: true, answerer: { id: LOCAL_ID, name: "", outside: false, notes: true, model: settings.model, pictures: true, words: null, stream: (m, s) => streamChat(settings, m, s) } };
}

export function chosenFor(chat: ChatState): Chosen {
  if (chat.pick !== undefined) return chat.pick();
  return localAnswerer(chat);
}

const MANY_ANSWERS = "Three answers are being written already. Try again when one of them is done.";

const FILES_OR_WEB = "Files don't go to the web: a search could hold what is in them. Take them away, or turn Web off.";

const PICKED_OR_WEB = "A mail or an event doesn't go to the web: a search could hold what is in it. Take it away, or turn Web off.";

const ONLY_CODE = "A question about a project's code takes no files and no mail or event with it, and isn't looked up on the web. Take that away, or turn Code off.";

const NO_NOTES: Picture = { text: "", sources: [], words: 0, budget: 0, rests: [], calendars: [] };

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
    busy: new Map(),
    running: new Map(),
  };
}

/** What is being written in one conversation, by whichever of the two. */
export const writingIn = (chat: ChatState, chatId: string): Running | undefined => chat.running.get(chatId) ?? (chat.standing?.chatId === chatId ? chat.standing : undefined);

/** The owner's own answers that are written side by side. Each is a program on this computer. */
export const MOST_ANSWERS = 3;
/** An answer that took this long is told of on the owner's devices, when nobody waited for it. */
const LONG_MS = 45_000;

export interface ChatDeps {
  req: IncomingMessage;
  store: RecordStore;
  chat: ChatState;
}

/** How many characters of what was said before go with a question. A small local model holds far less than a company's. */
export const LOCAL_ROOM = 8_000;
export const OUTSIDE_ROOM = 80_000;
const FULL = "This conversation is full. Start a new one.";

/** The longest question the AI that answers can take. */
export function questionLimit(id: string): number {
  return id === LOCAL_ID ? LOCAL_MAX_QUESTION : MAX_QUESTION;
}

export function keptFor(chat: ChatState, store: RecordStore): Conversations {
  return chat.kept ??= new Conversations(store);
}

/** The most words a question and its files can hold together, for the AI that answers. */
export function wordsLimit(id: string): number {
  return id === LOCAL_ID ? LOCAL_MAX_QUESTION : OUTSIDE_WORDS;
}

const NDJSON = "application/x-ndjson";

function jsonError(res: ServerResponse, status: number, error: string, more: Record<string, unknown> = {}): void {
  if (res.headersSent) return;
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify({ error, ...more }));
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

/** Something is not as the app last knew it, so nothing was asked. */
function changed(res: ServerResponse, error: string): void {
  jsonError(res, 409, error, { changed: true });
}

/** The turn being tried again, when it is the same question. What went with it goes again. */
const againTurn = (kept: Conversations, chatId: string, turnId: unknown, question: string): Turn | undefined =>
  (typeof turnId === "number" ? kept.turns(chatId).find((t) => t.id === turnId && t.asked === question) : undefined);
function againFiles(kept: Conversations, chatId: string, turnId: number, question: string): ReturnType<Conversations["filesOf"]> {
  return againTurn(kept, chatId, turnId, question) === undefined ? [] : kept.filesOf(turnId);
}

/** The answer a second opinion is asked on, or what is wrong. AGNTI takes the question and all that goes with it from there, so that both are asked the same. */
function secondOf(body: unknown, keys: string[], turns: Turn[]): { first: Turn } | { gone: string } | string {
  const also = own(body, "also");
  if (typeof also !== "number" || !Number.isSafeInteger(also) || also < 1) return "also must be a turn's number";
  if (keys.some((k) => k === "question" || k === "projectId" || k === "files" || k === "web" || k === "code" || k === "picked")) return "a second opinion takes its question from the first answer";
  if (typeof own(body, "to") !== "string") return "to must name the AI that is asked";
  const first = firstAnswer(turns, also);
  return typeof first === "string" ? { gone: first } : { first };
}

/** One more is asked, and then another, and never all of them in turn. */
const MOST_IN_PLACE = 2;
const offerWords = (name: string): string => ` ${name} could answer. Turn on “Let another AI take over” under Your AIs, and that happens by itself.`;
const nameFor = (ai: Answerer): string => (ai.id === LOCAL_ID ? "The local AI" : ai.name);

const called = (ai: { id: string; name: string }): string => (ai.id === LOCAL_ID ? "The local AI" : ai.name || "That AI");

/**
 * Answers one chat request. Validation failures are HTTP 400 JSON; once a chat starts, events are newline-delimited JSON:
 * turn, sources, delta..., then done or error. The question is kept before it is answered, and the answer is written to its
 * end and kept even when the app that asked is closed: a phone that locks must not cost the owner an answer.
 */
export async function handleChat(deps: ChatDeps, body: unknown, res: ServerResponse): Promise<void> {
  const keys = bodyKeys(body);
  if (keys === null) return jsonError(res, 400, "send a JSON object");
  for (const key of keys) {
    if (key !== "question" && key !== "conversationId" && key !== "projectId" && key !== "instead" && key !== "files" && key !== "to" && key !== "web" && key !== "code" && key !== "also" && key !== "picked") return jsonError(res, 400, "unexpected field");
  }
  const rawConversationId = own(body, "conversationId");
  const conversationId = typeof rawConversationId === "string" ? rawConversationId : "";
  const second = own(body, "also") === undefined ? null : secondOf(body, keys, CONVERSATION_ID.test(conversationId) ? keptFor(deps.chat, deps.store).turns(conversationId) : []);
  if (typeof second === "string") return jsonError(res, 400, second);
  if (second !== null && "gone" in second) return changed(res, second.gone);
  const first = second?.first ?? null;
  const rawQuestion = first?.asked ?? own(body, "question");
  const question = typeof rawQuestion === "string" ? rawQuestion.replace(/\u0000/g, "").trim() : "";
  if (question.length < 1 || question.length > MAX_QUESTION) return jsonError(res, 400, `question must be 1 to ${MAX_QUESTION} characters`);
  if (!CONVERSATION_ID.test(conversationId)) return jsonError(res, 400, "conversationId must be 1 to 64 letters, digits or dashes");
  // T78-01: a question may be asked inside one project. Then only that project's items can
  // reach the context, so the answer and its sources come from that project alone. A project
  // only ever narrows what the model is shown; it never adds to it.
  const rawProject = own(body, "projectId");
  let projectId = first?.projectId ?? undefined;
  if (rawProject !== undefined) {
    if (typeof rawProject !== "number" || !Number.isSafeInteger(rawProject) || rawProject < 1) return jsonError(res, 400, "project must be a project number");
    if (!deps.store.getProject(rawProject)) return jsonError(res, 404, "no such project");
    projectId = rawProject;
  }
  const rawInstead = own(body, "instead");
  if (rawInstead !== undefined && (typeof rawInstead !== "number" || !Number.isSafeInteger(rawInstead) || rawInstead < 1)) {
    return jsonError(res, 400, "instead must be a turn's number");
  }
  // A number means the files AGNTI already keeps with the question that is tried again.
  const rawFiles = own(body, "files");
  const expected = typeof rawFiles === "number" ? rawFiles : null;
  const given = readFiles(expected === null ? rawFiles : undefined);
  if (typeof given === "string") return jsonError(res, 400, given);

  const chat = deps.chat;
  const web = first?.by.web ?? own(body, "web") ?? false;
  if (typeof web !== "boolean") return jsonError(res, 400, "web must be yes or no");
  const code = first?.by.code ?? own(body, "code") ?? false;
  if (typeof code !== "boolean") return jsonError(res, 400, "code must be yes or no");
  const to = own(body, "to");
  const rawPicked = own(body, "picked"), named = rawPicked === undefined ? null : readPicked(rawPicked);
  if (rawPicked !== undefined && named === null) return jsonError(res, 400, "picked must name one mail, one event or one recording");
  // A question tried again is asked from the same mail or event.
  const picked = first !== null ? first.picked : named ?? (rawInstead === undefined ? null : againTurn(keptFor(deps.chat, deps.store), conversationId, rawInstead, question)?.picked ?? null);
  if (picked !== null && web) return jsonError(res, 400, PICKED_OR_WEB);
  if (picked !== null && typeof to !== "string") return jsonError(res, 400, "to must name the AI that is told of it");
  const instead = typeof rawInstead === "number" ? rawInstead : null;
  if (code && (web || picked !== null || rawFiles !== undefined || (instead !== null && keptFor(chat, deps.store).turns(conversationId).some((t) => t.id === instead && t.files.length > 0)))) return jsonError(res, 400, ONLY_CODE);
  if (code && typeof to !== "string") return jsonError(res, 400, "to must name the AI that is shown the code");
  const its = !code || projectId === undefined ? null : chat.code?.(projectId) ?? null;
  if (code && its === null) return changed(res, "This project has no code in AGNTI now. Nothing was sent.");
  // The app says which AI looks on the web, or is told of a mail, before it sends, and that one is asked, whoever answers in Chat by now.
  if (web && typeof to !== "string") return jsonError(res, 400, "to must name the AI that looks on the web");
  const chosen = (web || code || picked !== null || first !== null) && chat.named !== undefined ? chat.named(to as string) : chosenFor(chat);
  if (web && (!chosen.ok || chosen.answerer.web !== true || chosen.answerer.id !== to)) {
    return changed(res, `${chosen.ok ? chosen.answerer.name || "The local AI" : chosen.name || "This AI"} can't look on the web from here now. Nothing was sent.${chosen.ok ? "" : ` ${chosen.reason}`}`);
  }
  if (code && chosen.ok && chosen.answerer.id === to && chosen.answerer.code !== true) return changed(res, `${called(chosen.answerer)} can't look around in code. Nothing was sent.`);
  if ((first !== null || picked !== null || code) && (!chosen.ok || chosen.answerer.id !== to)) return changed(res, `${chosen.ok ? "That AI" : called(chosen)} can't be asked now. Nothing was sent.${chosen.ok ? "" : ` ${chosen.reason}`}`);
  const refuse = (kind: "off" | "busy", message: string, other?: string): void => {
    startNdjson(res);
    writeEvent(res, { type: "error", kind, message, ...(other === undefined ? {} : { other }) });
    res.end();
  };
  if (!chosen.ok) return refuse("off", chosen.reason);
  // Read once, here: a choice changed while this answer is written does not change what it was shown.
  const by: Answerer = chosen.answerer;
  if (picked !== null) {
    const told = chat.picked?.(picked, by, new Date());
    if (told?.ok !== true) return changed(res, `${told === undefined ? "AGNTI can't read it now." : told.error} Nothing was sent.`);
  }
  const limit = questionLimit(by.id);
  if (question.length > limit) {
    return jsonError(res, 400, `This is longer than the local AI can read. Keep it to ${limit.toLocaleString("en-GB")} characters, or choose another AI.`);
  }
  if (web && (rawFiles !== undefined || (instead !== null && keptFor(chat, deps.store).turns(conversationId).some((t) => t.id === instead && t.files.length > 0)))) return jsonError(res, 400, FILES_OR_WEB);
  // A question tried again brings its files along, when the app no longer has them.
  const files = first !== null ? keptFor(chat, deps.store).filesOf(first.id) : given.length > 0 || instead === null ? given : againFiles(keptFor(chat, deps.store), conversationId, instead, question);
  if (expected !== null && files.length !== expected) return changed(res, "This question was changed or deleted on another device, so its files are not here. Add them and ask again.");
  // The app names who it said the files would go to. The choice may have been changed since, on another device.
  if (files.length > 0 && to !== by.id) {
    const now = by.id === LOCAL_ID ? "The local AI" : by.name;
    return changed(res, `${now} answers in Chat now. Nothing was sent. Try again to send this question and its files to ${by.id === LOCAL_ID ? "the local AI" : by.name}.`);
  }
  const most = wordsLimit(by.id);
  if (question.length + wordsIn(files) > most) {
    return jsonError(res, 400, `Your question and its files are longer than ${by.id === LOCAL_ID ? "the local AI" : by.name} can read here. Together they can hold ${most.toLocaleString("en-GB")} characters.`);
  }
  if (hasPicture(files) && !by.pictures) return jsonError(res, 400, `${by.name} can't be given pictures from here. Choose another AI, or take the picture away.`);
  if (chat.busy.has(conversationId) || chat.standing?.chatId === conversationId) return refuse("busy", ERROR_WORDS.busy, conversationId);
  // A model on this computer has room for one question.
  const here = by.outside ? undefined : [...chat.busy].find(([, b]) => b.here)?.[0];
  if (here !== undefined) return refuse("busy", ERROR_WORDS.busy, here);
  if (chat.busy.size >= MOST_ANSWERS) return refuse("busy", MANY_ANSWERS);

  if (first !== null && answeredBy(keptFor(chat, deps.store).turns(conversationId), first.id, by.id, instead)) return changed(res, `${called(by)} has answered this question already, on another device.`);
  const told = first === null ? undefined : chat.standingWords?.(conversationId, question);

  chat.busy.set(conversationId, { here: !by.outside });
  const began = Date.now();
  try {
    // Nothing is listened to on the connection: a write to an app that has gone is dropped, and the answer goes on.
    res.on("error", () => {});
    const send = (event: Parameters<typeof encodeEvent>[0]): void => { startNdjson(res); writeEvent(res, event); };
    const asks = (who: Answerer, replaces: number | null, emit: typeof send): ReturnType<typeof answerTurn> => answerTurn(chat, deps.store, who, { question, conversationId, place: projectId ?? null, instead: replaces, files, lane: "running", also: first?.id ?? null, picked, ...(its === null ? {} : { code: its }), ...(web ? { web, told: told ?? LOOK_ON_THE_WEB } : told === undefined ? {} : { told }) }, emit);
    // Another AI may go on only with a plain question. Files, a mail, the web and code were said to go to the one that was named.
    const plain = first === null && picked === null && !web && !code && files.length === 0;
    const tried = new Set([by.id]);
    let who = by, replaces = instead, end: Awaited<ReturnType<typeof answerTurn>>, halted = false;
    const next = async (): Promise<{ by: Answerer } | { offer: string } | null> => {
      if (!plain || tried.size > MOST_IN_PLACE || chat.next === undefined) return null;
      // Stop is heard here too, between two of them.
      const halt = (): void => { halted = true; };
      chat.running.set(conversationId, { chatId: conversationId, turnId: replaces ?? 0, text: "", stop: halt, cut: halt });
      try { const found = await chat.next(by, tried, question.length); return halted ? null : found; } catch { return null; } finally { chat.running.delete(conversationId); }
    };
    // Known to be at its limit: it is not asked first, only to hear that again.
    const known = plain && chat.atLimit?.(by.id) === true ? await next() : null;
    if (halted) { send({ type: "done", used: [] }); res.end(); return; }
    for (let goes = known;;) {
      if (goes !== null && "by" in goes) {
        send({ type: "over", from: nameFor(who), to: nameFor(goes.by) });
        who = goes.by;
        tried.add(who.id);
        chat.busy.set(conversationId, { here: !who.outside });
      }
      let wrong: Extract<Parameters<typeof send>[0], { type: "error" }> | null = null;
      end = await asks(who, replaces, (event) => { if (event.type === "error") wrong = event; else send(event); });
      const limited = end !== "full" && end.state === "failed" && chat.atLimit?.(who.id) === true;
      if (end !== "full") replaces = end.turnId ?? replaces;
      goes = limited ? await next() : null;
      if (goes !== null && "by" in goes) continue;
      if (wrong !== null) send({ ...(wrong as Extract<Parameters<typeof send>[0], { type: "error" }>), ...(goes !== null && "offer" in goes ? { message: `${(wrong as { message: string }).message}${offerWords(goes.offer)}` } : {}) });
      break;
    }
    if (end === "full") return jsonError(res, 409, FULL);
    if (!res.headersSent) jsonError(res, 500, "something went wrong");
    else if (!res.writableEnded) res.end();
    if (res.destroyed && end.state !== "stopped" && Date.now() - began >= LONG_MS) chat.ready?.(conversationId);
  } finally {
    chat.busy.delete(conversationId);
  }
}

export interface TurnAsk {
  question: string; conversationId: string;
  /** The project it is asked in, or none. */
  place: number | null;
  instead: number | null; files: TurnFile[];
  /** Whose place it is written in: the owner's own question, or a standing job. */
  lane: "running" | "standing";
  /** What the AI is told beside its usual instructions. */
  told?: string;
  /** Look things up on the web. It is then given no notes, no files, and of its conversation only what it looked up before. */
  web?: boolean;
  /** The code of the project, for the AI to look around in. */
  code?: CodeToRead;
  /** The turn whose question this puts to another AI. */
  also?: number | null;
  /** The mail or the event it is asked from. */
  picked?: Picked | null;
}

/** What stands under the question of a standing job from its second answer on. */
export const ASKED_AGAIN = "You have answered this before, and the owner has read it. Write only what is new since then, what changed, and what became due or late, in under 150 words. Do not list again what you listed before: say in one last sentence that the rest still stands. If nothing changed, one sentence is enough.";

/** A standing job on the web is told only what it wrote itself. What the owner typed or added in its conversation since could end up in a search. */
function ownRuns(turns: Turn[], question: string): Turn[] {
  const own = new Set<number>();
  return turns.filter((t) => {
    const is = t.asked === question && t.files.length === 0 && t.earlier.every((id) => own.has(id));
    if (is) own.add(t.id);
    return is;
  });
}

/** Asks one question of one AI, and keeps it with its answer. "full" when the conversation takes no more, and then nothing was asked. */
export async function answerTurn(chat: ChatState, store: RecordStore, by: Answerer, o: TurnAsk, emit: (event: Parameters<typeof encodeEvent>[0]) => void): Promise<"full" | { turnId: number | null; state: "done" | "stopped" | "failed"; problem: string | null }> {
  const { question, conversationId, place, instead } = o;
  const also = o.also ?? null;
  // Notes or the web, never both. It is held here, whatever the one who asks says of the AI or sends along.
  const web = o.web === true, code = web ? undefined : o.code;
  // With code it is given tools to look around with. Then, as one that has tools of its own, it is not told of mail, where any stranger can write what it reads.
  const loose = by.loose === true || code !== undefined;
  const now = new Date();
  // An AI that looks on the web, or that may not read notes, is told nothing of a calendar or of mail either. With code it is told of
  // neither, nor of a file from before: Chat says that only the code and the notes go along.
  const calendar = by.notes && !web && code === undefined ? chat.calendar?.(by.outside, now) ?? null : null;
  // And one that could use tools of its own is not told of mail, where any stranger can write what it reads.
  const mail = by.notes && !web && !loose ? chat.mail?.(by.outside, now) ?? null : null;
  const who: TurnBy = { id: by.id, name: by.name, model: by.model, notes: by.notes && !web, calendars: [...calendar?.ids ?? [], ...mail?.ids ?? [], ...(by.notes && !web ? chat.recorded?.(loose) ?? [] : [])], ...(web ? { web } : {}), ...(code === undefined ? {} : { code: true as const }) };
  const files = web || code !== undefined ? [] : o.files;
  const picked = web || code !== undefined ? null : o.picked ?? null;
  const most = wordsLimit(by.id);
  let turnId: number | null = null;
  let kept: Conversations | null = null;
  let answer = "";
  let offered = 0;
  // Numbers in brackets mean notes only to an AI that was shown some.
  const written = (): string => (who.notes ? stripInvalid(answer, offered) : answer);
  try {
    kept = keptFor(chat, store);
    const there = kept.turns(conversationId);
    // A second opinion is told what it would have been told had it been asked first: no answer to the question, no note that was
    // kept from one, and no brief that was made with one in view. A question that is tried again goes without the old ones too.
    const all = also === null ? there.filter((t) => instead === null || t.also !== instead) : saidBefore(there, also);
    const hidden = by.id === LOCAL_ID || !who.notes ? new Set<number>() : closedNotes(store);
    const resting = restingOn(all, (id) => hidden.has(id));
    const again = also === null ? { items: [], turns: [] } : repeats(store, conversationId, all, there.filter((t) => !all.includes(t)));
    const without = { items: new Set([...hidden, ...again.items]), turns: new Set(again.turns) };
    // With code, no answer goes along that came of a file, a mail or an event, or of such an answer: it may say again what stood there.
    const fromOutside = new Set<number>();
    if (code !== undefined) for (const t of all) if (t.files.length > 0 || t.picked !== null || t.calendars.length > 0 || t.earlier.some((id) => fromOutside.has(id))) fromOutside.add(t.id);
    const turns = !web ? all.filter((t) => !resting.has(t.id) && !fromOutside.has(t.id)) : o.lane === "standing" ? ownRuns(all, question) : webTurns(all, who, place);
    const local = by.id === LOCAL_ID;
    const last = o.lane !== "standing" ? undefined : turns.findLast((t) => t.asked === question && t.also === null && t.state === "done" && mayRead(who, place, t));
    // An AI that may not see the notes is not shown them, and the record is not even searched for it.
    const pack = who.notes ? wholePicture(store, {
      question, projectId: place, who, now, chatId: conversationId, calendar, since: last?.askedAt ?? null, mail: mail === null || picked?.kind !== "mail" ? mail : { ...mail, given: picked.id }, without,
      words: local ? chat.settings?.contextWords ?? 600 : OUTSIDE_WORDS_OF_NOTES,
      before: turns.filter((t) => t.id !== instead && mayRead(who, place, t)).map((t) => t.asked),
    }) : NO_NOTES;
    const tell = (p: Picked | null) => { const told = p === null ? undefined : chat.picked?.(p, by, now); return told?.ok ? told : null; };
    const asks = tell(picked);
    if (picked !== null && asks === null) throw new Error("it may not be told of this any more");
    const held = question.length + wordsIn(files) + (asks?.text.length ?? 0);
    const from = kept;
    const earlier = earlierFor(store, turns, who, place, local ? Math.max(0, LOCAL_ROOM - held) : OUTSIDE_ROOM, instead, {
      of: (id) => from.filesOf(id), words: Math.max(0, most - held), shared: local,
      pictures: by.pictures && code === undefined ? Math.max(0, MAX_FILES - files.filter((f) => f.type !== "text").length) : 0,
    });
    const messages = local ? buildMessages(question, pack, earlier.messages)
      : buildMessages(question, pack, earlier.messages, outsidePrompt(who.notes, dayWords(new Date()), code !== undefined));
    // An AI remembers nothing by itself: what an earlier question was asked from is given again, while this AI may still be told of it.
    const about = asks ?? (web || code !== undefined ? null : tell(turns.findLast((t) => t.picked !== null && earlier.turns.includes(t.id))?.picked ?? null));
    if (about !== null) messages.push({ role: "user", content: `${about.text}\n\n${messages.pop()!.content}` });
    const told = [...(o.told === undefined ? [] : [o.told]), ...(code === undefined ? [] : [lookInTheCode(code.repo, code.branch)]), ...(asks === null ? [] : [asks.how]), ...(earlier.turns.some((id) => fromTheWeb(all).has(id)) ? [EARLIER_FROM_THE_WEB] : []), ...(earlier.turns.some((id) => lookedUp(all, ["code"]).has(id)) ? [EARLIER_FROM_THE_CODE] : [])];
    if (told.length > 0) messages[0] = { ...messages[0]!, content: [messages[0]!.content, ...told].join("\n\n") };
    // Beside the question, because a small AI that reads its last answer above gives it once more.
    if (last !== undefined) messages.push({ role: "user", content: `${messages.pop()!.content}\n\n${ASKED_AGAIN}` });
    if (files.length > 0) messages.push(withFiles(messages.pop()!.content, files, { words: most, pictures: MAX_FILES }));
    const sources = pack.sources.map((source) => ({ ...source, at: store.get(source.id)?.importedAt ?? null }));

    offered = sources.length;
    turnId = kept.ask(conversationId, question, who, place, pack.sources.map((s) => ({ n: s.n, id: s.id })), instead, earlier.turns, files, pack.rests,
      [...new Set([...pack.calendars, ...about?.ids ?? [], ...turns.filter((t) => earlier.turns.includes(t.id)).flatMap((t) => t.calendars)])], also, asks === null ? null : picked);
    if (turnId === null) return "full";

    const control = new AbortController();
    const mine = turnId;
    let cut = false;
    // Whoever watches is told why it ends here, and does not take it for an empty answer.
    const over = (used: number[]): void => emit(cut ? { type: "error", kind: "bad-reply", message: CUT_BY_RESTART } : { type: "done", used });
    const running: Running = {
      chatId: conversationId, turnId, text: "", stop: () => control.abort(),
      cut: () => { cut = true; kept!.end(mine, "failed", written(), [], CUT_BY_RESTART); control.abort(); },
    };
    if (o.lane === "standing") chat.standing = running; else chat.running.set(conversationId, running);
    const asked = kept.turns(conversationId).find((t) => t.id === mine)!;
    const first = there.find((t) => t.id === also);
    emit({ type: "turn", id: turnId, unseen: notShown({ by: who, projectId: place, earlier: earlier.turns, calendars: [...(who.calendars ?? [])] }, lastAnswers(all.filter((turn) => turn.id !== instead))), told: daysAndMail(asked), ...(first === undefined ? {} : { less: lessThan(first, asked) }) });
    if (by.id !== LOCAL_ID) emit({ type: "by", id: by.id, name: by.name, outside: by.outside, notes: who.notes, ...(web ? { web } : {}), ...(code === undefined ? {} : { code: true }) });
    emit({ type: "sources", sources });

    try {
      const packed = await code?.packed();
      if (control.signal.aborted) throw new Error("stopped");
      for await (const piece of by.stream(messages, control.signal, web, undefined, packed)) {
        if (control.signal.aborted) break;
        const whole = piece.length <= MAX_ANSWER - CUT_WORDS.length - answer.length;
        const fits = whole ? piece : piece.slice(0, MAX_ANSWER - CUT_WORDS.length - answer.length) + CUT_WORDS;
        answer += fits;
        running.text = answer;
        emit({ type: "delta", text: fits });
        // Leaving the loop closes the line to the AI.
        if (!whole) break;
      }
      const used = validCitations(answer, offered);
      const state = control.signal.aborted ? "stopped" : "done";
      kept.end(turnId, state, written(), used);
      over(used);
      return { turnId, state, problem: null };
    } catch (e) {
      // The answer was there, and could not be kept.
      if (dbWords(e) !== null) throw e;
      if (control.signal.aborted) {
        const used = validCitations(answer, offered);
        kept.end(turnId, "stopped", written(), used);
        over(used);
        return { turnId, state: "stopped", problem: null };
      } else {
        const kind = e instanceof ModelError ? e.kind : by.words !== null ? "refused" : "bad-reply";
        const seen = hasPicture(files) && e instanceof ModelError && (e.status === 400 || e.status === 404 || e.status === 415 || e.status === 422 || e.status === 500);
        const message = e instanceof NoCode ? e.message : `${by.words !== null ? by.words(e) : e instanceof ModelError && e.why !== null ? UNFINISHED[e.why]("The local AI") : ERROR_WORDS[kind]}${seen ? " A picture was sent, and not every model can see one. Try without it, or choose another model." : ""}`;
        // Never the question, the notes or the answer.
        console.error(by.words !== null ? "the chosen AI could not answer" : `the local AI could not answer: ${e instanceof ModelError ? e.kind : "not known why"}`);
        kept.end(turnId, "failed", written(), [], message);
        emit({ type: "error", kind, message });
        return { turnId, state: "failed", problem: message };
      }
    }
  } catch (e) {
    const unkept = dbWords(e);
    // Nothing was asked yet, so the one who asked is told why.
    if (turnId === null && unkept !== null) throw e;
    console.error(`an answer could not be ${unkept === null ? "made" : `kept: ${unkept.error}`}`);
    const problem = unkept?.error ?? ERROR_WORDS["bad-reply"];
    try {
      if (turnId !== null) kept?.end(turnId, "failed", written(), [], problem);
    } catch {
      // The record cannot be written: the start of the server closes what was left open.
    }
    if (turnId !== null) emit({ type: "error", kind: "bad-reply", message: problem });
    return { turnId, state: "failed", problem };
  } finally {
    if (o.lane === "standing") chat.standing = undefined; else chat.running.delete(conversationId);
  }
}
