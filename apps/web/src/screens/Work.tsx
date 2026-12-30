// Jobs handed to agents (DS1 B18, B20): the record's real jobs, split by what they need.
import { useEffect, useRef, useState } from "react";
import { Briefcase, CircleCheck, CloudOff, Hand, Plus } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { api } from "../api.ts";
import { Button, Card, Empty, ErrorState, Page, SectionHeader, Segmented, SkeletonCard, StatusPill, Tag, cx, useOnline } from "../ui.tsx";
import type { Status } from "../ui.tsx";
import { plainReasons, plainVerdict } from "../verdict-words.ts";
import { ApprovalCard, JobCard, approvalFor } from "../work.tsx";
import type { Job } from "../work.tsx";
import { NewJobSheet } from "../new-job.tsx";
import { SchedulesSection } from "../schedules.tsx";
import { StandingSection } from "../standing.tsx";
import { BuildingSection } from "../building.tsx";
import type { NewJobBody } from "../new-job-model.ts";
import { answerApproval, listApprovals, redirectJob, startJob, stopJob } from "../work-api.ts";
import type { Approval as ServerApproval, ApprovalAnswer } from "../work-api.ts";
import { nextStep } from "../approve-flow.ts";
import type { FlowState } from "../approve-flow.ts";
import { approveWithPasskey } from "../passkey-api.ts";
import { passkeysAvailable } from "../passkey.ts";
import { JobDetailSheet } from "../job-detail.tsx";
import { resultCard } from "../result-model.ts";
import type { ResultJob } from "../result-model.ts";
import { Toast } from "../overlays.tsx";
import type { ToastMessage } from "../overlays.tsx";
import {
  counts,
  filterOptions,
  inFilter,
  openingFilter,
  spentToday,
  workAnnouncement,
  workSurface,
  WORK_ERROR_REASON,
  WORK_GROUP_APPROVALS,
  WORK_GROUP_JOBS,
  WORK_JUST_FINISHED,
  watchWork,
  justFinished,
  justFinishedWords,
  needsYouCount,
  WORK_NOT_SENT,
  WORK_OFFLINE_WHY,
  WORK_OTHER_TITLE,
  WORK_RETRY_LABEL,
} from "../work-model.ts";
import type { Filter, JobRow } from "../work-model.ts";
import { approvalCard } from "../approval-model.ts";
import { useLive } from "../live.ts";
import { keepLastGood, readLastGood } from "../last-good.ts";
import { isOfflineFailure, staleWords } from "../last-good-model.ts";
import type { LastGoodEntry } from "../last-good-model.ts";
import { workFocus } from "../work-focus-model.ts";
import type { WorkFocus } from "../work-focus-model.ts";
import { frontPanel } from "../panel-room.ts";
import { useShownLoading } from "../use-shown-loading.ts";
import { getSpend } from "../spend-api.ts";
import { parseSpend, spendLineParts, spendSummary } from "../spend-model.ts";
import type { SpendMonth } from "../spend-model.ts";
import { SpendSheet } from "../spend-sheet.tsx";
import { useWorkshopSetUp, workshopSetUpNow } from "../workshop-hook.ts";
import { queuedWorkshopLine, startedToastLine } from "../workshop-model.ts";

const EMPTY_ICONS: Record<Filter, LucideIcon> = {
  running: Briefcase,
  "needs-you": Hand,
  finished: CircleCheck,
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
    verdict: plainVerdict(j.verdict) || undefined,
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
  const reasons = plainReasons(j.verdict);
  return resultCard({
    title: j.title,
    lane: j.lane,
    status: j.status,
    spentPence: j.spentPence,
    budgetPence: j.budgetPence,
    startedAt: j.startedAt,
    endedAt: j.endedAt,
    reasons,
  }, now);
}

