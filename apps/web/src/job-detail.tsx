// Design: state and the job title come first, with the result or what needs a yes, then steps, then spend.
// Design: progress and spend sit under named headings instead of look-alike rows with no groups.
// Design: the Steps heading counts the rows below it, including the earlier-steps row.
// Design: job titles wrap to two lines in the sheet body, and the sheet heading is a short fixed label so no title is cut.
// Design: the empty steps state and the offline state are one quiet row rather than a large card with its own button.
// Design: only one primary action shows at a time: the Stop dialog, the Redirect sheet or the detail footer, never two together.
// Design: the spend figure sits under its Spend heading and the progress bar is labelled, so every figure says what it measures.
import { useEffect, useId, useState } from "react";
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
import { Button, ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows, StatusPill, cx, fieldBase, useOnline } from "./ui.tsx";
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
  const hasFooter = !redirectOpen && !confirming && (detail.canStop || detail.canRedirect || busy);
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
      <Sheet open={open} title="Job detail" onClose={onClose}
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
        <div className="flex flex-col gap-4 pt-2">
          <p role="status" className="sr-only">{jobDetailAnnouncement(surface)}</p>
          <header className="flex flex-col gap-2">
            <span className="w-fit"><StatusPill status={job.status} /></span>
            <h3 className="line-clamp-2 whitespace-normal break-words text-lg font-medium text-text">{detail.title}</h3>
          </header>
          {surface.kind === "offline" && (
            <ListGroup label="Job detail">
              <ListRow
                title={<span className="line-clamp-2 whitespace-normal break-words">{surface.title}</span>}
                line={surface.body}
                trailing={<Button look="secondary" disabled why={surface.why}>
                  {JOB_DETAIL_RETRY_LABEL}<span className="sr-only">{". "}{surface.why}</span>
                </Button>} />
            </ListGroup>
          )}
          {surface.kind === "loading" && <SkeletonRows rows={2} label={surface.label} />}
          {surface.kind === "error" && (
            <ErrorState title={surface.title} reason={surface.reason} onRetry={retry} />
          )}
          {detail.resultLines.length > 0 && (
            <section aria-label="Result">
              <SectionHeader title="Result" />
              <ul className="flex flex-col gap-1 text-md text-text">
                {detail.resultLines.map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            </section>
          )}
          {(surface.kind === "one" || surface.kind === "many") && surface.approvals.length > 0 && (
            <section aria-label="Approvals">
              <SectionHeader title="Approvals" count={surface.approvals.length} />
              <ul className="flex flex-col gap-1 text-md text-text-secondary">
                {surface.approvals.map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            </section>
          )}
          {(detail.nowLine !== null || detail.timeLine !== null) && (
            <section aria-label="Progress">
              <SectionHeader title="Progress" />
              <ul className="flex flex-col gap-1 text-md text-text-secondary">
                {detail.nowLine !== null && <li>{detail.nowLine}</li>}
                {detail.timeLine !== null && <li>{detail.timeLine}</li>}
              </ul>
            </section>
          )}
          {(surface.kind === "empty" || surface.kind === "one" || surface.kind === "many") && (
            <JobSteps steps={steps} now={now} onCheckAgain={retry} />
          )}
          <section aria-label="Spend">
            <SectionHeader title="Spend" />
            <BudgetBar spent={job.spentPence} budget={job.budgetPence} />
          </section>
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
