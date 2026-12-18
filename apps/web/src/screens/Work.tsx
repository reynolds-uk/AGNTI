// Jobs handed to agents (DS1 B18, B20): the record's real jobs, split by what they need.
import { useEffect, useState } from "react";
import { Briefcase, CircleCheck, Hand, Plus } from "lucide-react";
import { api } from "../api.ts";
import { Button, Card, Page, Empty, ErrorState, Segmented, SkeletonCard, StatusPill, useDesk, useShowSkeleton } from "../ui.tsx";
import type { Status } from "../ui.tsx";
import { ApprovalCard, JobCard } from "../work.tsx";
import type { Approval, Job } from "../work.tsx";
import { NewJobSheet } from "../new-job.tsx";
import type { NewJobBody } from "../new-job-model.ts";
import { answerApproval, listApprovals, startJob, stopJob } from "../work-api.ts";
import type { Approval as ServerApproval, ApprovalAnswer } from "../work-api.ts";
import { nextStep } from "../approve-flow.ts";
import type { FlowState } from "../approve-flow.ts";
import { approveWithPasskey } from "../passkey-api.ts";
import { passkeysAvailable } from "../passkey.ts";
import { JobDetailSheet } from "../job-detail.tsx";
import { jobDetail } from "../job-detail-model.ts";
import { resultCard } from "../result-model.ts";
import type { ResultJob } from "../result-model.ts";
import { Sheet, Toast } from "../overlays.tsx";
import type { ToastMessage } from "../overlays.tsx";
import { counts, spentToday, visible } from "../work-model.ts";
import type { Filter, JobRow } from "../work-model.ts";
import { money } from "../dates.ts";
import { signedOut } from "../signed-out.ts";

const FILTERS = [
  { value: "running" as const, label: "Running" },
  { value: "needs-you" as const, label: "Needs you" },
  { value: "finished" as const, label: "Finished" },
];
const EMPTY = {
  running: { icon: Briefcase, title: "Nothing running", body: "Jobs you hand to agents show here, with their time, their spend so far, and Stop." },
  "needs-you": { icon: Hand, title: "Nothing waits on you", body: "When a job asks to spend more or to send something, it waits here for your yes." },
  finished: { icon: CircleCheck, title: "Nothing finished yet", body: "Finished jobs show here with their verdict and what they cost." },
};

function toJob(j: JobRow): Job {
  const started = new Date(j.startedAt ?? j.createdAt);
  const ended = j.endedAt ? new Date(j.endedAt) : undefined;
  return {
    id: j.id,
    title: j.title,
    lane: j.lane,
    status: j.status,
    startedAt: Number.isNaN(started.getTime()) ? new Date(0) : started,
    endedAt: ended && !Number.isNaN(ended.getTime()) ? ended : undefined,
    spent: j.spentPence,
    budget: j.budgetPence,
    model: j.model ?? "",
    lastStep: j.lastStep ?? undefined,
    verdict: j.verdict ?? undefined,
  };
}

const BADGE_STATUS: Record<"Passed" | "Failed" | "Stopped" | "Needs you", Status> = {
  Passed: "passed",
  Failed: "failed",
  Stopped: "stopped",
  "Needs you": "needs-you",
};

function isFinished(status: JobRow["status"]): status is ResultJob["status"] {
  return status === "passed" || status === "failed" || status === "stopped";
}

function toResult(j: JobRow, now: Date) {
  if (!isFinished(j.status)) return null;
  const reasons = j.verdict ? j.verdict.split("; ").filter((reason) => reason.length > 0) : [];
  const card = resultCard({
    title: j.title,
    lane: j.lane,
    status: j.status,
    spentPence: j.spentPence,
    budgetPence: j.budgetPence,
    startedAt: j.startedAt,
    endedAt: j.endedAt,
    reasons,
  }, now);
  return { card, reasons };
}

function FinishedJobCard({ row, now, onOpen }: { row: JobRow; now: Date; onOpen: () => void }) {
  const result = toResult(row, now);
  if (!result) return null;
  const { card } = result;
  return (
    <Card label={card.title}
      className="relative transition-colors duration-fast ease-out has-[button:hover]:border-border-strong has-[button:active]:bg-surface-hover">
      <StatusPill status={BADGE_STATUS[card.badge]} />
      <button type="button" onClick={onOpen}
        className="mt-2 block w-full line-clamp-2 text-left text-md font-medium text-text after:absolute after:inset-0 after:content-['']">
        {card.title}
      </button>
      <ul className="mt-2 flex flex-col gap-1 text-sm text-text-secondary">
        {card.lines.map((line, i) => <li key={i}>{line}</li>)}
      </ul>
    </Card>
  );
}