function FinishedJobCard({ row, now, onOpen, current }: { row: JobRow; now: Date; onOpen: () => void; current?: boolean }) {
  const card = toResult(row, now);
  if (!card) return null;
  return (
    <Card label={card.title} current={current}
      className="relative">
      <StatusPill status={BADGE_STATUS[card.badge]} />
      <button type="button" onClick={onOpen}
        className="mt-2 block min-h-tap w-full line-clamp-2 break-words text-left text-lg text-text decoration-2 underline-offset-4 hover:underline active:text-text-secondary after:absolute after:inset-0 after:content-['']">
        {card.title}
      </button>
      {card.reasons.length > 0 && row.status !== "stopped" && <p className="mt-1 line-clamp-2 break-words text-md text-text">{card.reasons[0]}</p>}
      <p className="mt-2 break-words text-sm text-text-secondary">{card.lines.join(" \u00b7 ")}</p>
    </Card>
  );
}

interface WorkLoaded {
  rows: JobRow[];
  waiting: ServerApproval[];
  spend: SpendMonth | null;
}

interface WorkKept extends WorkLoaded {
  filter: Filter;
}

function keptWork(value: unknown): WorkKept | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.rows) || !Array.isArray(record.waiting)) return null;
  const filter: Filter = record.filter === "running" || record.filter === "needs-you"
    || record.filter === "finished"
    ? record.filter
    : "running";
  return {
    rows: record.rows as JobRow[],
    waiting: record.waiting as ServerApproval[],
    filter,
    spend: parseSpend(record.spend),
  };
}

function initialWorkFilter(): Filter {
  const entry = readLastGood("work");
  if (entry === null) return "running";
  return keptWork(entry.data)?.filter ?? "running";
}

