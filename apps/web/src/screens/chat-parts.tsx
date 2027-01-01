// The pieces of the Chat screen that need nothing from it: the answer's quiet
// actions, the send button, the composer, and the two helpers beside them.
import { afterPress } from "../press.ts";
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, ReactNode, RefObject } from "react";
import { KEEP_SAID_LABEL } from "../told-model.ts";
import { ArrowUp, Check, ChevronDown, CloudOff, Code2, Copy, Flag, Globe, Hammer, MessagesSquare, NotebookPen, Repeat } from "lucide-react";
import type { Kind } from "../api.ts";
import { AGAIN_LABEL } from "../ask-again-model.ts";
import type { ChatSource } from "../chat-stream.ts";
import type { ChatSurfaceState } from "../chat-status.ts";
import { CHAT_COMPOSER_HINT, composerOpen } from "../chat-composer-model.ts";
import { answerSurface } from "../answer-state.ts";
import type { AnswerSource } from "../answer.tsx";
import { AddFiles } from "../chat-files.tsx";
import { WebSwitch } from "../chat-web.tsx";
import { CodeSwitch } from "../chat-code.tsx";
import { LOOK_IN_CODE_LABEL } from "../chat-code-model.ts";
import type { Reply } from "../chat-store.ts";
import { answerPlainText, COPY_ANSWER_LABEL, COPY_DRAFT_LABEL } from "../copy-model.ts";
import { copyAnnouncement, useCopyButton } from "../copy.ts";
import { WrongButton } from "../feedback-button.tsx";
import { FEEDBACK_BUTTON_LABEL } from "../feedback-model.ts";
import { KIND_LABEL } from "../kinds.ts";
import { MoreMenu } from "../more-menu.tsx";
import type { MoreItem } from "../more-menu.tsx";
import { Toast } from "../overlays.tsx";
import type { ToastMessage } from "../overlays.tsx";
import { Button, cx, Segmented, useOnline } from "../ui.tsx";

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
  files,
  onFiles,
  web,
  code,
  onBuild,
  near = false,
}: {
  /** With nothing said yet on a wide page the box stands right under the questions that are offered, and goes to the foot with the first answer. */
  near?: boolean;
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
  /** What stands in place of the kinds while files are in the box: a question takes files, a note does not. */
  files: { count: number; line: string; over: boolean };
  onFiles: (files: File[]) => void;
  /** The switch for the web. Left out when nobody can look there. */
  web?: { on: boolean; onChange: (on: boolean) => void };
  /** The switch for a project's code. Left out when none of the AIs could read it. */
  code?: { on: boolean; onChange: (on: boolean) => void };
  /** Has the words made into a change to a project's code. Only where a project has its code here. */
  onBuild?: () => void;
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
    // An empty one is one line: its hint may wrap while Stop stands beside it, and must not leave it taller.
    if (text !== "") el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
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
  const composerIsOpen = composerOpen({ focused, text, kind, files: files.count });

  return (
    <form onSubmit={onSubmit} onFocus={(e) => {
      // A press on Undo must not open the box: it would push Undo away from under the finger.
      if (!e.target.closest(".toast")) setFocused(true);
    }} onBlur={(e) => {
      const form = e.currentTarget;
      if (form.contains(e.relatedTarget as Node | null)) return;
      afterPress((waited) => {
        if (waited && form.contains(document.activeElement)) return;
        setFocused(false);
        setKindMenuOpen(false);
      });
    }} className={cx("composer sticky z-20 rounded-sheet bg-field has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-text",
      near ? "mt-2" : "mt-auto", files.over && "bg-surface-selected outline-2 outline-text", composerIsOpen ? "p-2.5" : "p-1.5")}>
      {children}
      {surface.kind === "offline" && surface.said.length > 0 && <p className="mb-2 text-md break-words text-text-secondary">{surface.body}</p>}
      {/* The send button keeps its place as the box opens and grows, so a thumb on its way to it does not miss. */}
      <div className="flex min-w-0 items-end gap-1">
        <AddFiles onAdd={onFiles} disabled={surface.kind === "offline"} />
        <textarea ref={box} rows={1} aria-label="Ask, or pick a kind to keep something" placeholder={CHAT_COMPOSER_HINT}
          value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keyDown}
          onPaste={(e) => {
            const pasted = [...e.clipboardData.files];
            // A copied piece of a page or a sheet comes with a picture of itself: its words are what was meant.
            if (pasted.length === 0 || e.clipboardData.getData("text/plain") !== "") return;
            e.preventDefault();
            onFiles(pasted);
          }} enterKeyHint={desk ? "send" : "enter"}
          className="block max-h-40 min-h-tap min-w-0 flex-1 resize-none bg-transparent py-2.5 text-md text-text placeholder:text-text-tertiary focus-visible:outline-none" />
        <div className="ml-1 flex min-h-tap shrink-0 items-center gap-2">
          {actions}
        </div>
      </div>
      {composerIsOpen && files.count > 0 && <p className="mt-2 break-words text-sm text-text-secondary">{files.line}</p>}
      {composerIsOpen && files.count === 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1 lg:gap-2">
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
            {web && kind === null && <WebSwitch on={web.on} onChange={web.onChange} />}
            {code && kind === null && <CodeSwitch on={code.on} onChange={code.onChange} />}
            {onBuild && kind === null && <Button look="quiet" onClick={onBuild}>{BUILD_THIS_LABEL}</Button>}
          </div>
      )}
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

