// C3 by hand: what you say shows at once, is kept in the record, and can be taken back (DS1 B4, B12, B20).
// Answers from a model arrive in order A3.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import { ChevronDown, ChevronRight, CloudOff, History, RotateCw, SquarePen, X, Maximize2 } from "lucide-react";
import { BuildFromChat, CodeFromChat, ChatsSheet, ChooseAiSheet } from "../lazy.tsx";
import { chatsApi, mergeSaid, NoSuchChat, STOPPED } from "../chats-api.ts";
import { CHATS_TITLE } from "../chats-model.ts";
import { AisWords } from "../ais-parts.tsx";
import { LOCAL_AI_NAME, blindLine, notesHow, overLine, writtenBy } from "../ais-model.ts";
import { api } from "../api.ts";
import type { Kind } from "../api.ts";
import type { CaptureAnswer } from "../capture-model.ts";
import { AskAgainSheet } from "../ask-again.tsx";
import { AnotherSheet, WhoWrote } from "../chat-second.tsx";
import { answersTo, anotherLabel, insteadLabel, isLocal, lessLine, limitSaid, onlyOne, othersFor } from "../chat-second-model.ts";
import type { OtherAi } from "../chat-second-model.ts";
import { askAnother, askChat } from "../chat-stream.ts";
import type { ChatEvent } from "../chat-stream.ts";
import { CHAT_ASK_LIMIT, chatAnnouncement, chatGuide, chatSendWhy, chatSurface, chatTooLongLine, fetchChatStatus } from "../chat-status.ts";
import type { ChatStatus } from "../chat-status.ts";
import {
  CHAT_WHOLE_RECORD_LABEL,
  chatKeptLine,
  chatProjectLine,
  chatWholeRecordOfferShown,
  isNoSuchProject,
} from "../chat-composer-model.ts";
import { AddedFiles, FileSheet, QuestionFiles, useAddedFiles, useDrop } from "../chat-files.tsx";
import type { OpenedFile } from "../chat-files.tsx";
import { DROP_LINE, fileName, FILES_GONE, filesGoLine, filesWhy, isPicture, otherAiLine, PUT_BACK_LABEL } from "../chat-files-model.ts";
import type { ChatFile } from "../chat-files-model.ts";
import { WebLine } from "../chat-web.tsx";
import { WEB_EMPTY_TITLE, WEB_NOT_WITH_FILES, webAgain, webBy, webGone, webHow, webLook, webWhy } from "../chat-web-model.ts";
import type { WebAi } from "../chat-web-model.ts";
import { CodeLine } from "../chat-code.tsx";
import { CODE_EMPTY_TITLE, CODE_NOT_WITH_FILES, codeAgain, codeAis, codeBy, codeGone, codeHow, codeLook, codeWhy, projectOfCode } from "../chat-code-model.ts";
import type { CodeAi } from "../chat-code-model.ts";
import { PickedLine, usePicked } from "../chat-picked.tsx";
import { draftIn } from "../copy-model.ts";
import { PICKED_ADD, PICKED_TITLES, pickedWhy, statusOf, withPicked } from "../picked-model.ts";
import type { PickedInBox, PickedSaid } from "../picked-model.ts";
import { onQuestion, takeQuestion, waitingQuestion } from "../ask-at-once.ts";
import { takeFresh } from "../picked-start.ts";
import { Answer } from "../answer.tsx";
import { noteWords } from "../note-words.ts";
import { saidBefore } from "../said-before.ts";
import type { BuildingView, SaidBefore } from "../building-model.ts";
import { readChatBox, writeChatBox } from "../chat-box.ts";
import { chatStore, keepRecord } from "../chat-store.ts";
import type { Reply, Said } from "../chat-store.ts";
import { isKeptSaid, projectSaid, rememberKeptSaid, toldToKeep } from "../told-model.ts";
import { AnswerActions, answerActionsShown, ChatComposer, SendButton, toAnswerSource } from "./chat-parts.tsx";
import { Button, Empty, ErrorState, IconButton, ListGroup, ListRow, Page, SkeletonRows, Tag, cx, useDesk, useOnline } from "../ui.tsx";
import type { ToastMessage } from "../overlays.tsx";
import {
  chatSuggestionsSurface,
  fetchChatSuggestions,
  withFirstQuestion,
} from "../chat-suggest-model.ts";
import type { ChatSuggestion } from "../chat-suggest-model.ts";
import { CAPTURE_KEY, isTypingTarget, SOURCES_KEY } from "../keys.ts";
import { FRAME_ADD_NOTE_LABEL } from "../frame-model.ts";
import { ADDABLE_KINDS, KIND_LABEL } from "../kinds.ts";
import { getSystem } from "../system-api.ts";
import { useSample } from "../sample.tsx";
import { StartRows } from "../start-rows.tsx";
import type { StartGo } from "../start-rows.tsx";
import { useShownLoading } from "../use-shown-loading.ts";
import { plainReason } from "../went-wrong.ts";
import { ChatSources } from "../chat-sources.tsx";
import { holdThing } from "../typed-words.ts";
import {
  CHAT_SOURCES_OPEN_LABEL,
  chatSources,
  citedIn,
  readSourcesClosed,
  writeSourcesClosed,
} from "../chat-sources-model.ts";

export { KIND_LABEL };
const KINDS = ADDABLE_KINDS.map((item) => ({ value: item.record, label: item.label }));
/** The very foot of the page: the last words then stand over the composer, not under it. */
/** What scrolls: the page itself, or the panel a conversation stands in beside another page. */
const scroller = (): HTMLElement => document.querySelector<HTMLElement>(".beside") ?? document.documentElement;
const toEnd = () => scroller().scrollTo({ top: scroller().scrollHeight });
const isAsked = (s: Said) => s.asked === true;
/** A question up to this long is set as a headline. */
const SHORT_QUESTION = 160;
/** How often an answer that is written without this screen is read again, and how long after a failed read. */
const FOLLOW_MS = 2_000;
const FOLLOW_AGAIN_MS = 4_000;
/** Said under an answer that goes on in AGNTI while this device cannot reach it. */
/** A line held open by a phone that slept can die without a word. After this long out of sight, the answer is asked for afresh. */
const ASLEEP_MS = 10_000;
const NOT_KEPT_HERE = "A note in this conversation was not kept. Press Retry on it first, or start a new conversation to leave it.";
const MAYBE_LOST = "The question may not have reached AGNTI.";
/** A second opinion that was not sent is let go of: its question stands over the first answer. */
const isUnsent = (s: Said) => s.also === undefined && (s.state === "failed" || (isAsked(s) && s.turnId === undefined && s.answer?.error != null));
const answerPlace = (key: number) => `answer-${key}`;
const OUT_OF_REACH = "Can't reach AGNTI just now. The answer goes on there, and shows here when you are back.";

