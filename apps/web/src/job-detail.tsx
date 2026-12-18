import { useEffect, useId, useState } from "react";
import { jobDetail } from "./job-detail-model.ts";
import type { JobApproval, JobDetailInput } from "./job-detail-model.ts";
import { JobSteps } from "./job-steps.tsx";
import { WrongButton } from "./feedback-button.tsx";
import { Dialog, Sheet } from "./overlays.tsx";
import { Button, SectionHeader, cx, fieldBase } from "./ui.tsx";
import { getJob } from "./work-api.ts";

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

export function JobDetailSheet({ job, open, onClose, onStop, onRedirect, now }: {
  job: JobDetailInput | null;
  open: boolean;
  onClose: () => void;
  onStop: () => Promise<void>;
  onRedirect: (text: string) => Promise<void>;
  now: Date;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [redirectOpen, setRedirectOpen] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [redirecting, setRedirecting] = useState(false);
  const [redirectError, setRedirectError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [approvals, setApprovals] = useState<JobApproval[]>([]);
  const [steps, setSteps] = useState<{ at: string; line: string }[]>([]);
  const redirectId = useId();
  const jobId = job ? (job as JobDetailInput & { id?: string }).id ?? null : null;

  useEffect(() => {
    if (!open || !jobId) return;
    let cancelled = false;
    setApprovals([]);
    setSteps([]);
    getJob(jobId)
      .then((result) => {
        if (cancelled) return;
        setApprovals(result.approvals as unknown as JobApproval[]);
        setSteps(result.steps ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, jobId]);

  useEffect(() => {
    if (!open) {
      setConfirming(false);
      setError(null);
      setRedirectOpen(false);
      setInstruction("");
      setRedirectError(null);
      setRedirecting(false);
      setSent(false);
    }
  }, [open]);

  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => {
      setRedirectOpen(false);
      setInstruction("");
      setRedirectError(null);
      setSent(false);
    }, 1000);
    return () => clearTimeout(t);
  }, [sent]);

  if (!job) return null;

  const detail = jobDetail({ ...job, approvals }, now);
  const pill = STATE_LOOKS[detail.state] ?? DEFAULT_LOOK;
  const percent = Math.round(detail.spentShare * 100);
  const ended = job.status === "passed" || job.status === "failed" || job.status === "stopped";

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

  const redirect = async () => {
    setRedirectError(null);
    setRedirecting(true);
    try {
      await onRedirect(instruction);
      setRedirecting(false);
      setSent(true);
    } catch (e) {
      setRedirecting(false);
      setRedirectError(e instanceof Error && e.message ? e.message : String(e));
    }
  };

  const closeRedirect = () => {
    if (redirecting) return;
    setRedirectOpen(false);
    setInstruction("");
    setRedirectError(null);
    setSent(false);
  };

  return (
    <>
      <Sheet open={open} title={detail.title} onClose={onClose}
        footer={(detail.canStop || detail.canRedirect || busy) && (
          <>
            {detail.canRedirect && <Button look="secondary" onClick={() => setRedirectOpen(true)} disabled={busy}>Redirect</Button>}
            {(detail.canStop || busy) && <Button look="danger" waiting={busy} onClick={() => setConfirming(true)}>Stop</Button>}
          </>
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
          {detail.approvalLines.length > 0 && (
            <div className="flex flex-col gap-2">
              <SectionHeader title="Approvals" count={detail.approvalLines.length} />
              <ul className="flex flex-col gap-1 text-sm text-text-secondary">
                {detail.approvalLines.map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            </div>
          )}
          <JobSteps steps={steps} now={now} />
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          {ended && <WrongButton kind="job" about={job.title} />}
        </div>
      </Sheet>
      <Dialog open={confirming} danger title="Stop this job?" body="What it has spent stays spent."
        action="Stop job" onAction={() => { void stop(); }} onCancel={() => setConfirming(false)} />
      <Sheet open={redirectOpen} title="Redirect" onClose={closeRedirect}
        footer={<Button wide waiting={redirecting} disabled={sent} onClick={() => { void redirect(); }}>{sent ? "Sent" : "Send"}</Button>}>
        <div className="flex flex-col gap-2 pt-2">
          <label htmlFor={redirectId} className="text-sm font-medium text-text">What should it do instead?</label>
          <textarea id={redirectId} value={instruction} onChange={(e) => setInstruction(e.target.value)}
            maxLength={2000} disabled={redirecting || sent}
            className={cx(fieldBase, "min-h-28 py-2 border-border-control")} />
          {redirectError && <p role="alert" className="text-sm text-danger">{redirectError}</p>}
        </div>
      </Sheet>
    </>
  );
}
