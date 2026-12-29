// Design: state and the job title come first, with the result or what needs a yes, then steps, then spend.
// Design: progress and spend sit under named headings instead of look-alike rows with no groups.
// Design: the Steps heading counts the rows below it, including the earlier-steps row.
// Design: the sheet heading is the job's own title, cut when long; the whole of what was asked then stands under it; it says Job until the job can be read.
// Design: the empty steps state and the offline state are one quiet row rather than a large card with its own button.
// Design: only one primary action shows at a time: the Stop dialog, the Redirect sheet or the detail footer, never two together.
// Design: the spend figure sits under its Spend heading and the progress bar is labelled, so every figure says what it measures.
// Design: the verdict card says only what the job needs or how it ended; time sits in Progress, spend and the model in Spend, each once.
// Design: a finished job's result waits for the job to be read, so an answer already kept is never offered to be kept again.
import { useEffect, useId, useState } from "react";
import { ListChecks } from "lucide-react";
import {
  JOB_DETAIL_ERROR_REASON,
  JOB_DETAIL_RETRY_LABEL,
  JOB_DETAIL_SEND_OFFLINE_BODY,
  JOB_DETAIL_SENT_WHY,
  JOB_DETAIL_STOPPING_WHY,
  jobDetailAnnouncement,
  jobDetailApprovals,
  jobDetailSheetTitle,
  jobDetailStopLook,
  jobDetailSurface,
  askInFull,
  jobDetailVerdictShown,
  verdictCard,
} from "./job-detail-model.ts";
import type { JobDetailInput, VerdictCard, VerdictTone } from "./job-detail-model.ts";
import { GivenNotes } from "./job-notes.tsx";
import { givenNotes } from "./job-notes-model.ts";
import { stepLines } from "./job-steps-model.ts";
import { stepsSurface } from "./job-steps-model.ts";
import type { Step } from "./job-steps-model.ts";
import { ResultView } from "./result-view.tsx";
import { NewJobSheet } from "./new-job.tsx";
import { resultView } from "./result-model.ts";
import type { ResultRestart, ResultSource, ResultViewJob } from "./result-model.ts";
import { Dialog, Sheet } from "./overlays.tsx";
import { Button, ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows, Tag, cx, fieldBase, useOnline } from "./ui.tsx";
import { getJob, startJob } from "./work-api.ts";
import type { ApprovalAnswer, JobDetail as ApiJobDetail } from "./work-api.ts";
import { ApprovalCard, BudgetBar, approvalFor } from "./work.tsx";
import { approvalCard } from "./approval-model.ts";
import { watchWork } from "./work-model.ts";
import { useLive, useLiveUpdated } from "./live.ts";
import { useShownLoading } from "./use-shown-loading.ts";
import { useWorkshopSetUp } from "./workshop-hook.ts";

type LiveJobDetail = ApiJobDetail & {
  job: ApiJobDetail["job"] & {
    projectId?: number | null;
    ask?: string | null;
    projectName?: string | null;
    result?: string | null;
    output?: string | null;
    answer?: string | null;
    worker?: string | null;
    sources?: ResultSource[] | null;
  };
  sources?: ResultSource[] | null;
};

function workerWords(job: JobDetailInput): string | undefined {
  const worker = typeof job.worker === "string" ? job.worker.trim() : "";
  if (worker !== "") return worker;
  const model = typeof job.model === "string" ? job.model.trim() : "";
  return model !== "" ? model : undefined;
}

const VERDICT_TONE: Record<VerdictTone, { card: string; heading: string }> = {
  ok: { card: "border-ok bg-ok-bg", heading: "text-ok" },
  danger: { card: "border-danger bg-danger-bg", heading: "text-danger" },
  attention: { card: "border-attention bg-attention-bg", heading: "text-attention" },
  accent: { card: "border-accent bg-accent-bg", heading: "text-accent" },
  neutral: { card: "border-border-strong bg-surface-selected", heading: "text-text-secondary" },
};

function JobVerdictCard({ card }: { card: VerdictCard }) {
  const look = VERDICT_TONE[card.tone] ?? VERDICT_TONE.neutral;
  return (
    <section aria-label="Verdict" className={cx("flex flex-col gap-1 rounded-card border p-4", look.card)}>
      <h3 className={cx("text-md font-medium", look.heading)}>{card.heading}</h3>
      <p className="text-md text-text">{card.sentence}</p>
      {card.facts.length > 0 && (
        <p className="text-sm text-text-secondary">{card.facts.join(" · ")}</p>
      )}
    </section>
  );
}

