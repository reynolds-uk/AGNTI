// This month's spending in a small sheet: the same line, how many jobs spent, and the top jobs.
import { Sheet } from "./overlays.tsx";
import { cx } from "./ui.tsx";
import { money } from "./dates.ts";
import {
  SPEND_SHEET_TITLE,
  SPEND_TOP_LABEL,
  spentJobsLine,
} from "./spend-model.ts";
import type { SpendSummary } from "./spend-model.ts";

function toneClass(tone: SpendSummary["tone"]): string {
  if (tone === "warning") return "text-attention";
  if (tone === "danger") return "text-danger";
  return "text-text-secondary";
}

export function SpendSheet({ open, summary, offlineNote, onClose, onOpenJob }: {
  open: boolean;
  summary: SpendSummary | null;
  offlineNote: string | null;
  onClose: () => void;
  onOpenJob: (id: string) => void;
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
          {offlineNote !== null && (
            <p role="status" className="text-sm break-words text-text-secondary">{offlineNote}</p>
          )}
        </div>
      )}
    </Sheet>
  );
}
