// C3 by hand: what you say shows at once, is kept in the record, and can be taken back (DS1 B4, B12, B20).
// Answers from a model arrive in order A3.
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { ArrowUp, Check, ChevronDown, ChevronRight, CloudOff, Copy, RotateCw } from "lucide-react";
import { api } from "../api.ts";
import type { Kind } from "../api.ts";
import { askChat } from "../chat-stream.ts";
import type { ChatSource } from "../chat-stream.ts";
import { chatAnnouncement, chatGuide, chatSendWhy, chatSurface, CHAT_NEW_WHY, fetchChatStatus } from "../chat-status.ts";
import type { ChatStatus } from "../chat-status.ts";
import { composerOpen } from "../chat-composer-model.ts";
import { answerSurface } from "../answer-state.ts";
import { Answer } from "../answer.tsx";
import type { AnswerSource } from "../answer.tsx";
import { chatStore } from "../chat-store.ts";
import type { Reply, Said } from "../chat-store.ts";
import {
  answerPlainText,
  COPY_ANSWER_LABEL,
  COPY_WORDS_MS,
  copyAnnouncement,
  copyLabel,
  copyStateAfter,
} from "../copy-model.ts";
import type { CopyState } from "../copy-model.ts";
import { WrongButton } from "../feedback-button.tsx";
import { Button, Empty, ErrorState, ListGroup, ListRow, Page, Segmented, SkeletonRows, Tag, cx, useDesk, useOnline } from "../ui.tsx";
import { Toast } from "../overlays.tsx";
import type { ToastMessage } from "../overlays.tsx";
import {
  CHAT_SAMPLE_PROJECT_HREF,
  chatSuggestionsSurface,
  fetchChatSuggestions,
} from "../chat-suggest-model.ts";
import type { ChatSuggestion } from "../chat-suggest-model.ts";
import { CAPTURE_KEY, isTypingTarget, SOURCES_KEY } from "../keys.ts";
import { FRAME_ADD_NOTE_LABEL } from "../frame-model.ts";
import { getSystem } from "../system-api.ts";
import { useShownLoading } from "../use-shown-loading.ts";
import { ChatSources } from "../chat-sources.tsx";
import {
  CHAT_SOURCES_OPEN_LABEL,
  chatSources,
  readSourcesClosed,
  writeSourcesClosed,
} from "../chat-sources-model.ts";

function AnswerCopyButton({ text, sources, used }: { text: string; sources: AnswerSource[]; used: number[] }) {
  const [state, setState] = useState<CopyState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const copy = async () => {
    if (timer.current) clearTimeout(timer.current);
    let ok = false;
    try {
      await navigator.clipboard.writeText(answerPlainText({ text, sources, used }));
      ok = true;
    } catch {
      ok = false;
    }
    setState(copyStateAfter(ok));
    timer.current = setTimeout(() => setState("idle"), COPY_WORDS_MS);
  };

  const label = state === "failed" ? copyLabel(state) : COPY_ANSWER_LABEL;
  return (
    <>
      <button type="button"
        aria-label={label}
        title={label}
        onClick={() => void copy()}
        className="answer-action size-11 shrink-0">
        {state === "copied"
          ? <Check aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          : <Copy aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />}
      </button>
      <span role="status" className="sr-only">{copyAnnouncement(state)}</span>
    </>
  );
}

function AnswerActions({ text, sources, used, about }: {
  text: string;
  sources: AnswerSource[];
  used: number[];
  about: string;
}) {
  return (
    <div className="answer-actions -ml-3.5 mt-2 flex flex-wrap items-center gap-2">
      <AnswerCopyButton text={text} sources={sources} used={used} />
      {about && <WrongButton kind="answer" about={about.slice(0, 120)} quiet />}
    </div>
  );
}

function answerActionsShown(online: boolean, answer: Reply): boolean {
  const surface = answerSurface({
    online,
    text: answer.text,
    sources: answer.sources,
    used: answer.used,
    writing: answer.writing,
    error: answer.error,
  });
  return surface.kind === "one" || surface.kind === "many"
    || (surface.kind === "offline" && surface.view.kind === "done");
}

