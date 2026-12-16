import type { JSX } from "react";
import { CircleAlert, LoaderCircle } from "lucide-react";
import { Sources } from "./overlays.tsx";
import type { SourceInfo } from "./overlays.tsx";
import { Button } from "./ui.tsx";
import { splitCitations } from "./cite-split.ts";
import { answerView } from "./answer-state.ts";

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
    locator: s.source.locator,
    kind,
    origin: s.origin,
    at: new Date(s.at),
    passage: s.passage,
  };
}

export function Answer({ text, sources, used, writing, error, onStop, onRetry }: {
  text: string;
  sources: AnswerSource[];
  used: number[];
  writing: boolean;
  error?: string | null;
  onStop?: () => void;
  onRetry?: () => void;
}): JSX.Element {
  const usedSet = new Set(used);
  const shown = sources
    .filter((s) => usedSet.has(s.n))
    .sort((a, b) => a.n - b.n)
    .map(sourceInfo);
  const view = answerView({ text, writing, error });

  return (
    <div className="flex w-full flex-col items-stretch text-left">
      <div className="text-md w-full whitespace-pre-wrap break-words">{splitCitations(text, sources.length).map((part, i) => "text" in part
        ? part.text
        : <span key={i} className="cite">{part.cite}</span>)}</div>
      {(view.kind === "thinking" || view.kind === "writing") && (
        <div className="mt-2 flex items-center gap-2">
          <LoaderCircle aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" strokeWidth={2} />
          {view.kind === "thinking" && (
            <span role="status" className="text-sm text-text-secondary">{view.words}</span>
          )}
          {onStop && <Button look="quiet" onClick={onStop}>Stop</Button>}
        </div>
      )}
      {view.kind === "done" && <Sources items={shown} />}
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
