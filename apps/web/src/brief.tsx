// The brief card: the greeting, the headline and the lines for each section.
import { BRIEF_RETRY_LABEL, briefAnnouncement, briefSurface } from "./brief-model.ts";
import type { Brief, BriefView } from "./brief-model.ts";
import { CloudOff, Sun } from "lucide-react";
import { Button, Empty, ErrorState, SectionHeader, SkeletonRows, useOnline } from "./ui.tsx";
import { useShownLoading } from "./use-shown-loading.ts";

function BriefContent({ view, plain }: { view: BriefView; plain?: boolean }) {
  if (plain && view.sections.length === 0) return null;
  return (
    <section aria-label="The brief">
      {!plain && <h2 className="break-words text-xl">{view.headline}</h2>}
      {view.time && !plain && <p className="text-sm mt-1 text-text-secondary">Written {view.time}</p>}
      {view.sections.length > 0 && (
        <div className={plain ? "flex flex-col gap-6" : "mt-4 flex flex-col gap-6"}>
          {view.sections.map((section, i) => (
            <section key={i} className="flex flex-col">
              <SectionHeader title={section.title} count={section.lines.length + section.more} />
              <ul className="flex flex-col gap-1">
                {section.lines.map((line, j) => (
                  <li key={j} className="min-w-0 break-words text-md text-text">{line}</li>
                ))}
              </ul>
              {section.more > 0 && (
                <p className="text-md mt-2 text-text-tertiary">and {section.more} more</p>
              )}
            </section>
          ))}
        </div>
      )}
    </section>
  );
}

export function BriefCard({ brief, now, loading, error, onRetry, groupTitles, hideEmpty, plain }: {
  brief: Brief | null;
  now: Date;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  groupTitles?: string[];
  hideEmpty?: boolean;
  /** Without its headline, where the page has already said it. */
  plain?: boolean;
}) {
  const online = useOnline();
  const shownLoading = useShownLoading(loading);
  const state = briefSurface({ online, brief, now, loading: loading || shownLoading, error, groupTitles });
  if (hideEmpty && state.kind === "empty") return null;
  return (
    <>
      <p role="status" className="sr-only">{briefAnnouncement(state)}</p>
      {state.kind === "offline" && (
        <Empty icon={CloudOff} title={state.title}
          action={
            <Button look="secondary" disabled why={state.why}>
              {BRIEF_RETRY_LABEL}<span className="sr-only">{". "}{state.why}</span>
            </Button>
          }>
          {state.body}
        </Empty>
      )}
      {state.kind === "loading" && shownLoading && <SkeletonRows rows={4} label={state.label} />}
      {state.kind === "error" && (
        <ErrorState title={state.title} reason={state.reason} onRetry={onRetry} />
      )}
      {state.kind === "empty" && (
        <Empty icon={Sun} title={state.title}>{state.body}</Empty>
      )}
      {(state.kind === "one" || state.kind === "many") && <BriefContent view={state.view} plain={plain} />}
    </>
  );
}