export const KIND_LABEL: Record<Kind, string> = { note: "Note", decision: "Decision", fact: "Fact", commitment: "Promise" };
const KINDS = (Object.keys(KIND_LABEL) as Kind[]).map((value) => ({ value, label: KIND_LABEL[value] }));
const isAsked = (s: Said) => (s as Said & { asked?: boolean }).asked === true;
function toAnswerSource(s: ChatSource): AnswerSource {
  const origin = s.origin === "checked" || s.origin === "inferred" ? s.origin : "said";
  const at = (s as ChatSource & { at?: string | null }).at;
  return {
    n: s.n,
    id: s.id,
    kind: s.kind,
    text: s.text,
    origin,
    source: s.source,
    passage: s.passage,
    at: at ?? new Date().toISOString(),
  };
}

export function Chat({ showSources = false }: { showSources?: boolean } = {}) {
  const { said, conversationId, offWords } = useSyncExternalStore(chatStore.subscribe, chatStore.get);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind | null>(null);
  const [focused, setFocused] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [kindMenuOpen, setKindMenuOpen] = useState(false);
  const [status, setStatus] = useState<ChatStatus | null>(null);
  const [statusTries, setStatusTries] = useState(0);
  const [modelReachable, setModelReachable] = useState<boolean | null>(null);
  const [undoing, setUndoing] = useState<number | null>(null);
  const [suggestions, setSuggestions] = useState<ChatSuggestion[] | null>(null);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [suggestTries, setSuggestTries] = useState(0);
  const [sourcesClosed, setSourcesClosed] = useState(() => !showSources && readSourcesClosed());
  const [selectedSource, setSelectedSource] = useState<number | null>(null);
  const [, redraw] = useState(0);
  const desk = useDesk();
  const online = useOnline();
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const sourcesPanel = useRef<HTMLElement>(null);
  const kindMenu = useRef<HTMLDivElement>(null);
  const kindTrigger = useRef<HTMLButtonElement>(null);
  const kindItems = useRef<(HTMLButtonElement | null)[]>([]);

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
    if (!online || status === null || status.on !== true) {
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
  // An empty Chat asks the record for questions to offer, without using a model.
  useEffect(() => {
    if (!online || said.length > 0) return;
    let live = true;
    setSuggestions(null);
    setSuggestError(null);
    void fetchChatSuggestions().then((reply) => {
      if (!live) return;
      if (reply.kind === "ready") {
        setSuggestions(reply.suggestions);
      } else {
        setSuggestions([]);
        setSuggestError(reply.reason);
      }
    });
    return () => { live = false; };
  }, [online, said.length, suggestTries]);
  // Re-draw once when the next Undo window closes; no ticking clock.
  useEffect(() => {
    const open = said.filter((s) => s.state === "kept" && s.undoUntil && s.undoUntil > Date.now());
    if (open.length === 0) return;
    const next = Math.min(...open.map((s) => s.undoUntil!)) - Date.now();
    const t = setTimeout(() => redraw((n) => n + 1), next + 50);
    return () => clearTimeout(t);
  }, [said]);
  // The text area grows from one line to six (24 to 144 px of words, 160 px with its padding), then scrolls.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);
  // The kind menu closes on Esc or a press outside it.
  useEffect(() => {
    if (!kindMenuOpen) return;
    const outside = (e: PointerEvent) => {
      if (!kindMenu.current?.contains(e.target as Node)) setKindMenuOpen(false);
    };
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setKindMenuOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [kindMenuOpen]);
  // When the kind menu opens, focus the checked item.
  useEffect(() => {
    if (!kindMenuOpen) return;
    const checked = kind === null ? 0 : KINDS.findIndex((o) => o.value === kind) + 1;
    kindItems.current[checked]?.focus();
  }, [kindMenuOpen]);

  const checkedSurface = chatSurface({ online, status, said, offWords });
  const checkedSuggestions = chatSuggestionsSurface({
    online,
    loading: suggestions === null && suggestError === null,
    error: suggestError,
    suggestions,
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
  const guide = chatGuide({ online, status, modelReachable, record: recordState });
  const noModel = guide.model !== null;
  const offlineWhy = surface.kind === "offline" ? surface.why : undefined;
  const sendWhy = chatSendWhy(online, text, kind, noModel);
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
  const kindMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = kindItems.current;
    const count = KINDS.length + 1;
    const current = items.findIndex((el) => el === document.activeElement);
    if (e.key === "Escape") {
      e.preventDefault();
      setKindMenuOpen(false);
      kindTrigger.current?.focus();
      return;
    }
    if (e.key === "Tab") {
      setKindMenuOpen(false);
      return;
    }
    let next: number;
    if (e.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % count;
    else if (e.key === "ArrowUp") next = current < 0 ? count - 1 : (current - 1 + count) % count;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = count - 1;
    else return;
    e.preventDefault();
    items[next]?.focus();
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
    try {
      const r = await api.save(words, k);
      patch(key, { state: "kept", item: r.item, undoUntil: Date.parse(r.undoUntil) });
      setToast({
        id: key,
        text: `Kept as a ${KIND_LABEL[k].toLowerCase()}`,
        onUndo: async () => { if (!(await undo(key, r.item.id))) throw new Error("Not taken back"); },
      });
    } catch (err) {
      patch(key, { state: "failed" });
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      setToast({
        id: key,
        text: `Not kept: ${(err as Error).message}`,
        error: true,
        onRetry: () => { setToast(null); patch(key, { state: "sending" }); void send(words, k, key); },
      });
    }
  };

  const ask = async (key: number, question: string) => {
    chatStore.controls.get(key)?.abort();
    const control = new AbortController();
    chatStore.controls.set(key, control);
    updateAnswer(key, (a) => ({ ...a, text: "", sources: [], used: [], writing: true, error: null }));
    await askChat(question, conversationId, (e) => {
      if (chatStore.controls.get(key) !== control) return;
      if (e.type === "sources") {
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
          patchAnswer(key, { writing: false, error: e.message });
        }
      }
    }, control.signal);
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
      : { key, text: words, kind: "note", state: "kept", asked: true, answer: { text: "", sources: [], used: [], writing: true, error: null } };
    // Shown at once (rule 10); the server's answer follows.
    chatStore.set((s) => ({ ...s, said: [...s.said, next] }));
    if (chosen) void send(words, chosen, key);
    else void ask(key, words);
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const words = text.trim();
    if (!words || !online) return;
    if (chatSendWhy(online, text, kind, noModel) !== null) return;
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

  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (desk && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
  };

  const kindName = kind === null ? "No kind (ask)" : KIND_LABEL[kind];
  const writingTurn = [...said].reverse().find((s) => s.answer?.writing);
  const composerIsOpen = composerOpen({ focused, text, kind });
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
                    />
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
        {canShowSources && sourcesClosed && (
          <Button look="quiet" onClick={reopenSources}>{CHAT_SOURCES_OPEN_LABEL}</Button>
        )}
        <Button look="quiet" onClick={newConversation} disabled={said.length === 0}
          why={said.length === 0 ? CHAT_NEW_WHY : undefined}>
          New conversation
        </Button>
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
              <ListGroup label={guide.record.line}>
                {guide.record.rows.map((row) => (
                  <ListRow key={row.key}
                    title={row.title}
                    onClick={row.action === "capture"
                      ? openCapture
                      : () => window.open(row.href ?? CHAT_SAMPLE_PROJECT_HREF, "_blank", "noopener,noreferrer")}
                    trailing={<ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />} />
                ))}
              </ListGroup>
            </div>
          )}
          {!noModel && (suggestionSurface.kind === "one" || suggestionSurface.kind === "many") && (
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
      {(surface.kind === "empty" || surface.kind === "one" || surface.kind === "many") && surface.line && (
        <p className="mt-3 text-md break-words text-text-secondary">{surface.line}</p>
      )}
      {guide.model && (
        <p className="mt-3 text-md break-words text-text-secondary">
          {guide.model.before}
          <a href={guide.model.linkHref} className="inline-flex min-h-tap shrink-0 items-center rounded-control text-md font-medium text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2 lg:min-h-9 lg:text-sm">
            {guide.model.linkLabel}
          </a>
          {guide.model.after}
        </p>
      )}
      <div ref={end} className="h-6 shrink-0" />

      {/* B4: the composer. Sits above the tab bar on a phone, on the keyboard while typing, at the column's foot on desk. */}
      <form onSubmit={submit} onFocus={() => setFocused(true)} onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setFocused(false);
          setKindMenuOpen(false);
        }
      }} className={cx("composer sticky z-20 mt-auto rounded-card border border-border-strong bg-surface focus-within:border-accent",
        composerIsOpen ? "p-3" : "p-2")}>
        {surface.kind === "offline" && <p className="mb-2 text-md break-words text-text-secondary">{surface.body}</p>}
        <div className={composerIsOpen ? undefined : "flex items-center gap-2"}>
          <textarea ref={box} rows={1} aria-label="Ask, or pick a kind to keep something" placeholder="Ask, or pick a kind to keep something"
            value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keyDown} enterKeyHint={desk ? "send" : "enter"}
            className={cx("block max-h-40 min-h-tap bg-transparent py-2 text-md text-text placeholder:text-text-tertiary focus-visible:-outline-offset-2",
              composerIsOpen ? "w-full resize-none" : "min-w-0 flex-1 resize-none")} />
          {composerIsOpen ? (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="kind-segments min-w-0">
                <Segmented label="Kind" small keepFocus allowNone value={kind} onChange={setKind} options={KINDS} />
              </div>
              <div ref={kindMenu} className="kind-compact relative">
                <button ref={kindTrigger} type="button" aria-haspopup="menu" aria-expanded={kindMenuOpen}
                  onClick={() => setKindMenuOpen((open) => !open)} onMouseDown={(e) => e.preventDefault()}
                  className="btn inline-flex min-h-tap shrink-0 items-center gap-1 whitespace-nowrap rounded-control px-3 text-md font-medium text-text-secondary transition-colors duration-fast ease-out enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected focus-visible:-outline-offset-2 lg:text-sm">
                  {kindName}
                  <ChevronDown aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
                </button>
                {kindMenuOpen && (
                  <div role="menu" aria-label="Kind" onKeyDown={kindMenuKeyDown}
                    className="absolute bottom-full left-0 z-30 mb-2 flex min-w-full flex-col gap-2 rounded-card bg-surface-raised p-1 shadow-menu">
                    <button type="button" role="menuitemradio" aria-checked={kind === null} tabIndex={-1}
                      ref={(el) => { kindItems.current[0] = el; }}
                      onClick={() => { setKind(null); setKindMenuOpen(false); kindTrigger.current?.focus(); }}
                      onMouseDown={(e) => e.preventDefault()}
                      className={cx("text-md flex min-h-tap w-full items-center whitespace-nowrap rounded-control px-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2 lg:text-sm",
                        kind === null ? "bg-surface-selected text-text" : "text-text-secondary")}>
                      No kind (ask)
                    </button>
                    {KINDS.map((o, i) => (
                      <button key={o.value} type="button" role="menuitemradio" aria-checked={o.value === kind} tabIndex={-1}
                        ref={(el) => { kindItems.current[i + 1] = el; }}
                        onClick={() => { setKind(o.value); setKindMenuOpen(false); kindTrigger.current?.focus(); }}
                        onMouseDown={(e) => e.preventDefault()}
                        className={cx("text-md flex min-h-tap w-full items-center whitespace-nowrap rounded-control px-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2 lg:text-sm",
                          o.value === kind ? "bg-surface-selected text-text" : "text-text-secondary")}>
                        {o.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="ml-auto flex items-center gap-2">
                {composerActions}
              </div>
            </div>
          ) : (
            <div className="flex shrink-0 items-center gap-2">
              {composerActions}
            </div>
          )}
        </div>
        <Toast toast={toast} onGone={() => setToast(null)} above="composer" />
      </form>
    </>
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
      </Page>
    );
  }

  return (
    <Page title="Chat" bottom="composer">
      {column}
    </Page>
  );
}

function SendButton({ label, why, offline }: { label: "Ask" | "Keep"; why: string | null; offline: boolean }) {
  const id = useId();
  const off = why !== null;
  return (
    <>
      <button type="submit" aria-label={label} title={label} aria-describedby={off ? id : undefined}
        aria-disabled={off ? true : undefined}
        onClick={off ? (e) => e.preventDefault() : undefined} onMouseDown={(e) => e.preventDefault()}
        className={cx("btn relative flex size-11 shrink-0 items-center justify-center rounded-control transition-colors duration-fast ease-out focus-visible:-outline-offset-2 lg:size-9",
          off ? "cursor-not-allowed bg-surface-selected text-text-disabled"
            : "bg-action text-action-text enabled:hover:bg-action-hover enabled:active:bg-action-pressed")}>
        {offline ? <CloudOff aria-hidden className="size-5" strokeWidth={2} /> : <ArrowUp aria-hidden className="size-5" strokeWidth={2} />}
      </button>
      {off && why && <span id={id} className="sr-only">{why}</span>}
    </>
  );
}
