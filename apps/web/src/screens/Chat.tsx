// C3 by hand: what you say shows at once, is kept in the record, and can be taken back (DS1 B4, B12, B20).
// Answers from a model arrive in order A3.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { ArrowUp, ChevronDown, CloudOff, MessageSquare, RotateCw } from "lucide-react";
import { api } from "../api.ts";
import type { Kind } from "../api.ts";
import { askChat } from "../chat-stream.ts";
import type { ChatSource } from "../chat-stream.ts";
import { chatStatusLine, fetchChatStatus } from "../chat-status.ts";
import { Answer } from "../answer.tsx";
import type { AnswerSource } from "../answer.tsx";
import { chatStore } from "../chat-store.ts";
import type { Reply, Said } from "../chat-store.ts";
import { Button, Empty, Page, Segmented, Tag, cx, useDesk, useOnline } from "../ui.tsx";
import { Toast } from "../overlays.tsx";
import type { ToastMessage } from "../overlays.tsx";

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

export function Chat() {
  const { said, conversationId, offWords } = useSyncExternalStore(chatStore.subscribe, chatStore.get);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<Kind | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [kindMenuOpen, setKindMenuOpen] = useState(false);
  const [statusLine, setStatusLine] = useState<string | null>(null);
  const [, redraw] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const kindMenu = useRef<HTMLDivElement>(null);
  const kindTrigger = useRef<HTMLButtonElement>(null);
  const kindItems = useRef<(HTMLButtonElement | null)[]>([]);
  const desk = useDesk();

  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [said.length]);
  // Check once, when the screen opens, whether chat is on; notes are kept either way.
  useEffect(() => {
    let live = true;
    void fetchChatStatus().then((status) => {
      if (live) setStatusLine(chatStatusLine(status));
    });
    return () => { live = false; };
  }, []);
  // Re-draw once when the next Undo window closes; no ticking clock.
  useEffect(() => {
    const open = said.filter((s) => s.state === "kept" && s.undoUntil && s.undoUntil > Date.now());
    if (open.length === 0) return;
    const next = Math.min(...open.map((s) => s.undoUntil!)) - Date.now();
    const t = setTimeout(() => redraw((n) => n + 1), next + 50);
    return () => clearTimeout(t);
  }, [said]);
  // The text area grows from one line to six (24 to 144 px), then scrolls.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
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

  const undo = async (key: number, id: number) => {
    await api.undo(id);
    patch(key, { state: "undone" });
  };

  const send = async (words: string, k: Kind, key: number) => {
    try {
      const r = await api.save(words, k);
      patch(key, { state: "kept", item: r.item, undoUntil: Date.parse(r.undoUntil) });
      setToast({ id: key, text: `Kept as a ${KIND_LABEL[k].toLowerCase()}`, onUndo: () => undo(key, r.item.id) });
    } catch (err) {
      patch(key, { state: "failed" });
      setToast({ id: key, text: `Not kept: ${(err as Error).message}`, error: true, onRetry: () => { setToast(null); patch(key, { state: "sending" }); void send(words, k, key); } });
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

  const online = useOnline();
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const words = text.trim();
    if (!words || !online) return;
    const key = chatStore.nextKey();
    const chosen = kind;
    // Asked words stay in the conversation without being kept; the store keeps a placeholder kind.
    const next: Said & { asked?: boolean } = chosen
      ? { key, text: words, kind: chosen, state: "sending" }
      : { key, text: words, kind: "note", state: "kept", asked: true, answer: { text: "", sources: [], used: [], writing: true, error: null } };
    // Shown at once (rule 10); the server's answer follows.
    chatStore.set((s) => ({ ...s, said: [...s.said, next] }));
    setText("");
    setKind(null);
    if (chosen) void send(words, chosen, key);
    else void ask(key, words);
  };

  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (desk && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
  };

  const kindName = kind === null ? "No kind (ask)" : KIND_LABEL[kind];

  return (
    <Page title="Chat" bottom="composer">
      <div className="mb-3 flex justify-end">
        <Button look="quiet" onClick={newConversation} disabled={said.length === 0}>New conversation</Button>
      </div>
      {said.length === 0 ? (
        <Empty icon={MessageSquare} title="Ask, or tell me something to keep">
          What you say here is kept in your record at once, and can be taken back for five minutes. Answers from a model come next.
        </Empty>
      ) : (
        <ol className="flex flex-col gap-3" aria-label="What you said" aria-live="polite">
          {said.map((s) => {
            const asked = isAsked(s);
            const open = s.state === "kept" && (s.undoUntil ?? 0) > Date.now();
            return (
              <li key={s.key} className="flex flex-col">
                <div className={cx("flex flex-col", !s.answer && "ml-auto max-w-[85%] items-end")}>
                  <div className={cx("rounded-card bg-surface-selected px-4 py-2 text-md",
                    s.answer && "ml-auto max-w-[85%]",
                    s.state === "undone" && "text-text-tertiary line-through", s.state === "sending" && "text-text-secondary")}>
                    {s.text}
                  </div>
                  <div className={cx("text-sm mt-1 flex min-h-6 items-center gap-2 text-text-tertiary", s.answer && "ml-auto")}>
                    {!asked && s.state === "sending" && <span>Keeping…</span>}
                    {!asked && s.state === "kept" && <><Tag>{KIND_LABEL[s.kind]}</Tag><span>Kept</span></>}
                    {!asked && s.state === "undone" && <span>Taken back</span>}
                    {!asked && s.state === "failed" && <span className="text-danger">Not kept</span>}
                    {!asked && s.state === "failed" && (
                      <button type="button" className="-my-2 inline-flex min-h-tap items-center gap-1 px-1 font-medium text-text hover:underline"
                        onClick={() => { patch(s.key, { state: "sending" }); void send(s.text, s.kind, s.key); }}>
                        <RotateCw aria-hidden className="size-4" strokeWidth={1.75} />Retry
                      </button>
                    )}
                    {open && s.item && (
                      <button type="button" className="-my-2 min-h-tap px-1 font-medium text-text hover:underline"
                        onClick={() => undo(s.key, s.item!.id)}>Undo</button>
                    )}
                  </div>
                </div>
                {s.answer && (
                  <div className="mt-2 w-full">
                    <Answer
                      text={s.answer.text}
                      sources={s.answer.sources}
                      used={s.answer.used}
                      writing={s.answer.writing}
                      error={s.answer.error}
                      onStop={() => stop(s.key)}
                      onRetry={() => void ask(s.key, s.text)}
                      about={s.text}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {(offWords ?? statusLine) && (
        <p role="status" className="mt-3 text-sm text-text-secondary">
          {offWords ?? statusLine}
        </p>
      )}
      <div ref={end} className="h-6 shrink-0" />

      {/* B4: the composer. Sits above the tab bar on a phone, on the keyboard while typing, at the column's foot on desk. */}
      <form onSubmit={submit} className="composer sticky z-20 mt-auto rounded-card border border-border-strong bg-surface p-3 transition-colors duration-fast focus-within:border-accent">
        {!online && <p className="mb-2 text-xs text-text-secondary">Offline. What you type stays here until you're back.</p>}
        <textarea ref={box} rows={1} aria-label="Ask, or pick a kind to keep something" placeholder="Ask, or pick a kind to keep something"
          value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keyDown} enterKeyHint={desk ? "send" : "enter"}
          className="block max-h-36 w-full resize-none bg-transparent text-md text-text placeholder:text-text-tertiary focus:outline-none" />
        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="kind-segments">
            <Segmented label="Kind" small keepFocus allowNone value={kind} onChange={setKind} options={KINDS} />
          </div>
          <div ref={kindMenu} className="kind-compact relative">
            <button ref={kindTrigger} type="button" aria-label={`Kind: ${kindName}`} aria-haspopup="menu" aria-expanded={kindMenuOpen}
              onClick={() => setKindMenuOpen((open) => !open)} onMouseDown={(e) => e.preventDefault()}
              className="btn inline-flex h-tap shrink-0 items-center gap-1 whitespace-nowrap rounded-control px-3 text-xs font-medium text-text-secondary transition-colors duration-fast ease-out enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected focus-visible:-outline-offset-2">
              {kindName}
              <ChevronDown aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            </button>
            {kindMenuOpen && (
              <div role="menu" aria-label="Kind" onKeyDown={kindMenuKeyDown}
                className="absolute bottom-full left-0 z-30 mb-2 flex min-w-full flex-col gap-1 rounded-card bg-surface-raised p-1 shadow-menu">
                <button type="button" role="menuitemradio" aria-checked={kind === null} tabIndex={-1}
                  ref={(el) => { kindItems.current[0] = el; }}
                  onClick={() => { setKind(null); setKindMenuOpen(false); kindTrigger.current?.focus(); }}
                  onMouseDown={(e) => e.preventDefault()}
                  className={cx("flex min-h-tap w-full items-center whitespace-nowrap rounded-control px-3 text-left text-sm transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2",
                    kind === null ? "bg-surface-selected text-text" : "text-text-secondary")}>
                  No kind (ask)
                </button>
                {KINDS.map((o, i) => (
                  <button key={o.value} type="button" role="menuitemradio" aria-checked={o.value === kind} tabIndex={-1}
                    ref={(el) => { kindItems.current[i + 1] = el; }}
                    onClick={() => { setKind(o.value); setKindMenuOpen(false); kindTrigger.current?.focus(); }}
                    onMouseDown={(e) => e.preventDefault()}
                    className={cx("flex min-h-tap w-full items-center whitespace-nowrap rounded-control px-3 text-left text-sm transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2",
                      o.value === kind ? "bg-surface-selected text-text" : "text-text-secondary")}>
                    {o.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <SendButton disabled={!text.trim()} offline={!online} label={kind ? "Keep" : "Ask"} />
        </div>
        <Toast toast={toast} onGone={() => setToast(null)} above="composer" />
      </form>
    </Page>
  );
}

function SendButton({ disabled, offline, label }: { disabled: boolean; offline: boolean; label: "Ask" | "Keep" }) {
  const name = offline ? "You're offline. Your words stay in the box" : label;
  return (
    <button type="submit" aria-label={name} title={name} disabled={disabled && !offline} aria-disabled={offline ? true : undefined}
      onClick={offline ? (e) => e.preventDefault() : undefined} onMouseDown={(e) => e.preventDefault()}
      className={cx("btn relative flex size-9 shrink-0 items-center justify-center rounded-control transition-colors duration-fast ease-out before:absolute before:-inset-1 before:content-['']",
        offline ? "cursor-not-allowed bg-surface-selected text-text-disabled"
          : "bg-action text-action-text enabled:hover:bg-action-hover enabled:active:bg-action-pressed disabled:bg-surface-selected disabled:text-text-disabled disabled:cursor-not-allowed")}>
      {offline ? <CloudOff aria-hidden className="size-5" strokeWidth={2} /> : <ArrowUp aria-hidden className="size-5" strokeWidth={2} />}
    </button>
  );
}
