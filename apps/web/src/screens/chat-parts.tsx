// The pieces of the Chat screen that need nothing from it: the answer's quiet
// actions, the send button, and the two helpers beside them.
import { useId } from "react";
import { ArrowUp, Check, CloudOff, Copy } from "lucide-react";
import type { ChatSource } from "../chat-stream.ts";
import { answerSurface } from "../answer-state.ts";
import type { AnswerSource } from "../answer.tsx";
import type { Reply } from "../chat-store.ts";
import { answerPlainText, COPY_ANSWER_LABEL } from "../copy-model.ts";
import { copyAnnouncement, useCopyButton } from "../copy.ts";
import { WrongButton } from "../feedback-button.tsx";
import { cx } from "../ui.tsx";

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
