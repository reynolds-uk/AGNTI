import { useEffect, useState } from "react";
import { jobDetail } from "./job-detail-model.ts";
import type { JobDetailInput } from "./job-detail-model.ts";
import { Dialog, Sheet } from "./overlays.tsx";
import { Button } from "./ui.tsx";

const STATE_LOOKS: Record<string, { look: string; dot: string }> = {
  "Waiting to start": { look: "bg-surface-selected text-text-secondary", dot: "size-2 rounded-pill border border-text-tertiary" },
  Working: { look: "bg-accent-bg text-accent", dot: "size-2 rounded-pill bg-accent pulse" },
  "Needs you": { look: "bg-attention-bg text-attention", dot: "size-2 rounded-pill bg-attention" },
  Stopping: { look: "bg-surface-selected text-text-secondary", dot: "size-2 bg-text-tertiary pulse" },
  Passed: { look: "bg-ok-bg text-ok", dot: "size-2 rounded-pill bg-ok-dot" },
  Failed: { look: "bg-danger-bg text-danger", dot: "size-2 rounded-pill bg-danger" },
  Stopped: { look: "bg-surface-selected text-text-secondary", dot: "size-2 bg-text-tertiary" },
};

const DEFAULT_LOOK = { look: "bg-surface-selected text-text-secondary", dot: "size-2 rounded-pill bg-text-tertiary" };

export function JobDetailSheet({ job, open, onClose, onStop, now }: {
  job: JobDetailInput | null;
  open: boolean;
  onClose: () => void;
  onStop: () => Promise<void>;
  now: Date;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirming(false);
      setError(null);
    }
  }, [open]);

  if (!job) return null;

  const detail = jobDetail(job, now);
  const pill = STATE_LOOKS[detail.state] ?? DEFAULT_LOOK;
  const percent = Math.round(detail.spentShare * 100);

  const stop = async () => {
    setConfirming(false);
    setBusy(true);
    setError(null);
    try {
      await onStop();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Sheet open={open} title={detail.title} onClose={onClose}
        footer={(detail.canStop || busy) && (
          <Button look="danger" waiting={busy} onClick={() => setConfirming(true)}>Stop</Button>
        )}>
        <div className="flex flex-col gap-3 pt-2">
          <span className={`inline-flex h-5 w-fit shrink-0 items-center gap-1 rounded-pill px-2 text-xs ${pill.look}`}>
            <span aria-hidden className={pill.dot} />{detail.state}
          </span>
          <ul className="flex flex-col gap-1 text-sm text-text-secondary">
            {detail.lines.map((line, i) => <li key={i}>{line}</li>)}
          </ul>
          <div role="progressbar" aria-label="Share of budget spent" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
            className="h-1 w-full overflow-hidden rounded-pill bg-surface-selected">
            <div className="h-full rounded-pill bg-accent" style={{ width: `${percent}%` }} />
          </div>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </div>
      </Sheet>
      <Dialog open={confirming} danger title="Stop this job?" body="What it has spent stays spent."
        action="Stop job" onAction={() => { void stop(); }} onCancel={() => setConfirming(false)} />
    </>
  );
}