export function Chat({ open = null, onOpened, showSources = false, onStart, onWeb, onAis, onKeep, notice = null, onNoticeGone, refreshKey = 0, beside }: {
  /** A conversation to open, asked for by an address. */
  open?: string | null;
  onOpened?: () => void;
  showSources?: boolean;
  /** Opens the shell's own sheet for one of the ways to put something in. */
  onStart?: (go: StartGo) => void;
  /** Opens a new job that takes a question to the web. Nothing is sent until the person starts it. */
  onWeb?: (question: string) => void;
  /** Opens the page of the owner's AIs. */
  onAis?: () => void;
  /** Opens the shell's own sheet for a note, with an answer's words in it. */
  onKeep?: (answer: CaptureAnswer) => void;
  /** What the shell has to say. While Chat is open it is said over the box, not on top of it. */
  notice?: ToastMessage | null;
  onNoticeGone?: () => void;
  /** Changes when something was kept or brought in, so an empty Chat asks the record again. */
  refreshKey?: number;
  /** It stands beside another page: the ways to its own page, and to put it away. */
  beside?: { onWhole: () => void; onClose: () => void };
} = {}) {
  const { said, conversationId, offWords, project, web: webOn = false, code: codeOn = false } = useSyncExternalStore(chatStore.subscribe, chatStore.get);
  const [text, setText] = useState(() => readChatBox().text);
  const [kind, setKind] = useState<Kind | null>(() => readChatBox().kind);
  /** The mail or event the question in the box is asked from, who the owner named for it, and why it came back. */
  const [picked, setPicked] = useState<PickedInBox | null>(() => readChatBox().picked ?? null);
  const [pickedNamed, setPickedNamed] = useState<string | null>(null);
  const [pickedFault, setPickedFault] = useState<string | null>(null);
  useEffect(() => { writeChatBox({ text, kind, picked }); }, [text, kind, picked]);
  const { added, faults, add, remove, clear, putBack } = useAddedFiles();
  useEffect(() => { holdThing("files", added.length > 0); return () => holdThing("files", false); }, [added.length]);
  const [opened, setOpened] = useState<OpenedFile | null>(null);
  /** The AI that looks on the web for the next question alone, when the one that answers cannot. */
  const [webNamed, setWebNamed] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [status, setStatus] = useState<ChatStatus | null>(null);
  const [statusTries, setStatusTries] = useState(0);
  const [modelReachable, setModelReachable] = useState<boolean | null>(null);
  const [undoing, setUndoing] = useState<number | null>(null);
  const [suggestions, setSuggestions] = useState<ChatSuggestion[] | null>(null);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [suggestFor, setSuggestFor] = useState<number | null>(null);
  const [suggestTries, setSuggestTries] = useState(0);
  const [sourcesClosed, setSourcesClosed] = useState(() => !showSources && readSourcesClosed());
  const [selectedSource, setSelectedSource] = useState<number | null>(null);
  const [choosing, setChoosing] = useState(false);
  /** Which projects have their code here, and who can work on it. */
  const [code, setCode] = useState<BuildingView | null>(null);
  const canBuild = code !== null && code.code.length > 0;
  /** The AI that reads the code for the next question alone, when the one that answers cannot. */
  const [codeNamed, setCodeNamed] = useState<string | null>(null);
  const [addingCode, setAddingCode] = useState(false);
  const [building, setBuilding] = useState<{ start: string; said: SaidBefore[] } | null>(null);
  const [history, setHistory] = useState(false);
  /** The question another AI is being chosen for. */
  const [another, setAnother] = useState<Said | null>(null);
  /** The answer whose question is made a standing job. */
  const [again, setAgain] = useState<{ chatId: string; turnId: number } | null>(null);
  /** The second opinion that was asked for last. It is read from its top, so the page does not run on past that. */
  const [second, setSecond] = useState<number | null>(null);
  const [outOfReach, setOutOfReach] = useState(false);
  const [followed, setFollowed] = useState(0);
  /** Who each question with files was first sent to, by its key. */
  const sentTo = useRef(new Map<number, string>());
  const sample = useSample();
  // Building is offered here once a project has its code in AGNTI. Until then it begins on Work.
  useEffect(() => {
    let live = true;
    void api.building().then((v) => { if (live) setCode(v); }).catch(() => { /* Then it is not offered. */ });
    return () => { live = false; };
  }, [statusTries]);
  const [, redraw] = useState(0);
  const keepingSaid = useRef(false);
  const desk = useDesk();
  const online = useOnline();
  const box = useRef<HTMLTextAreaElement>(null);
  const sourcesPanel = useRef<HTMLElement>(null);

  // The conversation as AGNTI keeps it. An answer this screen is receiving itself is left alone.
  const follow = useCallback(async () => {
    const { conversationId: id, said: here, partial } = chatStore.get();
    if (chatStore.controls.size > 0 || (!here.some(isAsked) && !partial)) return;
    try {
      const kept = await chatsApi.open(id);
      setOutOfReach(false);
      if (chatStore.get().conversationId !== id || chatStore.controls.size > 0) return;
      const now = mergeSaid(chatStore.get().said, kept.turns, chatStore.nextKey);
      // While it is being written, only the page is told: writing a long conversation to the device again and again makes a phone stutter.
      (now.some((s) => s.answer?.writing) ? chatStore.flow : chatStore.set)((snap) => ({ ...snap, said: now }));
    } catch (e) {
      // Deleted on another device: it goes from this one too.
      if (!(e instanceof NoSuchChat)) setOutOfReach(true);
      else if (chatStore.get().conversationId === id && here.some((s) => s.turnId !== undefined)) {
        // What was not kept or sent exists nowhere else, so it stays.
        // A question on its way when that was found out may never have arrived.
        const left = chatStore.get().said.map((s) => (isAsked(s) && s.turnId === undefined && s.answer?.writing
          ? { ...s, answer: { ...s.answer, writing: false, error: MAYBE_LOST } } : s)).filter((s) => isUnsent(s) || s.state === "sending");
        chatStore.show(crypto.randomUUID(), left, null);
      }
    }
  }, []);
  useEffect(() => {
    if (!online) return;
    void follow();
    let left = 0;
    const back = () => {
      if (document.visibilityState !== "visible") { left = Date.now(); return; }
      if (left > 0 && Date.now() - left >= ASLEEP_MS) {
        for (const [key, control] of [...chatStore.controls]) {
          chatStore.controls.delete(key);
          control.abort();
        }
      }
      void follow().finally(() => {
        // One that AGNTI does not know of will not be answered by waiting.
        if (chatStore.get().said.some((s) => s.answer?.writing && s.turnId === undefined && !chatStore.controls.has(s.key))) {
          chatStore.set((snap) => ({ ...snap, said: snap.said.map((s) => (s.answer?.writing && s.turnId === undefined && !chatStore.controls.has(s.key)
            ? { ...s, answer: { ...s.answer, writing: false, error: MAYBE_LOST } } : s)) }));
        }
        setFollowed((n) => n + 1);
      });
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [online, follow]);
  const waitsFor = said.find((s) => s.answer?.writing && s.turnId !== undefined && !chatStore.controls.has(s.key))?.turnId;
  useEffect(() => {
    if (waitsFor === undefined || !online) return;
    const timer = setTimeout(() => void follow().finally(() => setFollowed((n) => n + 1)), outOfReach ? FOLLOW_AGAIN_MS : FOLLOW_MS);
    return () => clearTimeout(timer);
  }, [waitsFor, online, followed, outOfReach, follow]);

  // The page goes along with the words that come until the question is at the top. There it stays: an answer is read from its start.
  const atEnd = useRef(true);
  useEffect(() => {
    let last = scroller().scrollTop;
    const look = () => {
      const page = scroller();
      // Words arriving only ever push the end away; it is going up that means somebody is reading.
      if (page.scrollHeight - page.scrollTop - page.clientHeight < 160) atEnd.current = true;
      else if (page.scrollTop < last) atEnd.current = false;
      last = page.scrollTop;
    };
    // A panel tells of its own scrolling, and the window of the page's.
    const from: HTMLElement | Window = scroller() === document.documentElement ? window : scroller();
    from.addEventListener("scroll", look, { passive: true });
    return () => from.removeEventListener("scroll", look);
  }, []);

  const shownIn = useRef<string | null>(null);
  const newest = said.find((s) => s.key === second) ?? said[said.length - 1];
  const toNewest = () => {
    const asked = newest === undefined ? null : document.getElementById(newest.key === second ? answerPlace(newest.key) : `said-${newest.key}`);
    // Under a long question, pasted pages for instance, what is read is the answer.
    const place = newest !== undefined && newest.key !== second && newest.text.length > SHORT_QUESTION ? asked?.querySelector(".chat-answer") ?? asked : asked;
    if (place === null) { toEnd(); return; }
    const page = scroller();
    const under = document.querySelector(".chat-bar")?.getBoundingClientRect().bottom ?? 0;
    const top = Math.min(page.scrollHeight - page.clientHeight, page.scrollTop + place.getBoundingClientRect().top - under - 16);
    // Only ever down: a reader who went on by himself is not taken back. Another conversation begins anew.
    if (top > page.scrollTop || shownIn.current !== conversationId) page.scrollTo({ top: Math.max(0, top) });
    shownIn.current = conversationId;
  };
  const newestAnswer = newest?.answer;
  useEffect(() => {
    atEnd.current = true;
    toNewest();
  }, [conversationId, said.length, newest?.key]);
  // The button that was pressed is gone, so the focus goes to what it asked for.
  useEffect(() => { if (second !== null) document.getElementById(answerPlace(second))?.focus({ preventScroll: true }); }, [second]);
  useEffect(() => {
    if (atEnd.current) toNewest();
  }, [
    newestAnswer?.text.length,
    newestAnswer?.writing,
    newestAnswer?.error,
    newestAnswer?.sources.length,
    newestAnswer?.used.length,
  ]);
  // Check once, when the screen opens, whether chat is on; notes are kept either way.
  useEffect(() => {
    if (!online) return;
    let live = true;
    setStatus(null);
    void fetchChatStatus().then((next) => {
      if (live) setStatus(next);
    });
    return () => { live = false; };
  }, [statusTries, online]);
  // A model can be named and still not be running; the system status says whether it answers its check.
  useEffect(() => {
    // That check is of the local model. When another AI answers, it says nothing about Chat.
    if (!online || status === null || status.on !== true || status.ai !== undefined) {
      setModelReachable(null);
      return;
    }
    let live = true;
    setModelReachable(null);
    void getSystem().then((reply) => {
      if (live) setModelReachable(reply.status.chatModel.reachable);
    }).catch(() => {
      if (live) setModelReachable(null);
    });
    return () => { live = false; };
  }, [online, status]);
  // No network button stays offered while the device is offline.
  useEffect(() => {
    if (!online) setToast(null);
  }, [online]);
  // An empty Chat asks the record for questions to offer, narrowed to its chosen project, without using a model.
  const projectForSuggestions = project?.id ?? null;
  useEffect(() => {
    if (!online || said.length > 0) return;
    let live = true;
    setSuggestions(null);
    setSuggestError(null);
    setSuggestFor(projectForSuggestions);
    void fetchChatSuggestions(projectForSuggestions).then((reply) => {
      if (!live) return;
      if (reply.kind === "ready") {
        setSuggestions(projectForSuggestions === null ? withFirstQuestion(reply.suggestions) : reply.suggestions);
      } else {
        setSuggestions([]);
        setSuggestError(reply.reason);
      }
    });
    return () => { live = false; };
  }, [online, said.length, suggestTries, projectForSuggestions, refreshKey]);
  // Re-draw once when the next Undo window closes; no ticking clock.
  useEffect(() => {
    const open = said.filter((s) => s.state === "kept" && s.undoUntil && s.undoUntil > Date.now());
    if (open.length === 0) return;
    const next = Math.min(...open.map((s) => s.undoUntil!)) - Date.now();
    const t = setTimeout(() => redraw((n) => n + 1), next + 50);
    return () => clearTimeout(t);
  }, [said]);
  const noticeGone = useRef(onNoticeGone);
  noticeGone.current = onNoticeGone;
  // The same one on every drawing: a toast starts its time again when it is given another.
  const toastGone = useCallback(() => { setToast(null); noticeGone.current?.(); }, []);
  // The newest word is the one that is shown.
  useEffect(() => { if (notice !== null) setToast(null); }, [notice]);
  const checkedSurface = chatSurface({ online, status, said, offWords });
  // Never show questions fetched for another project while the new ones load.
  const currentSuggestions = suggestFor === projectForSuggestions ? suggestions : null;
  const currentSuggestError = suggestFor === projectForSuggestions ? suggestError : null;
  const checkedSuggestions = chatSuggestionsSurface({
    online,
    loading: currentSuggestions === null && currentSuggestError === null,
    error: currentSuggestError,
    suggestions: currentSuggestions,
  });
  const loading = checkedSurface.kind === "loading"
    || (checkedSurface.kind === "empty" && checkedSuggestions.kind === "loading");
  const shownLoading = useShownLoading(loading);
  // Once loading ends, keep the skeleton up for the rest of the hold; errors and offline show at once.
  const holding = shownLoading && !loading && checkedSuggestions.kind !== "error"
    && (checkedSurface.kind === "empty" || checkedSurface.kind === "one" || checkedSurface.kind === "many");
  const surface = holding && checkedSurface.kind === "empty"
    ? { ...checkedSurface, line: null }
    : holding
      ? chatSurface({ online, status: null, said, offWords })
      : checkedSurface;
  const suggestionSurface = holding
    ? chatSuggestionsSurface({ online, loading: true, error: null, suggestions: null })
    : checkedSuggestions;
  // The words are only on the screen once Chat has been checked.
  // And a sheet that closes gives the focus back to its button at the top, which would take the page there.
  useEffect(() => { if (atEnd.current) toNewest(); }, [surface.kind, history, choosing]);
  const retrySuggestions = () => setSuggestTries((n) => n + 1);
  const recordState = suggestionSurface.kind === "empty"
    ? "empty"
    : suggestionSurface.kind === "one" || suggestionSurface.kind === "many" ? "items" : "unknown";
  // Questions about the notes are no use to an AI that cannot see them.
  const blind = status !== null && status.on === true && status.ai !== undefined && !status.ai.notes ? status.ai.name : null;
  const guide = chatGuide({ online, status, modelReachable, record: recordState });
  const noModel = guide.model !== null;
  const offlineWhy = surface.kind === "offline" ? surface.why : undefined;
  const look = webLook(status, webNamed);
  const webHere = look.kind === "ready" || look.kind === "offer";
  const codeBeside = codeLook(status, code, project, codeNamed);
  const codeHere = codeAis(status, code).length > 0;
  const { look: pickedBy, again: askPicked } = usePicked(picked, status, pickedNamed, online);
  /** Chat as it is for the AI that gets the next question. */
  const asks = pickedBy?.kind === "ready" ? statusOf(status, pickedBy.by.id) : status;
  // A note is kept and goes nowhere, and files never go to the web.
  const web = webOn && kind === null && added.length === 0 && picked === null;
  const reads = codeOn && kind === null && added.length === 0 && picked === null;
  const limit = web && look.kind === "ready" && look.by.limit !== undefined ? look.by.limit : reads && codeBeside.kind === "ready" && codeBeside.by.limit !== undefined ? codeBeside.by.limit : asks !== null && asks.on === true ? asks.limit ?? CHAT_ASK_LIMIT : CHAT_ASK_LIMIT;
  const filesLine = filesWhy(text, added, asks);
  // Whether the local model runs says nothing about an AI that was named for the web.
  const sendWhy = chatSendWhy(online, text, kind, noModel && !(web && look.kind === "ready") && !(reads && codeBeside.kind === "ready") && (kind !== null || pickedBy?.kind !== "ready"), guide.model?.why, limit) ?? (picked !== null && pickedBy !== null && kind === null && online ? pickedWhy(picked, pickedBy) : null) ?? filesLine ?? (web && online ? webWhy(look) : null) ?? (reads && online ? codeWhy(codeBeside) : null);
  const addFiles = (files: File[]) => {
    if (files.length === 0) return;
    // A note is kept as words alone, so what has files is a question.
    setKind(null);
    void add(files);
    box.current?.focus();
  };
  const over = useDrop(online, addFiles);
  const tooLong = kind === null && status !== null && status.on === true ? chatTooLongLine(text, limit, asks?.on === true && asks.ai === undefined && !web && !reads) : null;
  const turnsInView = surface.kind === "one" || surface.kind === "many"
    || surface.kind === "offline" || surface.kind === "error" ? surface.said : [];
  const sources = chatSources(turnsInView);
  // Beside the conversations the sources have room only on the widest screens. Elsewhere they are listed under their answer.
  const canShowSources = desk && beside === undefined && sources.rows.length > 0;
  const sourcesOpen = canShowSources && !sourcesClosed;

  // `s` moves focus to the sources on a desk, once the panel is drawn.
  useEffect(() => {
    if (!sourcesOpen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat) return;
      if (isTypingTarget(e.target)) return;
      if (document.querySelector("dialog[open]")) return;
      if (e.key.toLowerCase() !== SOURCES_KEY) return;
      e.preventDefault();
      sourcesPanel.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sourcesOpen]);

  const closeSources = () => {
    setSourcesClosed(true);
    writeSourcesClosed(true);
  };
  const reopenSources = () => {
    setSourcesClosed(false);
    writeSourcesClosed(false);
  };
  const patch = (key: number, p: Partial<Said>) => chatStore.set((snap) => ({
    ...snap,
    said: snap.said.map((s) => (s.key === key ? { ...s, ...p } : s)),
  }));
  const patchAnswer = (key: number, p: Partial<Reply>) => chatStore.set((snap) => ({
    ...snap,
    said: snap.said.map((s) => (s.key === key && s.answer ? { ...s, answer: { ...s.answer, ...p } } : s)),
  }));
  const updateAnswer = (key: number, fn: (a: Reply) => Reply, change: typeof chatStore.set = chatStore.set) => change((snap) => ({
    ...snap,
    said: snap.said.map((s) => (s.key === key && s.answer ? { ...s, answer: fn(s.answer) } : s)),
  }));

  const retryStatus = () => {
    setStatus(null);
    setStatusTries((n) => n + 1);
  };

  const undo = async (key: number, id: number): Promise<boolean> => {
    setUndoing(key);
    try {
      await api.undo(id);
      patch(key, { state: "undone" });
      return true;
    } catch (err) {
      if (!(typeof navigator !== "undefined" && navigator.onLine === false)) {
        setToast({
          id: key,
          text: `Not taken back. ${(err as Error).message}`,
          error: true,
          onRetry: () => { setToast(null); void undo(key, id); },
        });
      }
      return false;
    } finally {
      setUndoing(null);
    }
  };

  const send = async (words: string, k: Kind, key: number): Promise<void> => {
    const project = chatStore.get().project;
    try {
      const r = await keepRecord(words, k, project?.id ?? null);
      patch(key, { state: "kept", item: r.item, undoUntil: Date.parse(r.undoUntil) });
      setToast({
        id: key,
        text: chatKeptLine(KIND_LABEL[k], project?.name),
        onUndo: async () => { if (!(await undo(key, r.item.id))) throw new Error("Not taken back"); },
      });
    } catch (err) {
      patch(key, { state: "failed" });
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      const message = (err as Error).message;
      if (isNoSuchProject("refused", message)) {
        chatStore.set((snap) => ({ ...snap, project: null }));
        setText(words);
        box.current?.focus();
      }
      setToast({
        id: key,
        text: `Not kept. ${plainReason(message)}`,
        error: true,
        onRetry: () => { setToast(null); patch(key, { state: "sending" }); void send(words, k, key); },
      });
    }
  };

  /** What the owner told it, kept as a note of his own: in the project of this conversation, or the one the words name. */
  const keepSaid = async (s: Said, { text, kind: k }: { text: string; kind: Kind }): Promise<void> => {
    if (s.turnId === undefined || keepingSaid.current) return;
    keepingSaid.current = true;
    const { turnId } = s;
    try {
      const to = chatStore.get().project ?? projectSaid(await api.projects().then((r) => r.projects).catch(() => []), s.text);
      const r = await keepRecord(text, k, to?.id ?? null);
      rememberKeptSaid(turnId, true);
      setToast({ id: s.key, text: chatKeptLine(KIND_LABEL[k], to?.name), onUndo: async () => { await api.undo(r.item.id); rememberKeptSaid(turnId, false); redraw((n) => n + 1); } });
    } catch (err) {
      setToast({ id: s.key, text: `Not kept. ${plainReason((err as Error).message)}`, error: true, onRetry: () => { setToast(null); void keepSaid(s, { text, kind: k }); } });
    } finally { keepingSaid.current = false; }
  };

  const ask = async (key: number, question: string) => {
    const projectId = chatStore.get().project?.id;
    const turn = chatStore.get().said.find((s) => s.key === key);
    const also = turn?.also;
    if (also !== undefined) {
      await receive(key, question, turn, (event, signal) => askAnother(conversationId, also.first, also.to, event, signal, turn?.turnId));
      return;
    }
    const instead = turn?.turnId;
    const files = chatStore.held.get(key);
    const chosen = statusOf(status, turn?.picked?.to?.id);
    const answers = chosen !== null && chosen.on === true ? chosen : null;
    if (turn?.files !== undefined && answers?.id !== undefined) {
      // After another screen it is known from the answer.
      const by = turn.answer?.by;
      const first = sentTo.current.get(key) ?? (instead === undefined ? undefined : by === undefined ? "local" : by.id);
      sentTo.current.set(key, answers.id);
      // Files offered to one AI go to another only after that was said.
      if (first !== answers.id && (first !== undefined || instead !== undefined)) {
        patchAnswer(key, { writing: false, error: otherAiLine(answers.ai?.name ?? null) });
        return;
      }
    }
    // What AGNTI has of the question, it asks again with. What never got there is sent from here, if it is still here.
    if (instead === undefined && turn?.files !== undefined && files === undefined) {
      patchAnswer(key, { writing: false, error: FILES_GONE });
      return;
    }
    const on = turn?.web === undefined ? undefined : webAgain(status, turn.web);
    if (on === null) {
      patchAnswer(key, { writing: false, error: webGone(turn!.web!.name) });
      return;
    }
    if (on !== undefined) patch(key, { web: on });
    const reader = turn?.code === undefined ? undefined : codeAgain(status, code, turn.code);
    if (reader === null) {
      patchAnswer(key, { writing: false, error: codeGone(turn!.code!.name) });
      return;
    }
    await receive(key, question, turn, (event, signal) => askChat(question, conversationId, event, signal, projectId, instead, files ?? turn?.files?.length, on?.id ?? reader?.id ?? turn?.picked?.to?.id ?? answers?.id, on !== undefined, turn?.picked, reader !== undefined));
  };

  /** Shows an answer as it comes, from the moment it is asked for. */
  const receive = async (key: number, question: string, turn: Said | undefined, from: (event: (e: ChatEvent) => void, signal: AbortSignal) => Promise<void>) => {
    chatStore.controls.get(key)?.abort();
    const control = new AbortController();
    chatStore.controls.set(key, control);
    let kept = false;
    updateAnswer(key, (a) => ({ ...a, text: "", sources: [], used: [], writing: true, error: null, by: turn?.also === undefined ? undefined : a.by, unseen: undefined, told: undefined, less: undefined, waitsOn: undefined, over: undefined }));
    await from((e) => {
      if (chatStore.controls.get(key) !== control) return;
      if (e.type === "turn") {
        kept = true;
        patch(key, { turnId: e.id });
        patchAnswer(key, { ...(e.unseen ? { unseen: true } : {}), ...(e.told === undefined ? {} : { told: e.told }), ...(e.less === undefined ? {} : { less: e.less }) });
      } else if (e.type === "over") {
        // What the first one wrote before its limit goes, and the next one begins afresh.
        updateAnswer(key, (a) => ({ ...a, text: "", sources: [], used: [], by: undefined, unseen: undefined, told: undefined, over: a.over ?? e.from }));
      } else if (e.type === "by") {
        patchAnswer(key, { by: { name: e.name, notes: e.notes, ...(e.id === undefined ? {} : { id: e.id }) } });
      } else if (e.type === "sources") {
        patchAnswer(key, { sources: e.sources.map(toAnswerSource) });
      } else if (e.type === "delta") {
        updateAnswer(key, (a) => ({ ...a, text: a.text + e.text }), chatStore.flow);
      } else if (e.type === "done") {
        patchAnswer(key, { used: e.used, writing: false });
        // AGNTI has them now, and gives them back when they are looked at.
        chatStore.held.delete(key);
      } else if (e.type === "error") {
        if (e.kind === "off") {
          chatStore.set((snap) => ({ ...snap, offWords: snap.offWords ?? e.message }));
          patch(key, { answer: undefined });
        } else if (e.kind === "lost" && kept) {
          // The line broke, not the answer: it is followed from here until it is done.
          chatStore.controls.delete(key);
          setFollowed((n) => n + 1);
        } else {
          if (isNoSuchProject(e.kind, e.message)) {
            chatStore.set((snap) => ({ ...snap, project: null }));
            if (turn?.files === undefined) setText(question);
            box.current?.focus();
          }
          // Nothing was asked: what it was asked from is gone, or its AI may not see it. The owner's words go back in the box.
          if (e.kind === "changed" && turn?.picked !== undefined && turn.also === undefined && turn.turnId === undefined) {
            chatStore.controls.delete(key);
            backInBox(turn);
            setPickedFault(plainReason(e.message));
            setStatusTries((n) => n + 1);
            return;
          }
          if (e.kind === "changed" && turn?.also !== undefined) void follow().then(() => fetchChatStatus()).then((next) => { if (next.on === true) setStatus(next); });
          else if (e.kind === "changed") void fetchChatStatus().then((next) => { if (next.on === true) { sentTo.current.set(key, next.id ?? ""); setStatus(next); } });
          patchAnswer(key, { writing: false, error: plainReason(e.message), ...(e.other !== undefined && e.other !== conversationId ? { waitsOn: e.other } : {}) });
        }
      }
    }, control.signal);
    if (chatStore.controls.get(key) === control) {
      chatStore.controls.delete(key);
      // The end never came: AGNTI is asked how the answer stands.
      if (kept && chatStore.get().said.find((s) => s.key === key)?.answer?.writing) setFollowed((n) => n + 1);
      else patchAnswer(key, { writing: false });
    }
  };

  const stop = (key: number) => {
    // Closing the line is not enough: AGNTI finishes an answer nobody is waiting for.
    void chatsApi.stop(chatStore.get().conversationId).catch(() => setToast({ id: key, text: "Not stopped: AGNTI can't be reached", error: true, onRetry: () => { setToast(null); stop(key); } }));
    chatStore.controls.get(key)?.abort();
    chatStore.controls.delete(key);
    // The numbers in what was written so far keep their notes: the list of them only comes with a whole answer.
    updateAnswer(key, (a) => ({ ...a, writing: false, used: a.used.length > 0 ? a.used : citedIn(a.text, a.sources), error: a.text.trim() === "" ? STOPPED : null }));
  };

  /** A question whose line broke before its number came may be there already, and answered. Only if it is not is it asked again. */
  const retry = async (key: number, question: string) => {
    const place = chatStore.get().conversationId;
    const mine = () => (chatStore.get().conversationId === place ? chatStore.get().said.find((s) => s.key === key) : undefined);
    if (mine()?.turnId === undefined) {
      patchAnswer(key, { writing: true, error: null });
      await follow();
      const now = mine();
      if (now === undefined || now.answer?.writing === false && now.answer.error === null) return;
      // Stop was pressed meanwhile.
      if (now.answer?.error === STOPPED) return;
      if (now.turnId !== undefined && now.answer?.writing) return;
    }
    await ask(key, question);
  };

  /** Ends the answer in the other conversation, and asks this once there is room. */
  const askInstead = async (key: number, question: string, other: string) => {
    const place = chatStore.get().conversationId;
    patchAnswer(key, { writing: true, error: null, waitsOn: undefined });
    await chatsApi.stop(other).catch(() => {});
    await new Promise((done) => setTimeout(done, 300));
    // Meanwhile this conversation may have been left, or Stop pressed.
    if (chatStore.get().conversationId !== place || !chatStore.get().said.find((s) => s.key === key)?.answer?.writing) return;
    await ask(key, question);
  };

  /** What went with these questions goes back in the box, and what cannot is named. */
  const filesBack = (questions: Said[]) => {
    const withFiles = questions.filter((s) => s.files !== undefined);
    if (withFiles.length === 0) return;
    // A note takes no files: the button would keep the words and leave the files.
    setKind(null);
    putBack(withFiles.flatMap((s) => chatStore.held.get(s.key) ?? []), withFiles.flatMap((s) => (chatStore.held.has(s.key) ? [] : s.files!.map((f) => f.name))));
  };
  const addToBox = (words: string) => setText((had) => (had.includes(words) ? had : had.trim() === "" ? words : `${had}\n\n${words}`));
  const setWeb = (on: boolean) => {
    setWebNamed(null);
    chatStore.set(({ web: _, code: _code, ...snap }) => (on ? { ...snap, web: true } : snap));
  };
  const setReads = (on: boolean) => {
    setCodeNamed(null);
    chatStore.set(({ web: _, code: _code, ...snap }) => (on ? { ...snap, code: true, project: projectOfCode(code, snap.project) } : snap));
  };
  /** The same question for the code: put in the box with the switch on, so that who gets it is said before it goes. */
  const askTheCode = (question: string) => {
    setKind(null);
    addToBox(question);
    setReads(true);
    box.current?.focus();
  };
  /** The same question for the web: put in the box with the switch on, so that who gets it is said before it goes. */
  const askTheWeb = (question: string) => {
    setKind(null);
    addToBox(question);
    setWeb(true);
    box.current?.focus();
  };
  const pickAgain = (s: Said | undefined) => { if (s?.picked !== undefined) setPicked((had) => had ?? { kind: s.picked!.kind, id: s.picked!.id, words: s.text }); };
  const backInBox = (s: Said) => {
    if (s.picked !== undefined) setKind(null);
    pickAgain(s);
    addToBox(s.text);
    filesBack([s]);
    if (s.turnId === undefined) chatStore.set((snap) => ({ ...snap, said: snap.said.filter((x) => x.key !== s.key) }));
    box.current?.focus();
  };

  const openChat = async (id: string) => {
    const chat = await chatsApi.open(id);
    const now = chatStore.get();
    if (id !== now.conversationId) {
      if (now.said.some((s) => s.state === "failed")) throw new Error(NOT_KEPT_HERE);
      // Questions that never got an answer go back in the box rather than away, after what is there.
      const left = now.said.filter(isUnsent);
      const unsent = left.map((s) => s.text);
      filesBack(left);
      pickAgain(left.findLast((s) => s.picked !== undefined));
      if (unsent.length > 0) setText((words) => [...(words.trim() === "" ? [] : [words]), ...unsent.filter((t) => !words.includes(t))].join("\n\n"));
    }
    setToast(null);
    chatStore.show(id, mergeSaid(id === now.conversationId ? now.said : [], chat.turns, chatStore.nextKey), chat.turns.at(-1)?.project ?? null);
  };

  useEffect(() => {
    if (open === null || !online) return;
    void openChat(open).catch((e: unknown) => setToast({ id: Date.now(), text: e instanceof NoSuchChat ? "That conversation is not there any more." : e instanceof Error ? e.message : "It could not be opened.", error: true })).finally(() => onOpened?.());
  }, [open, online]);

  const newConversation = () => {
    setToast(null);
    chatStore.newConversation();
  };

  const clearProject = () => {
    chatStore.set((snap) => ({ ...snap, project: null }));
    box.current?.focus();
  };

  const askWholeRecord = (question: string) => {
    chatStore.set((snap) => ({ ...snap, project: null }));
    setText(question);
    box.current?.focus();
  };

  const openCapture = () => {
    // Open the same Add a note sheet as the app's own control.
    const control = document.querySelector<HTMLButtonElement>(`button[aria-label="${FRAME_ADD_NOTE_LABEL}"]`);
    if (control) control.click();
    else window.dispatchEvent(new KeyboardEvent("keydown", { key: CAPTURE_KEY, bubbles: true }));
  };

  const sendWords = (words: string, chosen: Kind | null, files: ChatFile[] = [], on?: WebAi, from?: PickedSaid, reader?: CodeAi) => {
    if (!words || !online) return;
    const key = chatStore.nextKey();
    // Asked words stay in the conversation without being kept; the store keeps a placeholder kind.
    const next: Said = chosen
      ? { key, text: words, kind: chosen, state: "sending" }
      : { key, text: words, kind: "note", state: "kept", asked: true, askedInProject: chatStore.get().project !== null,
        ...(files.length === 0 ? {} : { files: files.map((f, i) => ({ n: i + 1, name: fileName(f.name), picture: isPicture(f) })) }), ...(on === undefined ? {} : { web: { id: on.id, name: on.name } }), ...(reader === undefined ? {} : { code: { id: reader.id, name: reader.name } }), ...(from === undefined ? {} : { picked: from }), answer: { text: "", sources: [], used: [], writing: true, error: null } };
    if (files.length > 0) chatStore.held.set(key, files);
    setSecond(null);
    // Shown at once (rule 10); the server's answer follows.
    chatStore.set((s) => ({ ...s, said: [...s.said, next] }));
    if (chosen) void send(words, chosen, key);
    else void ask(key, words);
  };

  /** The same question for another AI. Its answer stands under the ones that are there. */
  const askAlso = (first: Said, ai: OtherAi) => {
    setAnother(null);
    if (!online || first.turnId === undefined) return;
    const key = chatStore.nextKey();
    const next: Said = {
      key, text: first.text, kind: "note", state: "kept", asked: true, ...(first.askedInProject === undefined ? {} : { askedInProject: first.askedInProject }), ...(first.files === undefined ? {} : { files: first.files }), ...(first.picked === undefined ? {} : { picked: { kind: first.picked.kind, id: first.picked.id } }),
      ...(first.web === undefined ? {} : { web: { id: ai.id, name: ai.name } }), ...(first.code === undefined ? {} : { code: { id: ai.id, name: ai.name } }), also: { first: first.turnId, to: ai.id, name: ai.name },
      answer: { text: "", sources: [], used: [], writing: true, error: null, ...(isLocal(ai.id) ? {} : { by: { name: ai.name, notes: ai.notes && first.web === undefined, id: ai.id } }) },
    };
    chatStore.set((snap) => {
      const last = answersTo(snap.said, first).at(-1)!.key;
      return { ...snap, said: snap.said.flatMap((s) => (s.key === last ? [s, next] : [s])) };
    });
    setSecond(key);
    void ask(key, first.text);
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const words = text.trim();
    if (!words || !online) return;
    if (sendWhy !== null) return;
    setText("");
    setKind(null);
    setWebNamed(null);
    setCodeNamed(null);
    const files = added.flatMap((a) => (a.file === null ? [] : [a.file]));
    clear();
    setPicked(null);
    setPickedNamed(null);
    setPickedFault(null);
    sendWords(words, kind, files, web && look.kind === "ready" ? look.by : undefined, picked !== null && pickedBy?.kind === "ready" ? { kind: picked.kind, id: picked.id, to: pickedBy.by } : undefined, reads && codeBeside.kind === "ready" ? codeBeside.by : undefined);
  };

  // Typed in the find box, and asked here without another press. Where nobody can answer it waits in the box.
  const question = useSyncExternalStore(onQuestion, waitingQuestion);
  useEffect(() => {
    if (question === null || status === null || !online) return;
    const words = takeQuestion();
    if (words === null) return;
    if (noModel || status.on !== true) { setKind(null); addToBox(words); box.current?.focus(); } else sendWords(words, null);
  }, [question, status, online, noModel]);

  const pickSuggestion = (words: string) => {
    if (!words || !online || noModel) return;
    setText(words);
    setKind(null);
    sendWords(words, null);
    setText("");
  };

  const writingTurn = [...said].reverse().find((s) => s.answer?.writing);
  const composerActions = (
    <>
      {writingTurn && (
        // The box opens up when it takes the focus. A press that gave it that would find the button gone from under it.
        <span className="inline-flex" onMouseDown={(e) => e.preventDefault()}><Button look="quiet" onClick={() => stop(writingTurn.key)}>Stop</Button></span>
      )}
      <SendButton label={kind ? "Keep" : "Ask"} why={sendWhy} offline={!online} />
    </>
  );

  const answerOf = (s: Said, all: Said[], newest: boolean) => {
    if (s.answer === undefined) return null;
    const { answer } = s;
    const first = all[0]!;
    // An AI that was shown no notes has no source numbers: what stands in brackets in its answer is its own.
    const plain = answer.by?.notes === false;
    const numbered = plain ? undefined : sources.answers.get(s.key);
    const name = (a: Said) => a.web?.name ?? a.also?.name ?? a.answer?.by?.name ?? LOCAL_AI_NAME;
    const unseen = answer.unseen ? "Not shown what came before" : null;
    const others = online && !all.some((a) => a.answer?.writing) ? othersFor(status !== null && status.on === true ? status.ais ?? [] : [], all) : [];
    // It is asked for under the last answer that came.
    const last = all.findLast((a) => a.answer !== undefined && a.answer.error === null && a.answer.text.trim() !== "");
    const { turnId } = s;
    // Only under the newest: what was told long ago is not asked about on every visit.
    const told = online && newest && s === first && s === last && turnId !== undefined && s.web === undefined && s.code === undefined && s.files === undefined && s.picked === undefined && !conversationId.startsWith("standing-") && !isKeptSaid(turnId) ? toldToKeep(s.text) : null;
    return (
      <div className="mt-4 w-full min-w-0">
        {all.length > 1 ? (
          <WhoWrote name={name(s)} line={s.web ? webHow(s.askedInProject === true) : s.code ? codeHow(!plain) : notesHow(!plain)}
            note={[lessLine(name(first), answer.less ?? []), unseen === null ? null : `${unseen}.`].filter((w) => w !== null).join(" ") || null} />
        ) : (s.web || s.code || answer.by || unseen || answer.over !== undefined) && (
          <p className="mb-2 break-words text-sm text-text-tertiary">
            {s.web ? webBy(s.web.name, s.askedInProject === true) : s.code ? codeBy(s.code.name, answer.by?.notes === true) : answer.by ? writtenBy(answer.by) : LOCAL_AI_NAME}{unseen !== null && `. ${unseen}`}{answer.over !== undefined && `. ${overLine(answer.over)}`}
          </p>
        )}
        {answer.error !== null && !answer.writing && all.some((a) => a !== s && a.answer !== undefined && a.answer.error === null && a.answer.text.trim() !== "")
          ? <p className="break-words text-md text-text-secondary">{answer.error}</p>
          // The owner stopped it. Nothing went wrong.
          : answer.error === STOPPED && !answer.writing ? <div className="flex flex-col items-start gap-3"><p role="status" className="text-md text-text-secondary">{STOPPED}</p><Button look="secondary" disabled={!online} onClick={() => void retry(s.key, s.text)}>Ask it again</Button></div> : <Answer
          text={numbered?.text ?? answer.text}
          sources={numbered?.sources ?? answer.sources}
          used={numbered?.used ?? answer.used}
          writing={answer.writing}
          error={answer.error}
          onRetry={() => void retry(s.key, s.text)}
          onCite={(cite) => {
            if (!sourcesOpen) return;
            const id = sources.rows.find((row) => row.n === cite)?.id ?? null;
            if (id !== null) setSelectedSource(id);
          }}
          about={s.text}
          links
          numbers={!plain}
          by={answer.by?.name ?? s.web?.name ?? "the local AI"}
          web={s.web !== undefined}
          code={s.code !== undefined}
          listed={!sourcesOpen}
        />}
        {(s.files !== undefined || s.web !== undefined || s.code !== undefined || s.picked !== undefined) && s.also === undefined && answer.error !== null && !answer.writing && (
          <div className="mt-2"><Button look="quiet" onClick={() => backInBox(s)}>{PUT_BACK_LABEL}</Button></div>
        )}
        {answer.error !== null && !answer.writing && s === all.at(-1) && s.key === said.at(-1)?.key && others.length > 0 && (
          <div className="mt-2"><Button look={limitSaid(answer.error) ? "primary" : "secondary"} onClick={() => { const one = onlyOne(others); if (one !== null && first.files === undefined && first.picked === undefined) askAlso(first, one); else setAnother(first); }}>{insteadLabel(others)}</Button></div>
        )}
        {s.also !== undefined && turnId === undefined && answer.error !== null && !answer.writing && (
          <div className="mt-2"><Button look="quiet" onClick={() => chatStore.set((snap) => ({ ...snap, said: snap.said.filter((x) => x.key !== s.key) }))}>Leave it</Button></div>
        )}
        {answer.waitsOn !== undefined && !answer.writing && online && (
          <div className="mt-2"><Button look="secondary" onClick={() => void askInstead(s.key, s.text, answer.waitsOn!)}>Stop that one and ask this</Button></div>
        )}
        {outOfReach && online && answer.writing && !chatStore.controls.has(s.key) && (
          <p role="status" className="mt-2 break-words text-sm text-text-secondary">{OUT_OF_REACH}</p>
        )}
        {answerActionsShown(online, answer) && (
          <AnswerActions
            text={numbered?.text ?? answer.text}
            sources={numbered?.sources ?? answer.sources}
            used={numbered?.used ?? answer.used}
            about={s.text}
            draft={s.picked?.kind === "mail" ? draftIn(answer.text) : null}
            onKeep={!onKeep || !online || turnId === undefined ? undefined : () => onKeep({
              conversationId, turnId, words: noteWords(answer.text, plain ? 0 : answer.sources.reduce((max, x) => Math.max(max, x.n), 0)), by: isLocal(s.also?.to ?? answer.by?.id ?? "local") && !answer.by ? "The local AI" : name(s),
              project, closed: s.closed === true, told: answer.told ?? [],
            })}
            onKeepSaid={told === null ? undefined : () => void keepSaid(s, told)}
            another={others.length === 0 || s !== last ? undefined : { label: anotherLabel(others, first.files !== undefined || first.picked !== undefined), newest, onPress: () => (others.length === 1 && first.files === undefined && first.picked === undefined ? askAlso(first, others[0]!) : setAnother(first)) }}
            // Asked again by itself it would have no mail and no event beside it.
            again={!online || turnId === undefined || s.picked !== undefined || s.code !== undefined ? undefined : { inWords: s.web !== undefined && s === last && newest && !conversationId.startsWith("standing-"), onPress: () => setAgain({ chatId: conversationId, turnId }) }}
            onWeb={!online || s.files !== undefined || s.web !== undefined || s.code !== undefined || s.picked !== undefined ? undefined : webHere ? () => askTheWeb(s.text) : onWeb && (() => onWeb(s.text))}
            onCode={!online || !canBuild || !codeHere || s.files !== undefined || s.web !== undefined || s.code !== undefined || s.picked !== undefined ? undefined : () => askTheCode(s.text)}
            buildNext={s.code !== undefined && s === last && newest}
            onBuild={canBuild && online && s.files === undefined && s.picked === undefined ? () => setBuilding({ start: s.code === undefined ? s.text : "", said: saidBefore(said, LOCAL_AI_NAME, s.key) }) : undefined}
          />
        )}
        {chatWholeRecordOfferShown({ askedInProject: s.askedInProject === true && s.files === undefined && s.web === undefined && s.code === undefined && s.picked === undefined && all.length === 1, answer }) && (
          <div className="mt-1">
            <Button look="quiet" onClick={() => askWholeRecord(s.text)}>{CHAT_WHOLE_RECORD_LABEL}</Button>
          </div>
        )}
      </div>
    );
  };

  const turnList = (items: Said[]) => {
    const heads = new Set(items.map((s) => s.turnId));
    // A second opinion stands in the place of its question, and by itself only when that one is not on this device.
    const questions = items.filter((s) => s.also === undefined || !heads.has(s.also.first));
    const lastAsked = questions.findLast(isAsked)?.key;
    return (
    <ol className="flex flex-col gap-12" aria-label="What you said">
      {questions.map((s) => {
        const asked = isAsked(s);
        const open = s.state === "kept" && (s.undoUntil ?? 0) > Date.now();
        return (
          <li key={s.key} id={`said-${s.key}`} className="flex min-w-0 flex-col">
            <div className="flex w-full flex-col items-start">
              {s.files !== undefined && (
                <QuestionFiles files={s.files} held={chatStore.held.get(s.key)} chatId={conversationId} turnId={s.turnId} onOpen={setOpened} />
              )}
              {s.picked !== undefined && <p className="mb-1 text-sm text-text-tertiary">{withPicked(s.picked)}</p>}
              {/* A question heads its answer. A kept note is the owner's own, so the marker is over it. */}
              <div className={cx("max-w-full whitespace-pre-wrap break-words",
                asked ? (s.text.length <= SHORT_QUESTION ? "asked text-balance" : "text-md font-semibold")
                  : "text-md font-medium",
                s.state === "undone" && "text-text-tertiary line-through")}>
                {asked || s.state === "undone" ? s.text : <span className="marked-line">{s.text}</span>}
              </div>
              {!asked && (
                <div className="text-md mt-1 flex min-h-6 w-fit flex-wrap items-center gap-2 text-text-tertiary lg:text-sm">
                  {s.state === "sending" && <span>Keeping…</span>}
                  {s.state === "kept" && <><Tag>{KIND_LABEL[s.kind]}</Tag><span>Kept</span></>}
                  {s.state === "undone" && <span>Taken back</span>}
                  {s.state === "failed" && <span className="text-danger">Not kept</span>}
                  {s.state === "failed" && (
                    <Button look="quiet" icon={RotateCw} disabled={!online} why={offlineWhy}
                      onClick={() => { patch(s.key, { state: "sending" }); void send(s.text, s.kind, s.key); }}>
                      Retry
                    </Button>
                  )}
                  {open && s.item && (
                    <Button look="quiet" waiting={undoing === s.key} disabled={!online} why={offlineWhy}
                      onClick={() => { void undo(s.key, s.item!.id); }}>
                      Undo
                    </Button>
                  )}
                </div>
              )}
            </div>
            {answersTo(items, s).map((a, i, all) => a.answer && (i === 0
              ? <div key={a.key} className="chat-answer">{answerOf(a, all, s.key === lastAsked)}</div>
              : <section key={a.key} id={answerPlace(a.key)} tabIndex={-1} aria-label={`What ${a.also?.name} answered`} className="chat-answer mt-8">{answerOf(a, all, s.key === lastAsked)}</section>))}
          </li>
        );
      })}
    </ol>
    );
  };

  const conversation = (
    <>
      <div className="chat-bar -mx-gutter mb-5 flex items-center justify-end gap-2 bg-canvas px-gutter py-1 lg:mx-0 lg:px-0">
        {status !== null && status.on !== "unknown" && (
          <button type="button" onClick={() => setChoosing(true)} disabled={!online} aria-haspopup="dialog"
            className="btn -ml-3 mr-auto inline-flex min-h-tap min-w-0 items-center gap-1 rounded-control px-3 text-lg text-text transition-colors duration-fast ease-out enabled:hover:bg-surface-hover enabled:active:bg-surface-selected disabled:text-text-disabled focus-visible:-outline-offset-2">
            <span className="sr-only">Who answers: </span>
            <span className="truncate">{status.on === true ? status.ai?.name ?? LOCAL_AI_NAME : "Choose an AI"}</span>
            <ChevronDown aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          </button>
        )}
        {canShowSources && sourcesClosed && (
          <Button look="quiet" onClick={reopenSources}>{CHAT_SOURCES_OPEN_LABEL}</Button>
        )}
        <span className="-mr-2 flex shrink-0 items-center">
          <IconButton icon={History} label={CHATS_TITLE} onClick={() => setHistory(true)} disabled={!online} />
          {said.length > 0 && <IconButton icon={SquarePen} label="New conversation" onClick={newConversation} />}
          {beside !== undefined && <IconButton icon={Maximize2} label="Open in Chat" onClick={beside.onWhole} />}
          {beside !== undefined && <IconButton icon={X} label="Close" side="end" onClick={beside.onClose} />}
        </span>
      </div>
      <p role="status" className="sr-only">{chatAnnouncement(surface)}</p>
      {surface.kind === "loading" && shownLoading && <SkeletonRows rows={surface.rows} label={surface.label} />}
      {surface.kind === "error" && (
        <div className="flex flex-col gap-3">
          <ErrorState title={surface.title} reason={surface.reason} onRetry={retryStatus} />
          {surface.said.length > 0 && turnList(surface.said)}
        </div>
      )}
      {surface.kind === "offline" && (
        <div className="flex flex-col gap-3">
          {surface.said.length === 0 ? (
            <Empty icon={CloudOff} title={surface.title}>{surface.body}</Empty>
          ) : (
            <>
              <div className="flex items-start gap-2 rounded-card border border-border bg-surface px-4 py-3 text-md text-text-secondary">
                <CloudOff aria-hidden className="mt-1 size-4 shrink-0" strokeWidth={1.75} />
                <p className="min-w-0 break-words"><span className="font-medium text-text">{surface.title}.</span> {surface.body}</p>
              </div>
              {turnList(surface.said)}
            </>
          )}
        </div>
      )}
      {surface.kind === "empty" && (
        <div className="flex flex-col gap-3">
          {suggestionSurface.kind === "loading" && shownLoading && (
            <SkeletonRows rows={2} label={suggestionSurface.label} />
          )}
          {suggestionSurface.kind === "error" && (
            <ListGroup label="Questions about your notes">
              <ListRow title={suggestionSurface.line}
                trailing={<Button look="quiet" onClick={retrySuggestions}>{suggestionSurface.retry}</Button>} />
            </ListGroup>
          )}
          {guide.record.kind === "empty" && (
            <div className="flex flex-col gap-3">
              <p className="text-md break-words text-text-secondary">{guide.record.line}</p>
              <div>
                <StartRows label={guide.record.line} rows={guide.record.rows} sample={sample}
                  onGo={(go) => { if (go === "capture") openCapture(); else if (go === "bring-in") onStart?.(go); }} />
              </div>
            </div>
          )}
          {web && guide.record.kind !== "empty" && <h2 className="statement">{WEB_EMPTY_TITLE}</h2>}
          {reads && guide.record.kind !== "empty" && <h2 className="statement">{CODE_EMPTY_TITLE}</h2>}
          {picked !== null && kind === null && (
            <div className="flex flex-col gap-2">
              <h2 className="statement">{PICKED_TITLES[picked.kind]}</h2>
              <p className="text-md text-text-secondary">{PICKED_ADD[picked.kind]}</p>
            </div>
          )}
          {blind !== null && !web && !reads && picked === null && <p className="text-md break-words text-text-secondary"><AisWords words={blindLine(blind)} /></p>}
          {!noModel && blind === null && !web && !reads && picked === null && (suggestionSurface.kind === "one" || suggestionSurface.kind === "many") && (
            <>
              <h2 className="statement max-w-form">{suggestionSurface.line}</h2>
              <ListGroup label={suggestionSurface.line}>
                {suggestionSurface.suggestions.map((suggestion, index) => (
                  <ListRow key={`${index}:${suggestion.about}`}
                    title={<span className="line-clamp-2 whitespace-normal break-words">{suggestion.text}</span>}
                    onClick={() => pickSuggestion(suggestion.text)}
                    trailing={<ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />} />
                ))}
              </ListGroup>
            </>
          )}
        </div>
      )}
      {(surface.kind === "one" || surface.kind === "many") && turnList(surface.said)}
      {(surface.kind === "empty" || surface.kind === "one" || surface.kind === "many") && surface.line && !guide.model && (
        <p className="mt-3 text-md break-words text-text-secondary">{surface.line}</p>
      )}
      {guide.model && (
        <p className="mt-3 text-md break-words text-text-secondary">
          {guide.model.before}
          <span className="whitespace-nowrap"><a href={guide.model.linkHref} className="-my-3 inline-flex min-h-tap shrink-0 items-center rounded-control text-md font-medium text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2 lg:min-h-9 lg:text-sm">
            {guide.model.linkLabel}
          </a>{guide.model.after}</span>
        </p>
      )}
      <div className="h-6 shrink-0" />

      {/* B4: the composer. Sits above the tab bar on a phone, on the keyboard while typing, at the column's foot on desk. */}
      <ChatComposer
        box={box}
        text={text}
        setText={setText}
        kind={kind}
        setKind={setKind}
        kinds={KINDS}
        desk={desk}
        near={desk && beside === undefined && surface.kind === "empty"}
        surface={surface}
        toast={toast ?? notice}
        onToastGone={toastGone}
        onSubmit={submit}
        actions={composerActions}
        files={{ count: added.length, line: `${webOn && added.length > 0 ? `${WEB_NOT_WITH_FILES} ` : codeOn && added.length > 0 ? `${CODE_NOT_WITH_FILES} ` : ""}${filesGoLine(added.length, asks)}`, over }}
        onFiles={addFiles}
        web={picked === null && (webOn || webHere) ? { on: webOn, onChange: setWeb } : undefined}
        code={picked === null && (codeOn || codeHere) ? { on: codeOn, onChange: setReads } : undefined}
        onBuild={canBuild && online && picked === null ? () => setBuilding({ start: text.trim(), said: saidBefore(said, LOCAL_AI_NAME) }) : undefined}
      >
        {over && <p role="status" className="mb-2 text-md font-medium text-text">{DROP_LINE}</p>}
        {faults.length > 0 && <div role="alert" className="mb-2 flex flex-col gap-1 text-sm text-danger">{faults.map((f, i) => <p key={i} className="break-words">{f}</p>)}</div>}
        {added.some((a) => a.file !== null) && filesLine !== null && added.every((a) => a.file !== null) && <p role="status" className="mb-2 break-words text-sm text-danger">{filesLine}</p>}
        <AddedFiles added={added} onRemove={remove} />
        {tooLong !== null && <p role="status" className="mb-2 break-words text-sm text-danger">{tooLong}</p>}
        {project && (
          <div className="flex min-w-0 items-center gap-2 pl-3.5">
            <span className="min-w-0 flex-1 truncate text-md text-text-secondary lg:text-sm">{chatProjectLine(project.name)}</span>
            <button type="button" aria-label={CHAT_WHOLE_RECORD_LABEL} title={CHAT_WHOLE_RECORD_LABEL}
              onClick={clearProject} className="answer-action size-11 shrink-0">
              <X aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            </button>
          </div>
        )}
        {picked !== null && pickedBy !== null && kind === null && online && (
          <PickedLine picked={picked} look={pickedBy} fault={pickedFault} webOn={webOn} inProject={project !== null} onAgain={askPicked}
            onUse={(id) => { setPickedNamed(id); setPickedFault(null); }} onAway={() => { setPicked(null); setPickedNamed(null); setPickedFault(null); box.current?.focus(); }} />
        )}
        {web && online && <WebLine look={look} inProject={project !== null} onUse={setWebNamed} onOff={() => setWeb(false)} />}
        {reads && online && <CodeLine look={codeBeside} inProject={project !== null} onUse={setCodeNamed} onOff={() => setReads(false)} onAdd={() => setAddingCode(true)}
          onProject={(p) => { chatStore.set((snap) => ({ ...snap, project: p })); box.current?.focus(); }} />}
      </ChatComposer>
    </>
  );

  // Opened from a mail or an event: the owner goes on typing after the question that stands there.
  useEffect(() => {
    if (!takeFresh() || box.current === null) return;
    box.current.focus({ preventScroll: true });
    box.current.setSelectionRange(box.current.value.length, box.current.value.length);
  }, []);

  const chats = (
    <ChatsSheet open={history} stamp={`${conversationId} ${surface.kind} ${said.length}`} current={conversationId} onClose={() => setHistory(false)} onOpen={openChat}
      onDeleted={(id) => { if (id === chatStore.get().conversationId) newConversation(); }} />
  );
  const chosen = (<>
    <FileSheet file={opened} onClose={() => setOpened(null)} />
    {chats}
    <AnotherSheet first={another} others={another === null || status === null || status.on !== true ? [] : othersFor(status.ais ?? [], answersTo(said, another))} onClose={() => setAnother(null)} onPick={(ai) => askAlso(another!, ai)} />
    {again !== null && <AskAgainSheet key={`${again.chatId}-${again.turnId}`} chatId={again.chatId} turnId={again.turnId} onClose={() => setAgain(null)} />}
    <BuildFromChat open={building !== null} start={building?.start ?? ""} said={building?.said ?? []} projectId={project?.id ?? null} onClose={() => setBuilding(null)} />
    <CodeFromChat open={addingCode} into={project} onClose={() => setAddingCode(false)} onView={setCode} onAdded={(p) => { chatStore.set((snap) => ({ ...snap, project: p })); }} />
    <ChooseAiSheet open={choosing} onClose={() => setChoosing(false)} onMore={onAis}
      onChanged={() => { chatStore.set((s) => ({ ...s, offWords: null })); setPickedNamed(null); setPickedFault(null); setStatusTries((n) => n + 1); }} />
  </>);

  const column = (
    <div className="mx-auto flex min-h-0 w-full min-w-0 max-w-reading flex-1 flex-col">
      {conversation}
    </div>
  );

  if (beside !== undefined) return (
    <div className="flex min-h-full flex-col px-5 pb-4">
      <h2 className="sr-only">Chat</h2>
      {column}
      {chosen}
    </div>
  );

  if (desk) {
    return (
      <Page title="Chat" bottom="composer" wide="full" quiet>
        <div className={cx("flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row lg:items-stretch lg:gap-16")}>
          {column}
          {sourcesOpen && (
            <ChatSources rows={sources.rows} selectedId={selectedSource} onSelect={setSelectedSource}
              onClose={closeSources} panelRef={sourcesPanel} />
          )}
        </div>
        {chosen}
      </Page>
    );
  }

  return (
    <Page title="Chat" bottom="composer" quiet>
      {column}
      {chosen}
    </Page>
  );
}
