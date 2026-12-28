import { useEffect, useRef, useState } from "react";
import type { JSX } from "react";
import { Check, CircleAlert, CloudOff, Copy, LoaderCircle, MessageSquare } from "lucide-react";
import { SourceChip } from "./overlays.tsx";
import type { SourceInfo } from "./overlays.tsx";
import { Button, Empty, ErrorState, IconButton, SkeletonRows, Tag, useOnline } from "./ui.tsx";
import { splitCitations } from "./cite-split.ts";
import { answerAnnouncement, answerSurface } from "./answer-state.ts";
import { answerPlainText, COPY_WORDS_MS, copyAnnouncement, copyLabel, copyStateAfter } from "./copy-model.ts";
import type { CopyState } from "./copy-model.ts";
import { shortDay } from "./dates.ts";
import { WrongButton } from "./feedback-button.tsx";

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

function AnswerText({ text, sources, onCite }: {
  text: string;
  sources: AnswerSource[];
  onCite: (n: number) => void;
}) {
  const byNumber = new Map(sources.map((s) => [s.n, s]));
  return (
    <div className="text-md w-full whitespace-pre-wrap break-words">{splitCitations(text, sources.length).map((part, i) => {
      if ("text" in part) return part.text;
      const source = byNumber.get(part.cite);
      if (!source) return null;
      const kind = KIND_WORD[source.kind] ?? "Source";
      const date = shortDay(new Date(source.at));
      return (
        <button key={i} type="button" onClick={() => onCite(part.cite)}
          aria-label={`Source: ${kind}, ${date}`}
          className="relative inline-flex items-center rounded-pill align-baseline transition-colors duration-fast ease-out hover:[&>span]:bg-surface-hover active:[&>span]:bg-surface-selected focus-visible:-outline-offset-2 before:absolute before:inset-x-0 before:-inset-y-3 before:content-['']">
          <Tag>{kind}{"\u2009"}{date}</Tag>
        </button>
      );
    })}</div>
  );
}

function SourceList({ items }: { items: SourceInfo[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <span aria-hidden className="text-xs text-text-tertiary">Sources</span>
      <ul aria-label="Sources" className="flex flex-wrap items-center gap-2 [&>li>button]:min-w-tap">
        {items.map((s, i) => (
          <li key={i}><SourceChip source={s} number={items.length > 1 ? i + 1 : undefined} /></li>
        ))}
      </ul>
    </div>
  );
}

function CopyButton({ text, sources, used }: { text: string; sources: AnswerSource[]; used: number[] }) {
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

  const Icon = state === "copied" ? Check : state === "failed" ? CircleAlert : Copy;
  return (
    <>
      <IconButton icon={Icon} label={copyLabel(state)} tone={state === "failed" ? "text-danger" : undefined}
        onClick={() => void copy()} />
      <span role="status" className="sr-only">{copyAnnouncement(state)}</span>
    </>
  );
}

export function Answer({ text, sources, used, writing, error, onStop, onRetry, about }: {
  text: string;
  sources: AnswerSource[];
  used: number[];
  writing: boolean;
  error?: string | null;
  onStop?: () => void;
  onRetry?: () => void;
  about?: string;
}): JSX.Element {
  const online = useOnline();
  const sourcesList = useRef<HTMLDivElement>(null);
  const usedSet = new Set(used);
  const shownSources = sources
    .filter((s) => usedSet.has(s.n))
    .sort((a, b) => a.n - b.n);
  const shown = shownSources.map(sourceInfo);
  const surface = answerSurface({ online, text, sources, used, writing, error });
  const done = surface.kind === "one" || surface.kind === "many"
    || (surface.kind === "offline" && surface.view.kind === "done");

  const openSource = (n: number) => {
    const index = shownSources.findIndex((s) => s.n === n);
    if (index < 0) return;
    sourcesList.current?.querySelectorAll<HTMLButtonElement>("button[popovertarget]")[index]?.click();
  };

  return (
    <div className="flex w-full flex-col items-stretch text-left">
      <p role="status" className="sr-only">{answerAnnouncement(surface)}</p>
      {text.trim() !== "" && <AnswerText text={text} sources={sources} onCite={openSource} />}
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
      {done && shown.length > 0 && (
        <div ref={sourcesList}><SourceList items={shown} /></div>
      )}
      {done && (
        <div className="mt-2 flex flex-wrap items-start gap-2">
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
              <span><span className="font-medium text-text">{surface.title}.</span> {surface.body}</span>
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