function FinishedDetailSheet({ row, open, onClose, now }: {
  row: JobRow | null;
  open: boolean;
  onClose: () => void;
  now: Date;
}) {
  if (!row) return null;
  const result = toResult(row, now);
  if (!result) return null;
  const detail = jobDetail(row, now);
  const percent = Math.round(detail.spentShare * 100);
  const { card, reasons } = result;
  return (
    <Sheet open={open} title={detail.title} onClose={onClose}>
      <div className="flex flex-col gap-3 pt-2">
        <span className="w-fit"><StatusPill status={BADGE_STATUS[card.badge]} /></span>
        <ul className="flex flex-col gap-1 text-sm text-text-secondary">
          {detail.lines.map((line, i) => <li key={i}>{line}</li>)}
        </ul>
        <div role="progressbar" aria-label="Share of budget spent" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
          className="h-1 w-full overflow-hidden rounded-pill bg-surface-selected">
          <div className="h-full rounded-pill bg-accent" style={{ width: `${percent}%` }} />
        </div>
        {reasons.length > 0 && (
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-medium text-text">Reasons</h3>
            <ul className="flex flex-col gap-1 text-sm text-text-secondary">
              {reasons.map((reason, i) => <li key={i}>{reason}</li>)}
            </ul>
          </div>
        )}
      </div>
    </Sheet>
  );
}

function toApproval(a: ServerApproval, job: JobRow | undefined): Approval {
  const asked = new Date(a.createdAt);
  return {
    id: a.id,
    job: a.jobTitle,
    askedAt: Number.isNaN(asked.getTime()) ? new Date(0) : asked,
    question: `Spend up to ${money(a.amountPence)} on ${a.jobTitle}?`,
    why: a.reason,
    spent: job?.spentPence ?? 0,
    asks: a.amountPence,
    // Nothing is approved yet: one approval covers the whole budget, so the new limit is the amount asked.
    limit: 0,
  };
}

