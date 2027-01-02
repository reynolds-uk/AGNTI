// Where a project stands, at the top of its page: one sentence on what it is for, then what is going on, what is stuck, what
// comes next and what was decided. Each line opens the note it rests on. Two things that do not agree need the owner, so they
// stand on yellow.
import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { api } from "./api.ts";
import { AisWords } from "./ais-parts.tsx";
import { BRIEF_AGAIN, BRIEF_GROUPS, BRIEF_OFFER, BRIEF_TITLE, BRIEF_WRITE, BRIEF_WRITING, madeWords, writerWords } from "./project-brief-model.ts";
import type { BriefLineView, BriefView } from "./project-brief-model.ts";
import { Button, ListGroup, ListRow, SectionHeader, SkeletonRows } from "./ui.tsx";

const LOOK_MS = 2_000;
const DECIDED_SHOWN = 4;

export function ProjectBrief({ projectId, brief: given, why, onOpenItem }: {
  projectId: number; brief: BriefView;
  /** Why nothing can be asked for now, such as being offline. */
  why?: string; onOpenItem?: (id: number) => void;
}) {
  const [brief, setBrief] = useState(given);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [allDecided, setAllDecided] = useState(false);
  useEffect(() => { setBrief(given); }, [given]);
  const writing = brief.state === "writing";
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    if (!writing) return;
    // Looked at until it is written. One look that fails is not the end of the writing.
    const timer = setInterval(() => { void api.brief(projectId).then((b) => { if (live.current) setBrief(b); }).catch(() => {}); }, LOOK_MS);
    return () => clearInterval(timer);
  }, [writing, projectId]);

  const write = async (): Promise<void> => {
    setAsking(true);
    setFailed(null);
    try {
      const b = await api.writeBrief(projectId);
      if (live.current) setBrief(b);
    } catch (e) { if (live.current) setFailed(e instanceof Error ? e.message : "It could not be written. Try again."); } finally { if (live.current) setAsking(false); }
  };

  const row = (l: BriefLineView, i: number) => (
    <ListRow key={`${l.part}${i}`} title={<span className="whitespace-normal break-words">{l.text}</span>}
      onClick={l.items.length > 0 && onOpenItem ? () => onOpenItem(l.items[0]!) : undefined}
      trailing={l.items.length > 0 && onOpenItem ? <ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} /> : undefined} />
  );
  const of = (part: BriefLineView["part"]) => brief.lines.filter((l) => l.part === part);
  const goal = of("goal")[0];
  const clash = of("clash");
  const wrong = failed ?? brief.problem;
  const canWrite = brief.writer !== null;
  const empty = brief.state !== "writing" && brief.lines.length === 0;

  return (
    <section aria-label={BRIEF_TITLE} className="mb-10 flex flex-col gap-6">
      {goal && <p className="text-lg font-medium text-text break-words">{goal.text}</p>}
      {empty && (
        <div className="border-t border-border-strong pt-3">
          <SectionHeader title={BRIEF_TITLE} />
          <p className="text-md text-text-secondary">{BRIEF_OFFER}</p>
        </div>
      )}
      {clash.length > 0 && (
        <div className="rounded-card border border-border-strong p-4">
          <h2 className="text-md font-semibold">These do not agree</h2>
          <ul className="mt-1 flex flex-col gap-2">
            {clash.map((l, i) => (
              <li key={i} className="text-md break-words"><span className="marked-line">{l.text}</span>{l.items.length > 0 && onOpenItem && (
                <span className="mt-3 flex flex-wrap gap-2">{l.items.map((id, n) => <Button key={id} look="secondary" label={`Open note ${n + 1} of ${l.items.length}`} onClick={() => onOpenItem(id)}>{l.items.length === 1 ? "Open the note" : `Note ${n + 1}`}</Button>)}</span>
              )}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="brief-groups empty:hidden">
      {BRIEF_GROUPS.map(({ part, title }) => {
        const lines = of(part);
        if (lines.length === 0) return null;
        const shown = part === "decided" && !allDecided ? lines.slice(0, DECIDED_SHOWN) : lines;
        return (
          <section key={part} aria-label={title}>
            <SectionHeader title={title} />
            <ListGroup label={title}>{shown.map(row)}</ListGroup>
            {part === "decided" && lines.length > DECIDED_SHOWN && (
              <div className="mt-2 flex justify-end"><Button look="quiet" onClick={() => setAllDecided(!allDecided)}>{allDecided ? "Show fewer" : `Show all ${lines.length}`}</Button></div>
            )}
          </section>
        );
      })}
      </div>
      {writing && <SkeletonRows rows={3} label={BRIEF_WRITING} />}
      <div className="flex flex-col items-start gap-3">
        <p role="status" className={writing || (!empty && brief.madeAt !== null) ? "text-sm text-text-secondary" : "sr-only"}>
          {writing ? `${BRIEF_WRITING}. It can take a minute or two, and goes on if you leave this page.` : empty ? "" : madeWords(brief)}
        </p>
        {wrong !== null && !writing && <p role="alert" className="text-md text-danger break-words">{wrong}</p>}
        {!writing && writerWords(brief) !== "" && <p className="text-sm text-text-secondary"><AisWords words={writerWords(brief)} /></p>}
        {!writing && canWrite && (
          <Button look={empty ? "primary" : "secondary"} waiting={asking} onClick={() => { void write(); }} disabled={why !== undefined} why={why}>{empty ? BRIEF_WRITE : BRIEF_AGAIN}</Button>
        )}
      </div>
    </section>
  );
}