function DetailSteps({ steps, now, fresh, onCheckAgain, folded }: {
  steps: Step[];
  now: Date;
  fresh: ReadonlySet<string>;
  onCheckAgain?: () => void;
  folded?: boolean;
}) {
  const state = stepsSurface({ steps, now });
  const count = state.kind === "empty" ? 0 : state.count;
  const body = state.kind === "empty" ? (
    <ListGroup label="Steps">
      <ListRow
        title={<span className="line-clamp-2 whitespace-normal break-words">{state.title}</span>}
        line={<span className="break-words">{state.body}</span>}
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
            <span className={item.key === "earlier" ? "min-w-0 break-words text-text-secondary" : "min-w-0 break-words text-text"}>
              {item.line}
            </span>
            {item.key !== "earlier" && fresh.has(mark) && (
              <span className="ml-auto shrink-0"><Tag>New</Tag></span>
            )}
          </li>
        );
      })}
    </ol>
  );
  if (folded) {
    return (
      <details>
        <summary className="flex min-h-tap cursor-pointer items-center gap-2 rounded-control px-2 text-sm font-medium text-text-secondary transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
          <span>Steps</span>
          <span className="font-mono tabular text-text-tertiary">{count}</span>
        </summary>
        <div className="mt-2">{body}</div>
      </details>
    );
  }
  return (
    <section aria-label="Steps">
      <SectionHeader title="Steps" count={count} />
      {body}
    </section>
  );
}

