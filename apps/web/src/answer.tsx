import { useCallback, useEffect, useRef } from "react";
import type { JSX } from "react";
import { CloudOff, LoaderCircle, MessageSquare } from "lucide-react";
import { SourceChip } from "./overlays.tsx";
import type { SourceInfo } from "./overlays.tsx";
import { Button, cx, Empty, ErrorState, SkeletonRows, useOnline } from "./ui.tsx";
import { AnswerText } from "./answer-text.tsx";
import { answerAnnouncement, answerSurface } from "./answer-state.ts";
import { answerPlainText } from "./copy-model.ts";
import { useCopyButton } from "./copy.ts";
import { shortDay } from "./dates.ts";
import { LookingLine, WebPages } from "./chat-web.tsx";
import { LOOKING_LINE } from "./chat-web-model.ts";
import { READING_CODE_LINE } from "./chat-code-model.ts";
import { WrongButton } from "./feedback-button.tsx";
import { openItem } from "./item-reader.tsx";
import { isAnswerPlace, isRecordingPlace } from "../../../packages/shared/src/answer-place.ts";

export { AnswerText };

export interface AnswerSource {
  n: number;
  id: number;
  kind: string;
  text: string;
  origin: "said" | "inferred" | "checked";
  source: { title: string; locator: string | null; kind: string };
  passage: string | null;
  at: string;
}

function sourceInfo(s: AnswerSource): SourceInfo {
  const kind: SourceInfo["kind"] = s.origin === "checked" ? "checked"
    : s.source.kind === "file" || s.source.kind === "pack" ? "document"
    : s.source.kind === "web" ? "web"
    : "said";
  return {
    title: s.source.title,
    locator: isAnswerPlace(s.source.locator) || isRecordingPlace(s.source.locator) ? null : s.source.locator,
    kind,
    origin: s.origin,
    at: new Date(s.at),
    passage: s.passage,
  };
}

interface ShownSource {
  n: number;
  id: number;
  words: string;
  info: SourceInfo;
}

function SourceItem({ item }: { item: ShownSource }) {
  const host = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const button = host.current?.querySelector("button");
    if (!button) return;
    const open = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      openItem(item.id);
    };
    button.addEventListener("click", open);
    return () => button.removeEventListener("click", open);
  }, [item.id]);
  return (
    <li ref={host}>
      <SourceChip source={item.info} number={item.n} />
    </li>
  );
}

/** In Chat: what the yellow means, and the notes themselves, one to a line. */
function NoteList({ items, by, listed }: { items: ShownSource[]; by: string; listed: boolean }) {
  if (items.length === 0) return null;
  // Room for two figures, for all of them alike, so that the notes stand in one line.
  const many = items.some((item) => item.n > 9);
  return (
    <div className="mt-6 border-t border-border-strong pt-3">
      <p className="text-sm text-text-secondary">Marked words rest on your notes. The rest is {by}.</p>
      {listed && <ul aria-label="Sources" className="list-group mt-1">
        {items.map((item) => (
          <li key={item.n} className="list-row">
            <button type="button" onClick={() => openItem(item.id)}
              className="flex min-h-tap w-full items-baseline gap-3 px-4 py-2.5 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
              <span className={cx("shrink-0 whitespace-nowrap tabular text-sm font-semibold", many ? "w-5" : "w-4")}>{item.n}</span>
              <span className="line-clamp-2 min-w-0 flex-1 break-words text-md">{item.words}</span>
              <span className="shrink-0 text-sm text-text-tertiary">{shortDay(item.info.at)}</span>
            </button>
          </li>
        ))}
      </ul>}
    </div>
  );
}