export function Work({ focus = null, now = new Date() }: { focus?: WorkFocus | null; now?: Date } = {}) {
  const [filter, setFilter] = useState<Filter>(initialWorkFilter);
  const opened = useRef(false);
  const focusRef = useRef<WorkFocus | null>(focus);
  focusRef.current = focus;
  const appliedFocus = useRef<string | null>(null);
  const targetCardRef = useRef<HTMLElement | null>(null);
  const shownFocus = useRef<string | null>(null);
  const [newJobOpen, setNewJobOpen] = useState(false);
  const [answering, setAnswering] = useState<{ id: string; answer: ApprovalAnswer } | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [spendOpen, setSpendOpen] = useState(false);
  const [beside, setBeside] = useState<HTMLElement | null>(null);
  const [lastGood, setLastGood] = useState<LastGoodEntry | null>(() => readLastGood("work"));
  const [offlineFailure, setOfflineFailure] = useState(false);
  const online = useOnline();
  const filterRef = useRef<Filter>(filter);
  filterRef.current = filter;

  const live = useLive<WorkLoaded>({
    online,
    errorFallback: WORK_ERROR_REASON,
    keys: (data) => [
      ...data.rows.map((job) => `job:${job.id}`),
      ...data.waiting.map((approval) => `approval:${approval.id}`),
    ],
    read: async () => {
      try {
        const [running, needsYou, finished, waiting, spend] = await Promise.all([
          api.jobs("running"),
          api.jobs("needs-you"),
          api.jobs("finished"),
          listApprovals(),
          getSpend().catch(() => null),
        ]);
        const rows = [...running.jobs, ...needsYou.jobs, ...finished.jobs];
        let chosen = filterRef.current;
        if (!opened.current) {
          opened.current = true;
          setFilter(openingFilter(rows, waiting));
          const opening = openingFilter(rows, waiting);
          const focused = workFocus({ focus: focusRef.current, jobs: rows, approvals: waiting });
          if (focused.kind === "target" && focusRef.current !== null) {
            chosen = focused.filter;
            appliedFocus.current = focusRef.current.address;
            if (chosen !== opening) setFilter(chosen);
          } else {
            chosen = opening;
          }
        } else {
          const focused = workFocus({ focus: focusRef.current, jobs: rows, approvals: waiting });
          if (focused.kind === "target" && focusRef.current !== null
            && appliedFocus.current !== focusRef.current.address) {
            appliedFocus.current = focusRef.current.address;
            chosen = focused.filter;
            setFilter(chosen);
          }
        }
        setOfflineFailure(false);
        const kept = keepLastGood("work", { rows, waiting, filter: chosen, spend });
        if (kept) setLastGood(kept);
        return { rows, waiting, spend };
      } catch (cause) {
        setOfflineFailure(isOfflineFailure(cause));
        throw cause;
      }
    },
  });
  const load = () => live.reload();
  useEffect(() => { void load(); }, []);

  // A job at work moves in seconds, so while one runs the list is read again every few seconds, not every thirty.
  const atWork = online && (live.data?.rows ?? []).some((j) => inFilter(j, "running"));
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!atWork) return;
    return watchWork(() => loadRef.current(), () => document.hidden);
  }, [atWork]);

  const pickFilter = (next: Filter) => {
    opened.current = true;
    setFilter(next);
  };

  useEffect(() => {
    if (!online) {
      setNewJobOpen(false);
      setSelectedId(null);
    }
  }, [online]);

  const cachedWork = lastGood === null ? null : keptWork(lastGood.data);
  const offlineNow = !online || offlineFailure
    || (live.error !== null && isOfflineFailure(live.error));
  const stale = offlineNow && lastGood !== null && cachedWork !== null
    ? { entry: lastGood, data: cachedWork }
    : null;
  const jobs = stale !== null ? stale.data.rows : live.data?.rows ?? null;
  const approvals = stale !== null ? stale.data.waiting : live.data?.waiting ?? null;
  const loadError = live.error;
  const loading = live.loading;
  const shownLoading = useShownLoading(loading);
  const canAct = online && !offlineNow;
  const workshopSetUp = useWorkshopSetUp(canAct);
  const staleLineText = stale !== null ? staleWords(stale.entry.savedAt) : null;
  const spendNow = stale !== null ? (cachedWork?.spend ?? null) : (live.data?.spend ?? null);
  const spend = spendSummary(spendNow, spentToday(jobs ?? [], now));
  const spendOfflineNote = stale !== null ? staleLineText : null;
  const fresh = new Set<string>(stale === null ? live.newKeys : []);
  const surface = workSurface({
    online: stale !== null ? true : online,
    loading: stale !== null ? false : loading || shownLoading,
    error: stale !== null ? null : loadError,
    jobs,
    approvals,
    filter,
  });
  const ended = filter === "running" && (surface.kind === "empty" || surface.kind === "one" || surface.kind === "many")
    ? justFinished(jobs, now) : [];
  const focusState = workFocus({ focus, jobs, approvals });
  const targetKey = focusState.kind === "target" ? focusState.card.key : null;
  const focusAddress = focus?.address ?? null;
  const focusFilter = focusState.kind === "target" ? focusState.filter : null;

  useEffect(() => {
    if (focusAddress === null) {
      appliedFocus.current = null;
      return;
    }
    if (focusState.kind !== "target" || focusFilter === null) return;
    if (appliedFocus.current === focusAddress) return;
    appliedFocus.current = focusAddress;
    opened.current = true;
    setFilter(focusFilter);
  }, [focusAddress, focusFilter, focusState.kind]);

  useEffect(() => {
    if (focusState.kind !== "target" || focusFilter === null) return;
    if (filter !== focusFilter) return;
    if (shownFocus.current === focusState.focus.address) return;
    const card = targetCardRef.current;
    if (card === null) return;
    shownFocus.current = focusState.focus.address;
    if (typeof card.scrollIntoView === "function") card.scrollIntoView({ block: "center" });
    if (typeof card.focus === "function") card.focus({ preventScroll: true });
  }, [focusState.kind, targetKey, focusFilter, focusAddress, filter, surface.kind]);
  const selected = selectedId === null || surface.kind === "offline"
    ? null
    : jobs?.find((j) => j.id === selectedId) ?? null;

  // A panel already open may be put away behind a newer one, so asking for it again shows it.
  const openJob = (id: string) => { setSelectedId(id); frontPanel("job"); };
  const openNewJob = () => { setNewJobOpen(true); frontPanel("New job"); };

  const stop = async () => {
    if (selectedId === null) return;
    // The sheet shows this. Ending quietly would look like it was done.
    if (!canAct) throw new Error(WORK_NOT_SENT);
    await stopJob(selectedId);
    setSelectedId(null);
    await load();
    setToast({ id: Date.now(), text: "Stopping" });
  };

  const redirect = async (instruction: string) => {
    if (selectedId === null) return;
    if (!canAct) throw new Error(WORK_NOT_SENT);
    await redirectJob(selectedId, instruction);
  };

  const start = async (body: NewJobBody) => {
    if (!canAct) throw new Error(WORK_NOT_SENT);
    const started = await startJob(body);
    const waitingForYes = Boolean(started.approvalId);
    setNewJobOpen(false);
    pickFilter(waitingForYes ? "needs-you" : "running");
    await load();
    setToast({ id: Date.now(), text: startedToastLine(waitingForYes, workshopSetUpNow()) });
  };

  const answer = async (id: string, value: ApprovalAnswer) => {
    if (!canAct) { setToast({ id: Date.now(), text: WORK_NOT_SENT, error: true }); return; }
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

  // The jobs of a second computer have a place here only where there is one, or where some were kept.
  const other = workshopSetUp === true || surface.kind === "error" || (jobs ?? []).length > 0 || (approvals ?? []).length > 0;
  const waiting = approvals ?? [];
  const base = jobs === null ? null : counts(jobs);
  const total = base === null || jobs === null ? null : { ...base, "needs-you": needsYouCount(jobs, waiting) };
  const options = filterOptions(total);
  const rowsLabel = surface.kind === "one" || surface.kind === "many"
    ? surface.filter === "needs-you"
      ? WORK_GROUP_JOBS
      : surface.filter === "finished" ? "Finished jobs" : "Running jobs"
    : "Jobs";

  return (
    // On a desk an open sheet stands beside the page, not under it.
    <div className="lg:flex [&>main]:min-w-0">
      <Page title="Work" line={spend !== null && (
        <button type="button" onClick={() => setSpendOpen(true)}
          className={cx("inline-block max-w-full min-h-tap py-2 text-left underline decoration-border-strong underline-offset-4 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary",
            spend.tone === "warning" ? "text-attention" : spend.tone === "danger" ? "text-danger" : "text-text-secondary")}>
          {spendLineParts(spend).map((part, index) => part.figure
            ? <span key={index} className="tabular font-medium text-text">{part.text}</span>
            : <span key={index}>{part.text}</span>)}
        </button>
      )}>
        <p role="status" className="sr-only">
          {surface.kind === "empty" && ended.length > 0 ? justFinishedWords(ended) : workAnnouncement(surface)}
        </p>
        {staleLineText !== null && (
          <p role="status" className="mb-4 break-words text-md lg:text-sm text-text-secondary">{staleLineText}</p>
        )}
        <StandingSection beside={beside} online={canAct} now={now} />
        <BuildingSection beside={beside} online={canAct} />
        {other && <>
        <div className="mt-16"><SectionHeader title={WORK_OTHER_TITLE} /></div>
        <div className="mb-8 mt-3 flex flex-col gap-6 lg:flex-row-reverse lg:items-center lg:justify-between">
          <div>
            <Button look="secondary" icon={Plus} onClick={openNewJob}
              disabled={!canAct} why={!canAct ? WORK_OFFLINE_WHY : undefined}>New job</Button>
          </div>
          <Segmented label="Show" small value={filter} onChange={pickFilter} options={options} />
        </div>
        {focusState.kind === "gone"
          && surface.kind !== "offline"
          && surface.kind !== "loading"
          && surface.kind !== "error" && (
          <p role="status" className="mb-4 text-md lg:text-sm text-text-secondary">{focusState.line}</p>
        )}
        {surface.kind === "offline" && (
          <Empty icon={CloudOff} title={surface.title}
            action={<Button look="secondary" disabled why={surface.why}>
              {WORK_RETRY_LABEL}
              <span className="sr-only">{". "}{surface.why}</span>
            </Button>}>
            {surface.body}
          </Empty>
        )}
        {surface.kind === "loading" && shownLoading && (
          <div aria-busy="true" className="flex flex-col gap-3">
            <span className="sr-only">{surface.label}</span>
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        )}
        {surface.kind === "error" && (
          <ErrorState title={surface.title} reason={surface.reason} onRetry={() => void load()} />
        )}
        {surface.kind === "empty" && ended.length === 0 && (
          <Empty icon={EMPTY_ICONS[surface.filter]} title={surface.title}>
            {surface.body}
          </Empty>
        )}
        {(surface.kind === "one" || surface.kind === "many") && (
          <>
            {surface.approvals.length > 0 && (
              <section aria-label={WORK_GROUP_APPROVALS} className="mb-6">
                <SectionHeader title={WORK_GROUP_APPROVALS} count={surface.approvals.length} />
                <ul className="flex flex-col gap-3" aria-label={WORK_GROUP_APPROVALS}>
                  {surface.approvals.map((a) => {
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
                    const target = targetKey === `approval:${a.id}`;
                    return (
                      <li key={a.id} ref={target ? (el) => { targetCardRef.current = el; } : undefined}
                        tabIndex={target ? -1 : undefined}
                        aria-current={target ? "true" : undefined}
                        className={cx("relative flex flex-col gap-1 rounded-card",
                          target && "ring-2 ring-accent ring-offset-2 ring-offset-canvas")}>
                        {fresh.has(`approval:${a.id}`) && (
                          <span className="pointer-events-none absolute -top-2 right-4 z-10"><Tag>New</Tag></span>
                        )}
                        <ApprovalCard a={approvalFor(a, jobs?.find((j) => j.id === a.jobId)?.spentPence ?? 0)}
                          top={card.top} deadline={card.note} tone={card.tone} busy={busy}
                          disabled={!canAct} why={!canAct ? WORK_OFFLINE_WHY : undefined}
                          onApprove={() => void answer(a.id, "approve")}
                          onRefuse={() => void answer(a.id, "decline")}
                          onOpen={jobs?.some((j) => j.id === a.jobId) ? () => openJob(a.jobId) : undefined} />
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            {surface.rows.length > 0 && (
              <section aria-label={rowsLabel}>
                {surface.filter === "needs-you" && (
                  <SectionHeader title={WORK_GROUP_JOBS} count={surface.rows.length} />
                )}
                <ul className="flex flex-col gap-3" aria-label={rowsLabel}>
                  {surface.rows.map((j) => {
                    const target = targetKey === `job:${j.id}`;
                    return (
                      <li key={j.id} ref={target ? (el) => { targetCardRef.current = el; } : undefined}
                        tabIndex={target ? -1 : undefined} className="relative">
                        {fresh.has(`job:${j.id}`) && (
                          <span className="pointer-events-none absolute -top-2 right-4 z-10"><Tag>New</Tag></span>
                        )}
                        {surface.filter === "finished"
                          ? <FinishedJobCard row={j} now={now} current={target} onOpen={() => openJob(j.id)} />
                          : <JobCard job={toJob(j)} current={target} waitingLine={queuedWorkshopLine(j.status, workshopSetUp)} onOpen={() => openJob(j.id)} />}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </>
        )}
        {ended.length > 0 && (
          <section aria-label={WORK_JUST_FINISHED} className={surface.kind === "empty" ? undefined : "mt-6"}>
            <SectionHeader title={WORK_JUST_FINISHED} />
            <ul className="flex flex-col gap-3" aria-label={WORK_JUST_FINISHED}>
              {ended.map((j) => <li key={j.id}><FinishedJobCard row={j} now={now} onOpen={() => openJob(j.id)} /></li>)}
            </ul>
          </section>
        )}
        {surface.kind !== "offline" && <div className="mt-12"><SchedulesSection beside={beside} /></div>}
        </>}
      </Page>
      <div ref={setBeside} className="contents" />
      <NewJobSheet open={newJobOpen && canAct} onClose={() => setNewJobOpen(false)} onStart={start} />
      <JobDetailSheet key={selected?.id ?? "none"} job={selected} open={selected !== null} onClose={() => setSelectedId(null)} onStop={stop} onRedirect={redirect} onAnswer={answer} answering={answering} now={now} />
      <SpendSheet open={spendOpen} summary={spend} offlineNote={spendOfflineNote}
        onClose={() => setSpendOpen(false)} onChanged={() => void load()}
        onOpenJob={(id) => { setSpendOpen(false); openJob(id); }} />
      <Toast toast={toast} onGone={() => setToast(null)} />
    </div>
  );
}
