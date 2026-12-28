import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { JSX } from "react";
import { CloudOff, LoaderCircle, MessageSquare } from "lucide-react";
import { SourceChip } from "./overlays.tsx";
import type { SourceInfo } from "./overlays.tsx";
import { Button, Empty, ErrorState, SkeletonRows, useOnline } from "./ui.tsx";
import { answerBlocks, splitCitations } from "./cite-split.ts";
import { answerAnnouncement, answerSurface } from "./answer-state.ts";
import { answerPlainText, COPY_WORDS_MS, copyAnnouncement, copyLabel, copyStateAfter } from "./copy-model.ts";
import type { CopyState } from "./copy-model.ts";
import { shortDay } from "./dates.ts";
import { WrongButton } from "./feedback-button.tsx";
import { openItem } from "./item-reader.tsx";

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

const KIND_WORD: Record<string, string> = {
  note: "Note",
  decision: "Decision",
  fact: "Fact",
  commitment: "Promise",
};

function sourceInfo(s: AnswerSource): SourceInfo {
  const kind: SourceInfo["kind"] = s.origin === "checked" ? "checked"
    : s.source.kind === "file" || s.source.kind === "pack" ? "document"
    : s.source.kind === "web" ? "web"
    : "said";
  return {
    title: s.source.title,
    locator: s.source.locator,
    kind,
    origin: s.origin,
    at: new Date(s.at),
    passage: s.passage,
  };
}

function SourceDetail({ source }: { source: AnswerSource }) {
  const kind = KIND_WORD[source.kind] ?? "Source";
  const date = shortDay(new Date(source.at));
  return (
    <span className="flex min-w-0 flex-col gap-1 break-words">
      <span className="text-sm font-medium text-text">{source.source.title}</span>
      <span className="text-sm text-text-secondary">{kind} · {date}</span>
      {source.source.locator && <span className="text-sm text-text-secondary">{source.source.locator}</span>}
      {source.passage && (
        <span className="text-sm mt-2 border-l-2 border-border-strong pl-3 text-text-secondary">{source.passage}</span>
      )}
    </span>
  );
}

function InlineText({ text, sources, onCite }: { text: string; sources: AnswerSource[]; onCite?: (cite: number) => void }) {
  const base = useId();
  const byNumber = new Map(sources.map((s) => [s.n, s]));
  const highest = sources.reduce((max, s) => (s.n > max ? s.n : max), 0);

  const show = (id: string) => {
    if (typeof document === "undefined") return;
    const el = document.getElementById(id);
    if (!(el instanceof HTMLElement)) return;
    try {
      if (!el.matches(":popover-open") && typeof el.showPopover === "function") el.showPopover();
    } catch {
      // A browser without the popover API simply keeps the mark as a plain number.
    }
  };

  return (
    <>
      {splitCitations(text, highest).map((part, i) => {
        if ("text" in part) return <Fragment key={i}>{part.text}</Fragment>;
        const source = byNumber.get(part.cite);
        if (!source) return null;
        const kind = KIND_WORD[source.kind] ?? "Source";
        const date = shortDay(new Date(source.at));
        const id = `${base}-cite-${i}`;
        return (
          <Fragment key={i}>
            <button type="button"
              aria-label={`Source ${part.cite}: ${kind}, ${source.source.title}, ${date}`}
              onClickCapture={(e) => { e.preventDefault(); e.stopPropagation(); onCite?.(part.cite); openItem(source.id); }}
              onFocus={() => show(id)} onClick={() => show(id)}
              className="relative -my-4 inline-flex min-h-tap items-center justify-center align-super rounded-inner font-mono text-xs leading-none text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2 before:absolute before:-inset-x-5 before:inset-y-0 before:content-['']">
              {part.cite}
            </button>
            <div id={id} popover="auto" className="source-pop">
              <SourceDetail source={source} />
            </div>
          </Fragment>
        );
      })}
    </>
  );
}

export function AnswerText({ text, sources, onCite }: { text: string; sources: AnswerSource[]; onCite?: (cite: number) => void }) {
  return (
    <div className="flex min-w-0 max-w-reading flex-col gap-3 text-md">
      {answerBlocks(text).map((block, i) => {
        if (block.kind === "code") {
          return (
            <pre key={i} className="max-w-full overflow-x-auto rounded-card border border-border bg-surface px-4 py-3 text-md lg:text-sm">
              <code className="block whitespace-pre font-mono text-md text-text lg:text-sm">{block.text}</code>
            </pre>
          );
        }
        if (block.kind === "list") {
          return (
            <ul key={i} className="flex list-disc flex-col gap-1 pl-6">
              {block.items.map((item, j) => (
                <li key={j} className="whitespace-pre-wrap break-words">
                  <InlineText text={item} sources={sources} onCite={onCite} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="whitespace-pre-wrap break-words">
            <InlineText text={block.text} sources={sources} onCite={onCite} />
          </p>
        );
      })}
    </div>
  );
}

interface ShownSource {
  n: number;
  id: number;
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

  return (
    <>
      <Button look="quiet" onClick={() => void copy()}>{copyLabel(state)}</Button>
      <span role="status" className="sr-only">{copyAnnouncement(state)}</span>
    </>
  );
}

export function Answer({ text, sources, used, writing, error, onStop, onRetry, onCite, about }: {
  text: string;
  sources: AnswerSource[];
  used: number[];
  writing: boolean;
  error?: string | null;
  onStop?: () => void;
  onRetry?: () => void;
  onCite?: (cite: number) => void;
  about?: string;
}): JSX.Element {
  const online = useOnline();
  const usedSet = new Set(used);
  const shownSources = sources
    .filter((s) => usedSet.has(s.n))
    .sort((a, b) => a.n - b.n);
  const shown: ShownSource[] = shownSources.map((s) => ({ n: s.n, id: s.id, info: sourceInfo(s) }));
  const surface = answerSurface({ online, text, sources, used, writing, error });
  const visibleSources = writing && usedSet.size === 0 ? sources : shownSources;
  const done = surface.kind === "one" || surface.kind === "many"
    || (surface.kind === "offline" && surface.view.kind === "done");

  return (
    <div className="flex w-full min-w-0 flex-col items-stretch text-left">
      <p role="status" className="sr-only">{answerAnnouncement(surface)}</p>
      {text.trim() !== "" && <AnswerText text={text} sources={visibleSources} onCite={onCite} />}
      {surface.kind === "loading" && surface.view.kind === "thinking" && (
        <div className="mt-2">
          <SkeletonRows rows={1} label={surface.label} />
        </div>
      )}
      {surface.kind === "loading" && (surface.view.kind === "writing" || onStop) && (
        <div className="mt-2 flex items-center gap-2">
          {surface.view.kind === "writing" && (
            <LoaderCircle aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" strokeWidth={2} />
          )}
          {onStop && <Button look="quiet" onClick={onStop}>Stop</Button>}
        </div>
      )}
      {done && shown.length > 0 && <SourceList items={shown} />}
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
              action={onRetry ? <Button look="secondary" disabled why={surface.why}>Try again</Button> : undefined}>
              {surface.body}
            </Empty>
          )}
        </div>
      )}
    </div>
  );
}