export function JobDetailSheet({ job, open, onClose, onStop, onRedirect, onAnswer, answering = null, now }: {
  job: JobDetailInput | null;
  open: boolean;
  onClose: () => void;
  onStop: () => Promise<void>;
  onRedirect: (text: string) => Promise<void>;
  onAnswer?: (id: string, answer: ApprovalAnswer) => void | Promise<void>;
  answering?: { id: string; answer: ApprovalAnswer } | null;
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
  const [restart, setRestart] = useState<ResultRestart | null>(null);
  const [restartOpen, setRestartOpen] = useState(false);
  const [startedAgain, setStartedAgain] = useState(false);
  const redirectId = useId();
  const online = useOnline();
  const workshopSetUp = useWorkshopSetUp(open && online && job?.status === "queued");
  const jobId = job ? (job as JobDetailInput & { id?: string }).id ?? null : null;

  const live = useLive<LiveJobDetail>({
    active: open && jobId !== null,
    online,
    errorFallback: JOB_DETAIL_ERROR_REASON,
    keys: (result) => stepLines(result.steps ?? [], new Date())
      .map((line) => `${line.time}\u0000${line.line}`),
    read: async () => {
      if (jobId === null) throw new Error(JOB_DETAIL_ERROR_REASON);
      return await getJob(jobId) as LiveJobDetail;
    },
  });
  const reload = live.reload;
  const loading = live.loading;
  const shownLoading = useShownLoading(loading);
  const updated = useLiveUpdated(live.lastReadAt);

  useEffect(() => {
    if (!open || jobId === null) return;
    void reload();
  }, [open, jobId, reload]);

  // A job at work moves in seconds: its steps are read again as often as Work reads its list.
  const status = live.data?.job?.status ?? job?.status;
  const atWork = open && online && (status === "queued" || status === "running" || status === "stopping");
  useEffect(() => {
    if (!atWork) return;
    return watchWork(reload, () => document.hidden);
  }, [atWork, reload]);

  useEffect(() => {
    if (!open) {
      setConfirming(false);
      setError(null);
      setRedirectOpen(false);
      setInstruction("");
      setRedirectError(null);
      setRedirecting(false);
      setSent(false);
      setRestartOpen(false);
      setStartedAgain(false);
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
  const topSources = live.data?.sources;
  const freshSources = freshJob?.sources;
  const baseJob = job as JobDetailInput & {
    lane?: "research" | "build";
    sources?: ResultSource[] | null;
  };
  const detailJob: JobDetailInput = freshJob === undefined ? baseJob : {
    ...baseJob,
    title: freshJob.title,
    lane: freshJob.lane === "build" ? "build" : "research",
    status: freshJob.status as JobDetailInput["status"],
    lastStep: freshJob.lastStep,
    spentPence: freshJob.spentPence,
    budgetPence: freshJob.budgetPence,
    startedAt: freshJob.startedAt,
    endedAt: freshJob.endedAt,
    worker: freshJob.worker ?? baseJob.worker,
    model: freshJob.model ?? baseJob.model,
    verdict: freshJob.verdict,
    ask: freshJob.ask ?? baseJob.ask,
    projectId: freshJob.projectId ?? baseJob.projectId,
    projectName: freshJob.projectName ?? baseJob.projectName,
    result: freshJob.result ?? baseJob.result,
    output: freshJob.output ?? baseJob.output,
    answer: freshJob.answer ?? baseJob.answer,
    sources: topSources ?? freshSources ?? baseJob.sources,
    given: givenNotes(live.data?.given),
    web: live.data?.web === true,
    answerItemId: live.data?.answerItemId ?? null,
    unpassed: live.data?.unpassed ?? null,
  };
  const approvals = live.data?.approvals ?? null;
  const steps = live.data?.steps ?? null;
  const surface = jobDetailSurface({
    online,
    loading: loading || shownLoading,
    error: live.error,
    job: detailJob,
    approvals,
    steps,
    now,
    canAnswer: onAnswer !== undefined,
  });
  const detail = surface.detail;
  const sheetTitle = jobDetailSheetTitle(surface);
  const wholeAsk = askInFull(detailJob.title, detailJob.ask);
  const verdict: VerdictCard = { ...verdictCard(detailJob, now, workshopSetUp), facts: [] };
  const ended = detailJob.status === "passed" || detailJob.status === "failed" || detailJob.status === "stopped";
  const resultJob: ResultViewJob & { projectId?: number | null; projectName?: string | null } = {
    title: detailJob.title,
    lane: baseJob.lane === "build" ? "build" : "research",
    status: detailJob.status,
    verdict: detailJob.verdict ?? null,
    result: detailJob.result ?? null,
    output: detailJob.output ?? null,
    answer: detailJob.answer ?? null,
    sources: detailJob.sources ?? null,
    spentPence: detailJob.spentPence,
    budgetPence: detailJob.budgetPence,
    startedAt: detailJob.startedAt,
    endedAt: detailJob.endedAt,
    ask: detailJob.ask ?? null,
    projectId: detailJob.projectId ?? null,
    projectName: detailJob.projectName ?? null,
    given: detailJob.given ?? null,
    web: detailJob.web === true,
    answerItemId: detailJob.answerItemId ?? null,
    unpassed: detailJob.unpassed ?? null,
  };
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

  const approvalView = surface.kind === "one" || surface.kind === "many"
    ? jobDetailApprovals(detailJob, approvals, now, onAnswer !== undefined)
    : { cards: [], lines: [] };
  const approvalCount = approvalView.cards.length + approvalView.lines.length;
  const stopLook = jobDetailStopLook(detailJob, approvals);

  return (
    <>
      <Sheet open={open} title={sheetTitle} onClose={onClose}
        footer={hasFooter && (
          <>
            {detail.canRedirect && (
              <Button look="secondary" onClick={() => setRedirectOpen(true)}
                disabled={busy || !online}
                why={!online ? offlineWhy : busy ? JOB_DETAIL_STOPPING_WHY : undefined}>Redirect</Button>
            )}
            {(detail.canStop || busy) && (
              <div className={cx(stopLook === "danger-quiet" ? "flex justify-end lg:contents" : "contents")}>
                <Button look={stopLook} waiting={busy} onClick={() => setConfirming(true)}
                  disabled={busy || !online} why={!online ? offlineWhy : undefined}>Stop</Button>
              </div>
            )}
          </>
        )}>
        <div data-panel="job" className="flex flex-col gap-4 pt-2">
          <p role="status" className="sr-only">{jobDetailAnnouncement(surface)}</p>
          <header className="flex flex-col gap-2">
            {updated !== null && (
              <span className="text-sm text-text-tertiary">{updated}</span>
            )}
            {wholeAsk !== null && <p className="whitespace-pre-line break-words text-md text-text">{wholeAsk}</p>}
          </header>
          {jobDetailVerdictShown(approvalView.cards.length) && <JobVerdictCard card={verdict} />}
          {surface.kind === "offline" && (
            <ListGroup label="Job detail">
              <ListRow
                title={<span className="line-clamp-2 whitespace-normal break-words">{surface.title}</span>}
                line={<span className="break-words">{surface.body}</span>}
                trailing={<Button look="secondary" disabled why={surface.why}>
                  {JOB_DETAIL_RETRY_LABEL}<span className="sr-only">{". "}{surface.why}</span>
                </Button>} />
            </ListGroup>
          )}
          {surface.kind === "loading" && shownLoading && <SkeletonRows rows={2} label={surface.label} />}
          {surface.kind === "error" && (
            <ErrorState title={surface.title} reason={surface.reason} onRetry={retry} />
          )}
          {ended && live.data !== null && (
            <div className="contents [&>section>div:first-of-type]:hidden [&>section>p:last-of-type]:hidden">
              <ResultView job={resultJob} now={now} startedAgain={startedAgain}
                onStartAgain={(values) => {
                  setRestart(values);
                  setStartedAgain(false);
                  setRestartOpen(true);
                }} />
            </div>
          )}
          {(surface.kind === "one" || surface.kind === "many") && approvalCount > 0 && (
            <section aria-label="Approvals">
              <SectionHeader title="Approvals" count={approvalCount} />
              {approvalView.cards.length > 0 && (
                <ul className="flex flex-col gap-3">
                  {approvalView.cards.map((a) => {
                    const busy = answering?.id === a.id
                      ? (answering.answer === "approve" ? "approve" : "refuse")
                      : undefined;
                    const card = approvalCard({
                      jobTitle: a.jobTitle,
                      amountMinor: a.amountPence,
                      reason: a.reason,
                      askedAt: a.createdAt,
                      expiresAt: a.expiresAt,
                      state: "waiting",
                    }, now);
                    return (
                      <li key={a.id}>
                        <ApprovalCard a={approvalFor(a, a.spentPence)}
                          top={card.top} deadline={card.note} tone={card.tone} busy={busy}
                          disabled={!online} why={!online ? offlineWhy : undefined}
                          onApprove={() => { void onAnswer?.(a.id, "approve"); }}
                          onRefuse={() => { void onAnswer?.(a.id, "decline"); }} />
                      </li>
                    );
                  })}
                </ul>
              )}
              {approvalView.lines.length > 0 && (
                <ul className={cx("flex flex-col gap-1 break-words text-md text-text-secondary", approvalView.cards.length > 0 && "mt-2")}>
                  {approvalView.lines.map((line, i) => <li key={i}>{line}</li>)}
                </ul>
              )}
            </section>
          )}
          {detailJob.given && <GivenNotes given={detailJob.given} quotes={resultView(resultJob, now)?.quotes} />}
          {(detail.nowLine !== null || detail.timeLine !== null) && (
            <section aria-label="Progress">
              <SectionHeader title="Progress" />
              <ul className="flex flex-col gap-1 break-words text-md text-text-secondary">
                {detail.nowLine !== null && <li>{detail.nowLine}</li>}
                {detail.timeLine !== null && <li>{detail.timeLine}</li>}
              </ul>
            </section>
          )}
          {(surface.kind === "empty" || surface.kind === "one" || surface.kind === "many") && (
            <DetailSteps steps={steps ?? []} now={now} fresh={fresh} onCheckAgain={retry} folded={ended} />
          )}
          <section aria-label="Spend">
            <SectionHeader title="Spend" />
            <BudgetBar spent={detailJob.spentPence} budget={detailJob.budgetPence} model={workerWords(detailJob)} />
          </section>
          {error && <p role="alert" className="break-words text-md text-danger">{error}</p>}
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
          {redirectError && <p role="alert" className="break-words text-md text-danger">{redirectError}</p>}
        </div>
      </Sheet>
      <NewJobSheet again open={restartOpen} onClose={() => setRestartOpen(false)}
        initial={restart === null ? undefined : { step: "edit", form: restart }}
        onStart={async (body) => {
          await startJob(body);
          setRestartOpen(false);
          setStartedAgain(true);
        }} />
    </>
  );
}