/** Under a draft of a mail it stands in words, because copying it is what comes next. */
function CopyDraft({ words }: { words: string }) {
  const { state, copy } = useCopyButton(COPY_DRAFT_LABEL);
  return (
    <>
      <Button look="quiet" onClick={() => void copy(words)}>{state === "idle" ? COPY_DRAFT_LABEL : copyAnnouncement(state).replace(/\.$/, "")}</Button>
      <span role="status" className="sr-only">{copyAnnouncement(state)}</span>
    </>
  );
}

/** Under an answer from the record: the same question, as a job that reads the web. */
export const LOOK_ON_WEB_LABEL = "Look on the web";

export const BUILD_THIS_LABEL = "Build this";

export const KEEP_ANSWER_LABEL = "Keep as a note";

/** One quiet row: copy, keep, and the rest behind More. One thing stands in words, never two: what the owner most likely wants next. */
export function AnswerActions({ text, sources, used, about, draft = null, onKeep, onKeepSaid, another, again, onWeb, onCode, onBuild, buildNext = false }: {
  text: string;
  sources: AnswerSource[];
  used: number[];
  about: string;
  /** The mail in it, when it is a draft of one. */
  draft?: string | null;
  onKeep?: () => void;
  /** Keeps what the owner told it, where that was no question. */
  onKeepSaid?: () => void;
  /** Asks another AI the same. In words under the newest question, unless asking it again stands there, and under More for an older one. */
  another?: { label: string; onPress: () => void; newest: boolean };
  /** Makes a standing job of the question. In words under the newest answer from the web, which is out of date soonest, and under More for the rest. */
  again?: { onPress: () => void; inWords: boolean };
  onWeb?: () => void;
  /** Puts the question to the code of the project. */
  onCode?: () => void;
  onBuild?: () => void;
  /** It is the newest answer about the code, and a change is what often comes next. */
  buildNext?: boolean;
}) {
  const [wrong, setWrong] = useState(false);
  const online = useOnline();
  const next = draft !== null ? null : onKeepSaid ? { label: KEEP_SAID_LABEL, onPress: onKeepSaid } : buildNext && onBuild ? { label: BUILD_THIS_LABEL, onPress: onBuild } : again?.inWords ? { label: AGAIN_LABEL, onPress: again.onPress } : another?.newest ? another : null;
  const more: MoreItem[] = [
    ...(another && next !== another ? [{ label: another.label, icon: MessagesSquare, onPress: another.onPress }] : []),
    ...(again && !(again.inWords && !onKeepSaid) ? [{ label: AGAIN_LABEL, icon: Repeat, onPress: again.onPress }] : []),
    ...(onWeb ? [{ label: LOOK_ON_WEB_LABEL, icon: Globe, onPress: onWeb }] : []),
    ...(onCode ? [{ label: LOOK_IN_CODE_LABEL, icon: Code2, onPress: onCode }] : []),
    ...(onBuild && next?.onPress !== onBuild ? [{ label: BUILD_THIS_LABEL, icon: Hammer, onPress: onBuild }] : []),
    ...(about && online ? [{ label: FEEDBACK_BUTTON_LABEL, icon: Flag, onPress: () => setWrong(true) }] : []),
  ];
  return (
    <>
      <div className="answer-actions -ml-3.5 mt-2 flex flex-wrap items-center">
        <AnswerCopyButton text={text} sources={sources} used={used} />
        {onKeep && (
          <button type="button" aria-label={KEEP_ANSWER_LABEL} title={KEEP_ANSWER_LABEL} onClick={onKeep} className="answer-action size-11 shrink-0">
            <NotebookPen aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          </button>
        )}
        <MoreMenu items={more} />
        {draft !== null && <CopyDraft words={draft} />}
        {next && <Button look="quiet" onClick={next.onPress}>{next.label}</Button>}
      </div>
      {wrong && <div className="mt-2"><WrongButton kind="answer" about={about.slice(0, 120)} onLeave={() => setWrong(false)} /></div>}
    </>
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
        className={cx("btn relative flex size-11 shrink-0 items-center justify-center rounded-pill transition-colors duration-fast ease-out focus-visible:-outline-offset-2",
          off ? "cursor-not-allowed bg-border text-text-disabled"
            : "bg-action text-action-text enabled:hover:bg-action-hover enabled:active:bg-action-pressed")}>
        {offline ? <CloudOff aria-hidden className="size-5" strokeWidth={2} /> : <ArrowUp aria-hidden className="size-5" strokeWidth={2} />}
      </button>
      {off && why && <span id={id} className="sr-only">{why}</span>}
    </>
  );
}
