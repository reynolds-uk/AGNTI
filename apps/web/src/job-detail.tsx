import { useEffect, useId, useState } from "react";
import { CloudOff, ListChecks } from "lucide-react";
import {
  JOB_DETAIL_RETRY_LABEL,
  JOB_DETAIL_SEND_OFFLINE_BODY,
  JOB_DETAIL_SENT_WHY,
  JOB_DETAIL_STOPPING_WHY,
  jobDetailAnnouncement,
  jobDetailSurface,
} from "./job-detail-model.ts";
import type { JobApproval, JobDetailInput } from "./job-detail-model.ts";
import { JobSteps } from "./job-steps.tsx";
import { WrongButton } from "./feedback-button.tsx";
import { Dialog, Sheet } from "./overlays.tsx";
import { Button, Empty, ErrorState, SectionHeader, SkeletonRows, StatusPill, cx, fieldBase, useOnline } from "./ui.tsx";
import { getJob } from "./work-api.ts";
import { BudgetBar } from "./work.tsx";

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
  const [extra, setExtra] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const redirectId = useId();
  const online = useOnline();
  const jobId = job ? (job as JobDetailInput & { id?: string }).id ?? null : null;

  useEffect(() => {
    if (!open || !jobId) return;
    let cancelled = false;
    setApprovals([]);
    setSteps([]);
    setLoadError(null);
    setExtra("loading");
    getJob(jobId)
      .then((result) => {
        if (cancelled) return;
        setApprovals(result.approvals as unknown as JobApproval[]);
        setSteps(result.steps ?? []);
        setExtra("ready");
      })
      .catch((cause) => {
        if (cancelled) return;
        setLoadError(cause instanceof Error && cause.message ? cause.message : null);
        setExtra("error");
      });
    return () => {
      cancelled = true;
    };
  }, [open, jobId, tries]);

  useEffect(() => {
    if (!open) {
      setConfirming(false);
      setError(null);
      setRedirectOpen(false);
      setInstruction("");
      setRedirectError(null);
      setRedirecting(false);
      setSent(false);
      setLoadError(null);
      setApprovals([]);
      setSteps([]);
      setExtra("loading");
    }
  }, [open]);

  useEffect(() => {
    if (!online) setConfirming(false);
  }, [online]);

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

  const surface = jobDetailSurface({
    online,
    loading: extra === "loading",
    error: extra === "error" ? loadError ?? "" : null,
    job,
    approvals,
    steps,
    now,
  });
  const detail = surface.detail;
  const ended = job.status === "passed" || job.status === "failed" || job.status === "stopped";
  const hasFooter = detail.canStop || detail.canRedirect || busy;
  const offlineWhy = surface.kind === "offline" ? surface.why : undefined;

  const retry = () => {
    setLoadError(null);
    setExtra("loading");
    setTries((n) => n + 1);
  };

  const stop = async () => {
    setConfirming(false);
    if (!online) return;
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
    if (!online) return;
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
        footer={hasFooter && (
          <>
            {detail.canRedirect && (
              <Button look="secondary" onClick={() => setRedirectOpen(true)}
                disabled={busy || !online}
                why={!online ? offlineWhy : busy ? JOB_DETAIL_STOPPING_WHY : undefined}>Redirect</Button>
            )}
            {(detail.canStop || busy) && (
              <Button look="danger" waiting={busy} onClick={() => setConfirming(true)}
                disabled={busy || !online} why={!online ? offlineWhy : undefined}>Stop</Button>
            )}
          </>
        )}>
        <div className="flex flex-col gap-3 pt-2">
          <p role="status" className="sr-only">{jobDetailAnnouncement(surface)}</p>
          <span className="w-fit"><StatusPill status={job.status} /></span>
          <ul className="flex flex-col gap-1 text-md text-text-secondary">
            {detail.lines.map((line, i) => <li key={i}>{line}</li>)}
          </ul>
          <BudgetBar spent={job.spentPence} budget={job.budgetPence} />
          {surface.kind === "offline" && (
            <Empty icon={CloudOff} title={surface.title}
              action={<Button look="secondary" disabled why={surface.why}>
                {JOB_DETAIL_RETRY_LABEL}<span className="sr-only">{". "}{surface.why}</span>
              </Button>}>
              {surface.body}
            </Empty>
          )}
          {surface.kind === "loading" && <SkeletonRows rows={2} label={surface.label} />}
          {surface.kind === "error" && (
            <ErrorState title={surface.title} reason={surface.reason} onRetry={retry} />
          )}
          {surface.kind === "empty" && (
            <section aria-label="Steps">
              <SectionHeader title="Steps" count={steps.length} />
              <Empty icon={ListChecks} title={surface.title}
                action={<Button look="secondary" onClick={retry}>{surface.action}</Button>}>
                {surface.body}
              </Empty>
            </section>
          )}
          {(surface.kind === "one" || surface.kind === "many") && (
            <>
              {surface.approvals.length > 0 && (
                <div className="flex flex-col gap-2">
                  <SectionHeader title="Approvals" count={surface.approvals.length} />
                  <ul className="flex flex-col gap-1 text-md text-text-secondary">
                    {surface.approvals.map((line, i) => <li key={i}>{line}</li>)}
                  </ul>
                </div>
              )}
              <JobSteps steps={steps} now={now} onCheckAgain={retry} />
            </>
          )}
          {error && <p role="alert" className="text-md text-danger">{error}</p>}
          {ended && <WrongButton kind="job" about={job.title} />}
        </div>
        {open && !hasFooter && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
      </Sheet>
      <Dialog open={confirming} danger title="Stop this job?" body="What it has spent stays spent."
        action="Stop job" onAction={() => { void stop(); }} onCancel={() => setConfirming(false)} />
      <Sheet open={redirectOpen} title="Redirect" onClose={closeRedirect}
        footer={<Button wide waiting={redirecting} disabled={sent || !online}
          why={!online ? offlineWhy : sent ? JOB_DETAIL_SENT_WHY : undefined}
          onClick={() => { void redirect(); }}>{sent ? "Sent" : "Send"}</Button>}>
        <div className="flex flex-col gap-2 pt-2">
          <p id={`${redirectId}-status`} role="status" className="sr-only">{redirecting ? "Sending the instruction." : sent ? "Instruction sent." : ""}</p>
          <label htmlFor={redirectId} className="text-sm font-medium text-text">What should it do instead?</label>
          <textarea id={redirectId} value={instruction} onChange={(e) => setInstruction(e.target.value)}
            maxLength={2000} disabled={redirecting || sent}
            aria-describedby={redirecting || sent ? `${redirectId}-status` : undefined}
            className={cx(fieldBase, "min-h-28 py-2 border-border-control")} />
          {!online && <p role="status" className="text-md text-text-secondary">{JOB_DETAIL_SEND_OFFLINE_BODY}</p>}
          {redirectError && <p role="alert" className="text-md text-danger">{redirectError}</p>}
        </div>
      </Sheet>
    </>
  );
}
