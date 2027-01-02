// Your AIs: how much each was used and for what, what to do about it, and the share AGNTI may take by itself.
import { useEffect, useState } from "react";
import { ChevronRight, Gauge, PiggyBank } from "lucide-react";
import { getUse, setUseShare } from "./ais-api.ts";
import { AiMark, ChoiceRow, Choices, Part, useWork, Wrong } from "./ais-parts.tsx";
import { LOCAL_AI_NAME } from "./ais-model.ts";
import { openAddress } from "./address.ts";
import { useKeptPage } from "./kept-page.ts";
import { Sheet } from "./overlays.tsx";
import { ListGroup, ListRow, SectionHeader } from "./ui.tsx";
import * as M from "./ai-use-model.ts";
import type { UseView } from "./ai-use-model.ts";
import { getSpend } from "./spend-api.ts";
import { spendSummary } from "./spend-model.ts";
import type { SpendMonth } from "./spend-model.ts";
import { SpendSheet } from "./spend-sheet.tsx";
import { workJobAddress } from "./work-focus-model.ts";

const CHEVRON = <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />;

/** The limit for the AIs that bill each use, and what they took this month. Only for whoever has one. */
function LimitRow() {
  const [month, setMonth] = useKeptPage<SpendMonth>("spend");
  const [open, setOpen] = useState(false);
  const look = (): void => { void getSpend().then(setMonth).catch(() => { /* what is shown stays */ }); };
  useEffect(look, []);
  const spend = spendSummary(month);
  if (spend === null) return null;
  return (
    <>
      <ListRow title="Monthly limit" line={spend.line} leading={<span className="flex size-8 items-center justify-center"><PiggyBank aria-hidden className="size-5 text-text-secondary" strokeWidth={1.75} /></span>} trailing={CHEVRON} onClick={() => setOpen(true)} />
      <SpendSheet open={open} summary={spend} offlineNote={null} onClose={() => setOpen(false)} onChanged={look} onOpenJob={(id) => openAddress(workJobAddress(id))} />
    </>
  );
}

export function UseSection({ first = false, billed = false }: { first?: boolean; /** An AI that is paid by use is connected. */ billed?: boolean }) {
  const [use, setUse] = useKeptPage<UseView>("use");
  const [lost, setLost] = useState<string | null>(null);
  const [open, setOpen] = useState(first);
  const { doing, wrong, run } = useWork();
  useEffect(() => {
    let live = true;
    void getUse().then((v) => { if (live) setUse(v); }).catch((e: unknown) => { if (live) setLost(e instanceof Error ? e.message : "This could not be read."); });
    return () => { live = false; };
  }, []);
  if (use === null) return lost === null ? null : <section className="flex min-w-0 flex-col"><SectionHeader title={M.USE_TITLE} /><Wrong words={lost} /></section>;
  const ais = M.usedAis(use).filter((a) => a.name !== LOCAL_AI_NAME);
  return (
    <section className="flex min-w-0 flex-col">
      <SectionHeader title={M.USE_TITLE} />
      {use.advice.length > 0 && <ul aria-label="What to do" className="mb-4 flex flex-col gap-2">{use.advice.map((a) => <li key={a} className="break-words rounded-card border border-border bg-attention-bg px-4 py-3 text-md text-text">{a}</li>)}</ul>}
      {ais.length === 0 && <p className="mb-3 text-md text-text-secondary">{M.USE_NONE}</p>}
      <ListGroup label={M.USE_TITLE}>
        {ais.map((a) => <ListRow key={a.id} title={a.name} line={a.rest !== null ? M.restWords(a.rest) : M.useLine(a)} leading={<AiMark ai={{ kind: "tool", name: a.name }} />}
          trailing={<span className="whitespace-nowrap text-sm tabular-nums text-text-secondary">{M.questionsWords(M.useTotal(a))}</span>} />)}
        <ListRow title={M.SHARE_TITLE} line={M.shareWords(use.share)} leading={<span className="flex size-8 items-center justify-center"><Gauge aria-hidden className="size-5 text-text-secondary" strokeWidth={1.75} /></span>} trailing={CHEVRON} onClick={() => setOpen(true)} />
        {billed && <LimitRow />}
      </ListGroup>
      {ais.length > 0 && <p className="mt-2 text-sm text-text-secondary">{M.USE_WHAT}</p>}
      <Sheet open={open} title={M.SHARE_TITLE} onClose={() => setOpen(false)}>
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <p className="text-md text-text-secondary">{M.SHARE_WHAT}</p>
            <Choices label={M.SHARE_TITLE}>
              {use.shares.map((n) => <ChoiceRow key={n} on={n === use.share} waiting={doing === String(n)} title={M.shareWords(n)} onPick={() => { void run(String(n), async () => setUse(await setUseShare(n))); }} />)}
            </Choices>
            {wrong !== null && <Wrong words={wrong} />}
          </div>
          {use.jobs.some((j) => j.took > 0) && (
            <Part title="Standing jobs in the last 30 days">
              <ListGroup label="Standing jobs in the last 30 days">
                {use.jobs.filter((j) => j.took > 0).map((j) => <ListRow key={j.id} title={j.title} line={j.unread > 0 ? `${j.unread} not read yet` : undefined} trailing={<span className="whitespace-nowrap text-sm tabular-nums text-text-secondary">{M.questionsWords(j.took)}</span>} onClick={() => openAddress(`/chat/${j.chatId}`)} />)}
              </ListGroup>
            </Part>
          )}
        </div>
      </Sheet>
    </section>
  );
}
