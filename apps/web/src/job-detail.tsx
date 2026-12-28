// Design: state and the job title come first, with the result or what needs a yes, then steps, then spend.
// Design: progress and spend sit under named headings instead of look-alike rows with no groups.
// Design: the Steps heading counts the rows below it, including the earlier-steps row.
// Design: job titles wrap to two lines in the sheet body, and the sheet heading is a short fixed label so no title is cut.
// Design: the empty steps state and the offline state are one quiet row rather than a large card with its own button.
// Design: only one primary action shows at a time: the Stop dialog, the Redirect sheet or the detail footer, never two together.
// Design: the spend figure sits under its Spend heading and the progress bar is labelled, so every figure says what it measures.
import { useEffect, useId, useState } from "react";
import { ListChecks } from "lucide-react";
import {
  JOB_DETAIL_ERROR_REASON,
  JOB_DETAIL_RETRY_LABEL,
  JOB_DETAIL_SEND_OFFLINE_BODY,
  JOB_DETAIL_SENT_WHY,
  JOB_DETAIL_STOPPING_WHY,
  jobDetailAnnouncement,
  jobDetailSurface,
} from "./job-detail-model.ts";
import type { JobDetailInput } from "./job-detail-model.ts";
import { stepLines } from "./job-steps-model.ts";
import { stepsSurface } from "./job-steps-model.ts";
import type { Step } from "./job-steps-model.ts";
import { WrongButton } from "./feedback-button.tsx";
import { Dialog, Sheet } from "./overlays.tsx";
import { Button, ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows, StatusPill, Tag, cx, fieldBase, useOnline } from "./ui.tsx";
import { getJob } from "./work-api.ts";
import type { JobDetail as ApiJobDetail } from "./work-api.ts";
import { BudgetBar } from "./work.tsx";
import { useLive, useLiveUpdated } from "./live.ts";

function DetailSteps({ steps, now, fresh, onCheckAgain }: {
  steps: Step[];
  now: Date;
  fresh: ReadonlySet<string>;
  onCheckAgain?: () => void;
}) {
  const state = stepsSurface({ steps, now });
  return (
    <section aria-label="Steps">
      <SectionHeader title="Steps" count={state.kind === "empty" ? 0 : state.count} />
      {state.kind === "empty" ? (
        <ListGroup label="Steps">
          <ListRow
            title={<span className="line-clamp-2 whitespace-normal break-words">{state.title}</span>}
            line={state.body}
            leading={<ListChecks aria-hidden className="size-4" strokeWidth={1.75} />}
            trailing={onCheckAgain ? (
              <Button look="quiet" onClick={onCheckAgain}>{state.action}</Button>
            ) : undefined} />
        </ListGroup>
      ) : (
        <ol className="flex flex-col gap-2">
          {state.lines.map((item) => {
            const mark = `${item.time}\u0000${item.line}`;
            return (
              <li key={item.key} className="flex items-baseline gap-3 text-md">
                {item.time !== "" && (
                  <span className="shrink-0 font-mono tabular text-sm text-text-secondary">{item.time}</span>
                )}
                <span className={item.key === "earlier" ? "min-w-0 text-text-secondary" : "min-w-0 text-text"}>
                  {item.line}
                </span>
                {item.key !== "earlier" && fresh.has(mark) && (
                  <span className="ml-auto shrink-0"><Tag>New</Tag></span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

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
  const redirectId = useId();
  const online = useOnline();
  const jobId = job ? (job as JobDetailInput & { id?: string }).id ?? null : null;

  const live = useLive<ApiJobDetail>({
    active: open && jobId !== null,
    online,
    errorFallback: JOB_DETAIL_ERROR_REASON,
    keys: (result) => stepLines(result.steps ?? [], new Date())
      .map((line) => `${line.time}\u0000${line.line}`),
    read: () => {
      if (jobId === null) return Promise.reject(new Error(JOB_DETAIL_ERROR_REASON));
      return getJob(jobId);
    },
  });
  const reload = live.reload;
  const updated = useLiveUpdated(live.lastReadAt);

  useEffect(() => {
    if (!open || jobId === null) return;
    void reload();
  }, [open, jobId, reload]);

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

  const freshJob = live.data?.job;
  const detailJob: JobDetailInput = freshJob === undefined ? job : {
    ...job,
    title: freshJob.title,
    status: freshJob.status as JobDetailInput["status"],
    lastStep: freshJob.lastStep,
    spentPence: freshJob.spentPence,
    budgetPence: freshJob.budgetPence,
    startedAt: freshJob.startedAt,
    endedAt: freshJob.endedAt,
    verdict: freshJob.verdict,
  };
  const approvals = live.data?.approvals ?? null;
  const steps = live.data?.steps ?? null;
  const surface = jobDetailSurface({
    online,
    loading: live.loading,
    error: live.error,
    job: detailJob,
    approvals,
    steps,
    now,
  });
  const detail = surface.detail;
  const ended = detailJob.status === "passed" || detailJob.status === "failed" || detailJob.status === "stopped";
  const hasFooter = !redirectOpen && !confirming && (detail.canStop || detail.canRedirect || busy);
  const offlineWhy = surface.kind === "offline" ? surface.why : undefined;
  const fresh = new Set<string>(live.newKeys);

  const retry = () => {
    void live.reload();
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
            <span className="w-fit"><StatusPill status={detailJob.status} /></span>
            <h3 className="line-clamp-2 whitespace-normal break-words text-lg font-medium text-text">{detail.title}</h3>
            {updated !== null && (
              <span className="text-sm text-text-tertiary">{updated}</span>
            )}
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
            <DetailSteps steps={steps ?? []} now={now} fresh={fresh} onCheckAgain={retry} />
          )}
          <section aria-label="Spend">
            <SectionHeader title="Spend" />
            <BudgetBar spent={detailJob.spentPence} budget={detailJob.budgetPence} />
          </section>
          {error && <p role="alert" className="text-md text-danger">{error}</p>}
          {ended && <WrongButton kind="job" about={detailJob.title} />}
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
