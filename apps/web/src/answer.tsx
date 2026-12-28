import { useEffect, useRef, useState } from "react";
import type { JSX } from "react";
import { Check, CircleAlert, Copy, LoaderCircle } from "lucide-react";
import { Sources } from "./overlays.tsx";
import type { SourceInfo } from "./overlays.tsx";
import { Button, IconButton, Tag } from "./ui.tsx";
import { splitCitations } from "./cite-split.ts";
import { answerView } from "./answer-state.ts";
import { answerPlainText, COPY_WORDS_MS, copyLabel, copyStateAfter } from "./copy-model.ts";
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

  const label = state === "idle" ? "Copy answer" : copyLabel(state);

  return (
    <IconButton icon={state === "copied" ? Check : Copy} label={label} onClick={() => void copy()} />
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
  const sourcesList = useRef<HTMLDivElement>(null);
  const usedSet = new Set(used);
  const shownSources = sources
    .filter((s) => usedSet.has(s.n))
    .sort((a, b) => a.n - b.n);
  const shown = shownSources.map(sourceInfo);
  const byNumber = new Map(sources.map((s) => [s.n, s]));
  const view = answerView({ text, writing, error });

  const openSource = (n: number) => {
    const index = shownSources.findIndex((s) => s.n === n);
    if (index < 0) return;
    sourcesList.current?.querySelectorAll<HTMLButtonElement>("button[popovertarget]")[index]?.click();
  };

  return (
    <div className="flex w-full flex-col items-stretch text-left">
      <div className="text-md w-full whitespace-pre-wrap break-words">{splitCitations(text, sources.length).map((part, i) => {
        if ("text" in part) return part.text;
        const source = byNumber.get(part.cite);
        if (!source) return null;
        const kind = KIND_WORD[source.kind] ?? "Source";
        const date = shortDay(new Date(source.at));
        return (
          <button key={i} type="button" onClick={() => openSource(part.cite)}
            aria-label={`Source: ${kind}, ${date}`}
            className="relative inline-flex items-center rounded-pill align-baseline transition-colors duration-fast ease-out hover:[&>span]:bg-surface-hover active:[&>span]:bg-surface-selected focus-visible:-outline-offset-2 before:absolute before:inset-x-0 before:-inset-y-3 before:content-['']">
            <Tag>{kind}{"\u2009"}{date}</Tag>
          </button>
        );
      })}</div>
      {(view.kind === "thinking" || view.kind === "writing") && (
        <div className="mt-2 flex items-center gap-2">
          <LoaderCircle aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" strokeWidth={2} />
          {view.kind === "thinking" && (
            <span role="status" className="text-sm text-text-secondary">{view.words}</span>
          )}
          {onStop && <Button look="quiet" onClick={onStop}>Stop</Button>}
        </div>
      )}
      {view.kind === "done" && shown.length > 0 && (
        <div ref={sourcesList}><Sources items={shown} /></div>
      )}
      {view.kind === "done" && (
        <div className="mt-2 flex flex-wrap items-start gap-2">
          <CopyButton text={text} sources={sources} used={used} />
          {about && <WrongButton kind="answer" about={about.slice(0, 120)} />}
        </div>
      )}
      {(view.kind === "error" || view.kind === "empty") && (
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-sm text-danger">
          <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
          <span className="min-w-0 flex-1">{view.words}</span>
          {onRetry && <Button look="quiet" onClick={onRetry}>Try again</Button>}
        </div>
      )}
    </div>
  );
}