export function Work() {
  const [filter, setFilter] = useState<Filter>("running");
  const [jobs, setJobs] = useState<JobRow[] | null>(null);
  const [approvals, setApprovals] = useState<ServerApproval[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [newJobOpen, setNewJobOpen] = useState(false);
  const [answering, setAnswering] = useState<{ id: string; answer: ApprovalAnswer } | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const loading = jobs === null && !loadError;
  const skeleton = useShowSkeleton(loading);
  const desk = useDesk();

  const load = () => {
    setLoadError(null);
    return Promise.all([api.jobs("running"), api.jobs("needs-you"), api.jobs("finished"), listApprovals()])
      .then(([running, needsYou, finished, waiting]) => {
        setJobs([...running.jobs, ...needsYou.jobs, ...finished.jobs]);
        setApprovals(waiting);
      })
      .catch((e) => setLoadError((e as Error).message));
  };
  useEffect(() => { void load(); }, []);

  const hasLive = jobs?.some((j) => j.status === "running" || j.status === "stopping") ?? false;
  useEffect(() => {
    if (!hasLive) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 10000);
    return () => clearInterval(t);
  }, [hasLive]);

  const selected = selectedId === null ? null : jobs?.find((j) => j.id === selectedId) ?? null;
  const selectedDone = selected !== null && isFinished(selected.status) ? selected : null;
  const selectedOther = selectedDone === null ? selected : null;
  const now = new Date();

  const stop = async () => {
    if (selectedId === null) return;
    await stopJob(selectedId);
    setSelectedId(null);
    await load();
    setToast({ id: Date.now(), text: "Stopping" });
  };

  const redirect = async (instruction: string) => {
    if (selectedId === null) return;
    const res = await fetch(`/api/jobs/${encodeURIComponent(selectedId)}/redirect`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-AGNTI": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ instruction }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      if (res.status === 401) signedOut();
      throw new Error(data.error ?? `Something went wrong (${res.status}).`);
    }
  };

  const start = async (body: NewJobBody) => {
    const started = await startJob(body);
    const waitingForYes = Boolean(started.approvalId);
    setNewJobOpen(false);
    setFilter(waitingForYes ? "needs-you" : "running");
    await load();
    setToast({ id: Date.now(), text: waitingForYes ? "Waiting for your yes" : "Started" });
  };

  const answer = async (id: string, value: ApprovalAnswer) => {
    setAnswering({ id, answer: value });
    let state: FlowState = { step: "ready" };
    try {
      const passkeys = value === "approve" ? await passkeysAvailable() : false;
      state = nextStep(state, { type: value, passkeys });
      if (state.step === "asking-passkey") {
        try {
          await approveWithPasskey(id, value);
          state = nextStep(state, { type: "passkey-ok" });
          state = nextStep(state, { type: "sent" });
        } catch (err) {
          const text = err instanceof Error && err.message ? err.message : "Face ID did not work.";
          if (text === "cancelled") {
            state = nextStep(state, { type: "passkey-cancelled" });
            return;
          }
          state = nextStep(state, { type: "passkey-failed", words: text });
          if (state.step === "error") setToast({ id: Date.now(), text: state.words, error: true });
          return;
        }
      } else if (state.step === "sending") {
        try {
          await answerApproval(id, value);
          state = nextStep(state, { type: "sent" });
        } catch (err) {
          const text = err instanceof Error && err.message ? err.message : "Couldn't answer the approval.";
          state = nextStep(state, { type: "send-failed", words: text });
          if (state.step === "error") setToast({ id: Date.now(), text: state.words, error: true });
          return;
        }
      }
      if (state.step === "done") await load();
    } finally {
      setAnswering(null);
    }
  };

  const rows = jobs === null ? null : visible(jobs, filter);
  const waiting = approvals ?? [];
  const needsYou = filter === "needs-you" ? waiting : [];
  const base = jobs === null ? null : counts(jobs);
  const total = base === null ? null : { ...base, "needs-you": base["needs-you"] + waiting.length };
  const options = FILTERS.map((f) => ({
    value: f.value,
    label: total === null ? f.label : `${f.label} ${total[f.value]}`,
  }));
  const e = EMPTY[filter];

  return (
    <>
      <Page title="Work">
        <div className="mb-4 flex flex-col gap-3 lg:max-w-form">
          <div>
            <Button icon={Plus} onClick={() => setNewJobOpen(true)}>New job</Button>
          </div>
          <Segmented label="Show" value={filter} onChange={setFilter} options={options} />
          {desk && total !== null && (
            <p className="text-sm mt-2 text-text-secondary">
              Spent today <span className="font-mono tabular text-text">{money(spentToday(jobs ?? [], new Date()))}</span>
            </p>
          )}
        </div>
        {skeleton && (
          <div aria-busy="true" className="flex flex-col gap-3">
            <span className="sr-only">Loading jobs</span>
            {Array.from({ length: 3 }, (_, i) => <SkeletonCard key={i} />)}
          </div>
        )}
        {loadError && <ErrorState title="Couldn't load jobs" reason={loadError} onRetry={() => void load()} />}
        {!loadError && rows?.length === 0 && needsYou.length === 0 && <Empty icon={e.icon} title={e.title}>{e.body}</Empty>}
        {!loadError && needsYou.length > 0 && (
          <ul className="mb-6 flex flex-col gap-3" aria-label="Waiting for your yes">
            {needsYou.map((a) => {
              const busy = answering?.id === a.id
                ? (answering.answer === "approve" ? "approve" : "refuse")
                : undefined;
              return (
                <li key={a.id}>
                  <ApprovalCard a={toApproval(a, jobs?.find((j) => j.id === a.jobId))} busy={busy}
                    onApprove={() => void answer(a.id, "approve")}
                    onRefuse={() => void answer(a.id, "decline")} />
                </li>
              );
            })}
          </ul>
        )}
        {!loadError && rows && rows.length > 0 && (
          <ul className="flex flex-col gap-3" aria-label="Jobs">
            {rows.map((j) => (
              <li key={j.id}>
                {filter === "finished"
                  ? <FinishedJobCard row={j} now={now} onOpen={() => setSelectedId(j.id)} />
                  : <JobCard job={toJob(j)} onOpen={() => setSelectedId(j.id)} />}
              </li>
            ))}
          </ul>
        )}
      </Page>
      <NewJobSheet open={newJobOpen} onClose={() => setNewJobOpen(false)} onStart={start} />
      <JobDetailSheet job={selectedOther} open={selectedOther !== null} onClose={() => setSelectedId(null)} onStop={stop} onRedirect={redirect} now={now} />
      <FinishedDetailSheet row={selectedDone} open={selectedDone !== null} onClose={() => setSelectedId(null)} now={now} />
      <Toast toast={toast} onGone={() => setToast(null)} />
    </>
  );
}