function SourceList({ items }: { items: ShownSource[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <span aria-hidden className="text-xs text-text-tertiary">Sources</span>
      <ul aria-label="Sources" className="flex flex-wrap items-center gap-2 [&>li>button]:min-w-tap">
        {items.map((item) => <SourceItem key={item.n} item={item} />)}
      </ul>
    </div>
  );
}

export function CopyButton({ text, sources, used }: { text: string; sources: AnswerSource[]; used: number[] }) {
  const { label, announcement, copy } = useCopyButton();

  return (
    <>
      <Button look="quiet" onClick={() => void copy(answerPlainText({ text, sources, used }))}>{label}</Button>
      <span role="status" className="sr-only">{announcement}</span>
    </>
  );
}

export function Answer({ text, sources, used, writing, error, onStop, onRetry, onCite, about, links = false, numbers = true, by = "the AI", web = false, code = false, listed = true }: {
  text: string;
  sources: AnswerSource[];
  used: number[];
  writing: boolean;
  error?: string | null;
  onStop?: () => void;
  onRetry?: () => void;
  onCite?: (cite: number) => void;
  about?: string;
  links?: boolean;
  numbers?: boolean;
  /** Who wrote it, as it is said in the middle of a sentence. */
  by?: string;
  /** It is looked up on the web. */
  web?: boolean;
  /** It is read in a project's code. */
  code?: boolean;
  /** False while the notes are listed beside the conversation: they are not shown twice. */
  listed?: boolean;
}): JSX.Element {
  const online = useOnline();
  const latest = useRef(onCite);
  latest.current = onCite;
  const cite = useCallback((n: number) => latest.current?.(n), []);
  const usedSet = new Set(used);
  const shownSources = sources
    .filter((s) => usedSet.has(s.n))
    .sort((a, b) => a.n - b.n);
  const shown: ShownSource[] = shownSources.map((s) => ({ n: s.n, id: s.id, words: s.text, info: sourceInfo(s) }));
  const surface = answerSurface({ online, text, sources, used, writing, error });
  const visibleSources = writing && usedSet.size === 0 ? sources : shownSources;
  const done = surface.kind === "one" || surface.kind === "many"
    || (surface.kind === "offline" && surface.view.kind === "done");

  return (
    <div className="flex w-full min-w-0 flex-col items-stretch text-left">
      <p role="status" className="sr-only">{web && surface.kind === "loading" ? LOOKING_LINE : code && surface.kind === "loading" ? READING_CODE_LINE : answerAnnouncement(surface)}</p>
      {text.trim() !== "" && <AnswerText text={text} sources={visibleSources} onCite={cite} writing={writing} links={links} numbers={numbers} sites={web} />}
      {(web || code) && surface.kind === "loading" && <div className="mt-2"><LookingLine code={code} started={surface.view.kind === "writing"} /></div>}
      {!web && !code && surface.kind === "loading" && surface.view.kind === "thinking" && (
        <div className="mt-2">
          <SkeletonRows rows={1} label={surface.label} />
        </div>
      )}
      {surface.kind === "loading" && (surface.view.kind === "writing" && !web && !code || onStop) && (
        <div className="mt-2 flex items-center gap-2">
          {surface.view.kind === "writing" && !web && !code && (
            <LoaderCircle aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" strokeWidth={2} />
          )}
          {onStop && <Button look="quiet" onClick={onStop}>Stop</Button>}
        </div>
      )}
      {done && shown.length > 0 && (links ? <NoteList items={shown} by={by} listed={listed} /> : <SourceList items={shown} />)}
      {done && web && <WebPages text={text} by={by} />}
      {done && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <CopyButton text={text} sources={sources} used={used} />
          {about && (surface.kind === "offline"
            ? <Button look="quiet" disabled why={surface.why}>This was wrong</Button>
            : <WrongButton kind="answer" about={about.slice(0, 120)} />)}
        </div>
      )}
      {surface.kind === "error" && (
        <div className="mt-2">
          <ErrorState title={surface.title} reason={surface.reason} onRetry={onRetry} />
        </div>
      )}
      {surface.kind === "empty" && (
        <div className="mt-2">
          <Empty icon={MessageSquare} title={surface.title}
            action={onRetry ? <Button look="secondary" onClick={onRetry}>Try again</Button> : undefined}>
            {surface.body}
          </Empty>
        </div>
      )}
      {surface.kind === "offline" && (
        <div className="mt-2 flex flex-col gap-2">
          {surface.view.kind === "done" ? (
            <p className="flex items-center gap-2 text-md text-text-secondary">
              <CloudOff aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
              <span className="min-w-0 break-words"><span className="font-medium text-text">{surface.title}.</span> {surface.body}</span>
            </p>
          ) : (
            <Empty icon={CloudOff} title={surface.title}
              action={onRetry && !writing ? <Button look="secondary" disabled why={surface.why}>Try again</Button> : undefined}>
              {surface.body}
            </Empty>
          )}
        </div>
      )}
    </div>
  );
}
