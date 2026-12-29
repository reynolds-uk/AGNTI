// This month's spending in a small sheet: the same line, how many jobs spent, and the top jobs.
import { useEffect, useState } from "react";
import { Sheet } from "./overlays.tsx";
import { Button, Field, cx } from "./ui.tsx";
import { money } from "./dates.ts";
import { setSpendLimit } from "./spend-api.ts";
import {
  SPEND_DOLLAR_LINE,
  SPEND_LIMIT_LABEL,
  SPEND_LIMIT_LINE,
  SPEND_LIMIT_WRONG,
  SPEND_SHEET_TITLE,
  SPEND_TOP_LABEL,
  readLimit,
  spentJobsLine,
} from "./spend-model.ts";
import type { SpendSummary } from "./spend-model.ts";

function toneClass(tone: SpendSummary["tone"]): string {
  if (tone === "warning") return "text-attention";
  if (tone === "danger") return "text-danger";
  return "text-text-secondary";
}

function LimitForm({ pence, onSaved }: { pence: number; onSaved: () => void }) {
  const kept = (pence / 100).toFixed(pence % 100 === 0 ? 0 : 2);
  const [typed, setTyped] = useState(kept);
  const [wrong, setWrong] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => { setTyped(kept); }, [kept]);
  const save = async () => {
    const next = readLimit(typed);
    if (next === null) { setWrong(SPEND_LIMIT_WRONG); return; }
    setWaiting(true);
    setWrong(null);
    try { await setSpendLimit(next); onSaved(); } catch (e) { setWrong(e instanceof Error ? e.message : SPEND_LIMIT_WRONG); } finally { setWaiting(false); }
  };
  return (
    <form className="flex flex-col gap-3 border-t border-border pt-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Field label={SPEND_LIMIT_LABEL} inputMode="decimal" autoComplete="off" value={typed} error={wrong} onChange={(e) => { setTyped(e.target.value); setWrong(null); }} />
      <div><Button type="submit" look="secondary" waiting={waiting} disabled={typed.trim() === kept}>Save the limit</Button></div>
      <p className="text-sm text-text-secondary">{SPEND_LIMIT_LINE}</p>
      <p className="text-sm text-text-secondary">{SPEND_DOLLAR_LINE}</p>
    </form>
  );
}

export function SpendSheet({ open, summary, offlineNote, onClose, onOpenJob, onChanged }: {
  open: boolean;
  summary: SpendSummary | null;
  offlineNote: string | null;
  onClose: () => void;
  onOpenJob: (id: string) => void;
  /** The limit was changed, so the figures are read again. */
  onChanged?: () => void;
}) {
  return (
    <Sheet open={open && summary !== null} title={SPEND_SHEET_TITLE} onClose={onClose}>
      {summary !== null && (
        <div className="flex flex-col gap-4 pt-2">
          <p className={cx("text-md break-words", toneClass(summary.tone))}>{summary.line}</p>
          <p className="text-sm text-text-secondary">{spentJobsLine(summary.jobs)}</p>
          {summary.top.length > 0 && (
            <ul className="flex flex-col gap-1" aria-label={SPEND_TOP_LABEL}>
              {summary.top.map((job) => (
                <li key={job.id}>
                  <button type="button" onClick={() => onOpenJob(job.id)}
                    className="flex min-h-tap w-full items-center gap-3 rounded-control px-2 py-2 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
                    <span className="min-w-0 flex-1 break-words text-md text-text">{job.title}</span>
                    <span className="shrink-0 font-mono tabular text-sm text-text-secondary">{money(job.spentPence)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {summary.ais.length > 0 && (
            <ul className="flex flex-col gap-2" aria-label="AIs that are paid by use">
              {summary.ais.map((a) => <li key={a.name} className="flex items-baseline gap-3 text-md text-text"><span className="min-w-0 flex-1 break-words">{a.name}</span><span className="shrink-0 font-mono tabular text-sm text-text-secondary">{money(a.pence)}</span></li>)}
            </ul>
          )}
          {summary.ceilingPence !== null && offlineNote === null && <LimitForm pence={summary.ceilingPence} onSaved={() => onChanged?.()} />}
          {offlineNote !== null && (
            <p role="status" className="text-sm break-words text-text-secondary">{offlineNote}</p>
          )}
        </div>
      )}
    </Sheet>
  );
}
