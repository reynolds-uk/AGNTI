// The pieces of the Chat screen that need nothing from it: the answer's quiet
// actions, the send button, the composer, and the two helpers beside them.
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, ReactNode, RefObject } from "react";
import { ArrowUp, Check, ChevronDown, CloudOff, Copy } from "lucide-react";
import type { Kind } from "../api.ts";
import type { ChatSource } from "../chat-stream.ts";
import type { ChatSurfaceState } from "../chat-status.ts";
import { CHAT_COMPOSER_HINT, composerOpen } from "../chat-composer-model.ts";
import { answerSurface } from "../answer-state.ts";
import type { AnswerSource } from "../answer.tsx";
import type { Reply } from "../chat-store.ts";
import { answerPlainText, COPY_ANSWER_LABEL } from "../copy-model.ts";
import { copyAnnouncement, useCopyButton } from "../copy.ts";
import { WrongButton } from "../feedback-button.tsx";
import { KIND_LABEL } from "../kinds.ts";
import { Toast } from "../overlays.tsx";
import type { ToastMessage } from "../overlays.tsx";
import { SAMPLE_PROJECT_LINE } from "../first-day-model.ts";
import { cx, Segmented } from "../ui.tsx";
import { PathWords } from "./today-rows.tsx";

export function ChatComposer({
  box,
  children,
  text,
  setText,
  kind,
  setKind,
  kinds,
  desk,
  surface,
  toast,
  onToastGone,
  onSubmit,
  actions,
}: {
  box: RefObject<HTMLTextAreaElement | null>;
  children: ReactNode;
  text: string;
  setText: (value: string) => void;
  kind: Kind | null;
  setKind: (value: Kind | null) => void;
  kinds: { value: Kind; label: string }[];
  desk: boolean;
  surface: ChatSurfaceState;
  toast: ToastMessage | null;
  onToastGone: () => void;
  onSubmit: (e?: FormEvent) => void;
  actions: ReactNode;
}) {
  const [focused, setFocused] = useState(false);
  const [kindMenuOpen, setKindMenuOpen] = useState(false);
  const kindMenu = useRef<HTMLDivElement>(null);
  const kindTrigger = useRef<HTMLButtonElement>(null);
  const kindItems = useRef<(HTMLButtonElement | null)[]>([]);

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
    const checked = kind === null ? 0 : kinds.findIndex((o) => o.value === kind) + 1;
    kindItems.current[checked]?.focus();
  }, [kindMenuOpen]);

  const kindMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = kindItems.current;
    const count = kinds.length + 1;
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

  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (desk && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onSubmit(); }
  };

  const kindName = kind === null ? "No kind (ask)" : KIND_LABEL[kind];
  const composerIsOpen = composerOpen({ focused, text, kind });

  return (
    <form onSubmit={onSubmit} onFocus={() => setFocused(true)} onBlur={(e) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        setFocused(false);
        setKindMenuOpen(false);
      }
    }} className={cx("composer sticky z-20 mt-auto rounded-card border border-border-strong bg-surface focus-within:border-accent",
      composerIsOpen ? "p-3" : "p-2")}>
      {children}
      {surface.kind === "offline" && <p className="mb-2 text-md break-words text-text-secondary">{surface.body}</p>}
      <div className={composerIsOpen ? undefined : "flex items-center gap-2"}>
        <textarea ref={box} rows={1} aria-label="Ask, or pick a kind to keep something" placeholder={CHAT_COMPOSER_HINT}
          value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keyDown} enterKeyHint={desk ? "send" : "enter"}
          className={cx("block max-h-40 min-h-tap bg-transparent py-2 text-md text-text placeholder:text-text-tertiary focus-visible:-outline-offset-2",
            composerIsOpen ? "w-full resize-none" : "min-w-0 flex-1 resize-none")} />
        {composerIsOpen ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="kind-segments min-w-0">
              <Segmented label="Kind" small keepFocus allowNone value={kind} onChange={setKind} options={kinds} />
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
                  {kinds.map((o, i) => (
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
              {actions}
            </div>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-2">
            {actions}
          </div>
        )}
      </div>
      <Toast toast={toast} onGone={onToastGone} above="composer" />
    </form>
  );
}

export function AnswerCopyButton({ text, sources, used }: { text: string; sources: AnswerSource[]; used: number[] }) {
  const { state, label, copy } = useCopyButton(COPY_ANSWER_LABEL);
  return (
    <>
      <button type="button"
        aria-label={label}
        title={label}
        onClick={() => void copy(answerPlainText({ text, sources, used }))}
        className="answer-action size-11 shrink-0">
        {state === "copied"
          ? <Check aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          : <Copy aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />}
      </button>
      <span role="status" className="sr-only">{copyAnnouncement(state)}</span>
    </>
  );
}

export function AnswerActions({ text, sources, used, about }: {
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

export function answerActionsShown(online: boolean, answer: Reply): boolean {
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

/** The sample project's row: its title, then the same words Today's step has, whole, as a row's own line stops at two. */
export function SampleProjectTitle({ title }: { title: string }) {
  return (
    <>
      <span className="block whitespace-normal break-words">{title}</span>
      <span className="mt-0.5 block whitespace-normal break-words text-sm text-text-secondary">
        <PathWords text={SAMPLE_PROJECT_LINE} />
      </span>
    </>
  );
}

export function toAnswerSource(s: ChatSource): AnswerSource {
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

export function SendButton({ label, why, offline }: { label: "Ask" | "Keep"; why: string | null; offline: boolean }) {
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
