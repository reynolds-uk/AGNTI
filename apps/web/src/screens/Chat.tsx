// C3 by hand: what you say shows at once, is kept in the record, and can be taken back (DS1 B4, B12, B20).
// Answers from a model arrive in order A3.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import { ChevronDown, ChevronRight, CloudOff, RotateCw, X } from "lucide-react";
import { ChooseAiSheet } from "../lazy.tsx";
import { LOCAL_AI_NAME, blindLine, writtenBy } from "../ais-model.ts";
import { api } from "../api.ts";
import type { Kind } from "../api.ts";
import { askChat } from "../chat-stream.ts";
import { chatAnnouncement, chatGuide, chatSendWhy, chatSurface, fetchChatStatus } from "../chat-status.ts";
import type { ChatStatus } from "../chat-status.ts";
import {
  CHAT_WHOLE_RECORD_LABEL,
  chatKeptLine,
  chatProjectLine,
  chatWholeRecordOfferShown,
  isNoSuchProject,
} from "../chat-composer-model.ts";
import { Answer } from "../answer.tsx";
import { chatStore, keepRecord } from "../chat-store.ts";
import type { Reply, Said } from "../chat-store.ts";
import { AnswerActions, answerActionsShown, ChatComposer, SendButton, toAnswerSource } from "./chat-parts.tsx";
import { Button, Empty, ErrorState, ListGroup, ListRow, Page, SkeletonRows, Tag, cx, useDesk, useOnline } from "../ui.tsx";
import type { ToastMessage } from "../overlays.tsx";
import {
  chatSuggestionsSurface,
  fetchChatSuggestions,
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
import { ChatSources } from "../chat-sources.tsx";
import {
  CHAT_SOURCES_OPEN_LABEL,
  chatSources,
  readSourcesClosed,
  writeSourcesClosed,
} from "../chat-sources-model.ts";

export { KIND_LABEL };
const KINDS = ADDABLE_KINDS.map((item) => ({ value: item.record, label: item.label }));
const isAsked = (s: Said) => (s as Said & { asked?: boolean }).asked === true;

export function Chat({ showSources = false, onStart, onWeb, onAis, refreshKey = 0 }: {
  showSources?: boolean;
  /** Opens the shell's own sheet for one of the ways to put something in. */
  onStart?: (go: StartGo) => void;
  /** Opens a new job that takes a question to the web. Nothing is sent until the person starts it. */
  onWeb?: (question: string) => void;
  /** Opens the page of the owner's AIs. */
  onAis?: () => void;
  /** Changes when something was kept or brought in, so an empty Chat asks the record again. */
  refreshKey?: number;
} = {}) {
  const { said, conversationId, offWords, project } = useSyncExternalStore(chatStore.subscribe, chatStore.get);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind | null>(null);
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
  const sample = useSample();
  const [, redraw] = useState(0);
  const desk = useDesk();
  const online = useOnline();
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const sourcesPanel = useRef<HTMLElement>(null);

  const newest = said[said.length - 1];
  const newestAnswer = newest?.answer;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [
    said.length,
    newest?.key,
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
        setSuggestions(reply.suggestions);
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
  const retrySuggestions = () => setSuggestTries((n) => n + 1);
  const recordState = suggestionSurface.kind === "empty"
    ? "empty"
    : suggestionSurface.kind === "one" || suggestionSurface.kind === "many" ? "items" : "unknown";
  // Questions about the notes are no use to an AI that cannot see them.
  const blind = status !== null && status.on === true && status.ai !== undefined && !status.ai.notes ? status.ai.name : null;
  const guide = chatGuide({ online, status, modelReachable, record: recordState });
  const noModel = guide.model !== null;
  const offlineWhy = surface.kind === "offline" ? surface.why : undefined;
  const sendWhy = chatSendWhy(online, text, kind, noModel, guide.model?.why);
  const turnsInView = surface.kind === "one" || surface.kind === "many"
    || surface.kind === "offline" || surface.kind === "error" ? surface.said : [];
  const sources = chatSources(turnsInView);
  const canShowSources = desk && sources.rows.length > 0;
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
  const updateAnswer = (key: number, fn: (a: Reply) => Reply) => chatStore.set((snap) => ({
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
          text: `Not taken back: ${(err as Error).message}`,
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
        text: `Not kept: ${message}`,
        error: true,
        onRetry: () => { setToast(null); patch(key, { state: "sending" }); void send(words, k, key); },
      });
    }
  };

  const ask = async (key: number, question: string) => {
    chatStore.controls.get(key)?.abort();
    const control = new AbortController();
    chatStore.controls.set(key, control);
    const projectId = chatStore.get().project?.id;
    updateAnswer(key, (a) => ({ ...a, text: "", sources: [], used: [], writing: true, error: null, by: undefined }));
    await askChat(question, conversationId, (e) => {
      if (chatStore.controls.get(key) !== control) return;
      if (e.type === "by") {
        patchAnswer(key, { by: { name: e.name, notes: e.notes } });
      } else if (e.type === "sources") {
        patchAnswer(key, { sources: e.sources.map(toAnswerSource) });
      } else if (e.type === "delta") {
        updateAnswer(key, (a) => ({ ...a, text: a.text + e.text }));
      } else if (e.type === "done") {
        patchAnswer(key, { used: e.used, writing: false });
      } else if (e.type === "error") {
        if (e.kind === "off") {
          chatStore.set((snap) => ({ ...snap, offWords: snap.offWords ?? e.message }));
          patch(key, { answer: undefined });
        } else {
          if (isNoSuchProject(e.kind, e.message)) {
            chatStore.set((snap) => ({ ...snap, project: null }));
            setText(question);
            box.current?.focus();
          }
          patchAnswer(key, { writing: false, error: e.message });
        }
      }
    }, control.signal, projectId);
    if (chatStore.controls.get(key) === control) {
      chatStore.controls.delete(key);
      patchAnswer(key, { writing: false });
    }
  };

  const stop = (key: number) => {
    chatStore.controls.get(key)?.abort();
    chatStore.controls.delete(key);
    patchAnswer(key, { writing: false });
  };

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

  const sendWords = (words: string, chosen: Kind | null) => {
    if (!words || !online) return;
    const key = chatStore.nextKey();
    // Asked words stay in the conversation without being kept; the store keeps a placeholder kind.
    const next: Said & { asked?: boolean } = chosen
      ? { key, text: words, kind: chosen, state: "sending" }
      : { key, text: words, kind: "note", state: "kept", asked: true, askedInProject: chatStore.get().project !== null, answer: { text: "", sources: [], used: [], writing: true, error: null } };
    // Shown at once (rule 10); the server's answer follows.
    chatStore.set((s) => ({ ...s, said: [...s.said, next] }));
    if (chosen) void send(words, chosen, key);
    else void ask(key, words);
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const words = text.trim();
    if (!words || !online) return;
    if (chatSendWhy(online, text, kind, noModel, guide.model?.why) !== null) return;
    setText("");
    setKind(null);
    sendWords(words, kind);
  };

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
        <Button look="quiet" onClick={() => stop(writingTurn.key)}>Stop</Button>
      )}
      <SendButton label={kind ? "Keep" : "Ask"} why={sendWhy} offline={!online} />
    </>
  );

  const turnList = (items: Said[]) => (
    <ol className="flex flex-col gap-3" aria-label="What you said">
      {items.map((s) => {
        const asked = isAsked(s);
        const open = s.state === "kept" && (s.undoUntil ?? 0) > Date.now();
        const numbered = s.answer ? sources.answers.get(s.key) : undefined;
        return (
          <li key={s.key} className="flex min-w-0 flex-col">
            <div className="flex w-full flex-col items-end">
              <div className={cx("max-w-form whitespace-pre-wrap break-words rounded-card bg-surface-selected px-4 py-2 text-md text-text",
                s.state === "undone" && "text-text-tertiary line-through", s.state === "sending" && "text-text-secondary")}>
                {s.text}
              </div>
              {!asked && (
                <div className="text-md mt-1 flex min-h-6 w-fit flex-wrap items-center justify-end gap-2 text-text-tertiary lg:text-sm">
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
            {s.answer && (
              <div className="chat-answer">
                <div className="mt-2 w-full min-w-0">
                  {s.answer.by && <p className="mb-1 break-words text-sm text-text-tertiary">{writtenBy(s.answer.by)}</p>}
                  <Answer
                    text={numbered?.text ?? s.answer.text}
                    sources={numbered?.sources ?? s.answer.sources}
                    used={numbered?.used ?? s.answer.used}
                    writing={s.answer.writing}
                    error={s.answer.error}
                    onRetry={() => void ask(s.key, s.text)}
                    onCite={(cite) => {
                      if (!sourcesOpen) return;
                      const id = sources.rows.find((row) => row.n === cite)?.id ?? null;
                      if (id !== null) setSelectedSource(id);
                    }}
                    about={s.text}
                  />
                  {answerActionsShown(online, s.answer) && (
                    <AnswerActions
                      text={numbered?.text ?? s.answer.text}
                      sources={numbered?.sources ?? s.answer.sources}
                      used={numbered?.used ?? s.answer.used}
                      about={s.text}
                      onWeb={onWeb && online ? () => onWeb(s.text) : undefined}
                    />
                  )}
                  {chatWholeRecordOfferShown({ askedInProject: s.askedInProject === true, answer: s.answer }) && (
                    <div className="mt-1">
                      <Button look="quiet" onClick={() => askWholeRecord(s.text)}>{CHAT_WHOLE_RECORD_LABEL}</Button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );

  const conversation = (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-end gap-2">
        {status !== null && status.on !== "unknown" && (
          <button type="button" onClick={() => setChoosing(true)} disabled={!online} aria-haspopup="dialog"
            className="btn -ml-3 mr-auto inline-flex min-h-tap min-w-0 items-center gap-1 rounded-control px-3 text-md font-medium text-text-secondary transition-colors duration-fast ease-out enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected disabled:text-text-disabled focus-visible:-outline-offset-2 lg:min-h-9 lg:text-sm">
            <span className="sr-only">Who answers: </span>
            <span className="truncate">{status.on === true ? status.ai?.name ?? LOCAL_AI_NAME : "Choose an AI"}</span>
            <ChevronDown aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          </button>
        )}
        {canShowSources && sourcesClosed && (
          <Button look="quiet" onClick={reopenSources}>{CHAT_SOURCES_OPEN_LABEL}</Button>
        )}
        {said.length > 0 && <Button look="quiet" onClick={newConversation}>New conversation</Button>}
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
            <ListGroup label="Questions about your record">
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
          {blind !== null && <p className="text-md break-words text-text-secondary">{blindLine(blind)}</p>}
          {!noModel && blind === null && (suggestionSurface.kind === "one" || suggestionSurface.kind === "many") && (
            <>
              <p className="text-sm font-medium break-words text-text-secondary">{suggestionSurface.line}</p>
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
          <a href={guide.model.linkHref} className="-my-3 inline-flex min-h-tap shrink-0 items-center rounded-control text-md font-medium text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2 lg:min-h-9 lg:text-sm">
            {guide.model.linkLabel}
          </a>
          {guide.model.after}
        </p>
      )}
      <div ref={end} className="h-6 shrink-0" />

      {/* B4: the composer. Sits above the tab bar on a phone, on the keyboard while typing, at the column's foot on desk. */}
      <ChatComposer
        box={box}
        text={text}
        setText={setText}
        kind={kind}
        setKind={setKind}
        kinds={KINDS}
        desk={desk}
        surface={surface}
        toast={toast}
        onToastGone={() => setToast(null)}
        onSubmit={submit}
        actions={composerActions}
      >
        {project && (
          <div className="mb-2 flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-md text-text-secondary lg:text-sm">{chatProjectLine(project.name)}</span>
            <button type="button" aria-label={CHAT_WHOLE_RECORD_LABEL} title={CHAT_WHOLE_RECORD_LABEL}
              onClick={clearProject} className="answer-action size-11 shrink-0">
              <X aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            </button>
          </div>
        )}
      </ChatComposer>
    </>
  );

  const chosen = (
    <ChooseAiSheet open={choosing} onClose={() => setChoosing(false)} onMore={onAis}
      onChanged={() => { chatStore.set((s) => ({ ...s, offWords: null })); setStatusTries((n) => n + 1); }} />
  );

  const column = (
    <div className="mx-auto flex min-h-0 w-full min-w-0 max-w-reading flex-1 flex-col">
      {conversation}
    </div>
  );

  if (desk) {
    return (
      <Page title="Chat" bottom="composer" wide>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:flex-row lg:items-stretch lg:gap-6">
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
    <Page title="Chat" bottom="composer">
      {column}
      {chosen}
    </Page>
  );
}
