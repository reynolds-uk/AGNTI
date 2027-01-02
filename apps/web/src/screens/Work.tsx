// All work in one list, whatever started it: what waits for the owner, what is being done, what comes next, what rests, what
// comes back at its time, and what is over. Every row has the same marks and the same buttons.
// Design: what is going on stands first; what stands by is beside it on a wide screen, and under it on a narrow one.
// Design: there is one way to begin anything, New, and one way to rest all of it, Pause everything.
import { useEffect, useRef, useState } from "react";
import { CirclePlay, CloudOff, Code, Columns3, FolderGit2, Hammer, MessageSquare, Mic, Monitor, Pause, PiggyBank, Plus, Repeat, CalendarClock } from "lucide-react";
import { api } from "../api.ts";
import { openAddress } from "../address.ts";
import { onBeginWork, takeWork } from "../begin.ts";
import { Button, Empty, ErrorState, Page, SectionHeader, SkeletonRows, cx, useOnline } from "../ui.tsx";
import { ApprovalCard, approvalFor } from "../work.tsx";
import { NewJobSheet } from "../new-job.tsx";
import { SchedulesSection } from "../schedules.tsx";
import { EndDialog, NewSheet, OneSheet, useJobs } from "../standing.tsx";
import { CHANGE_TITLE, STANDING_NEW, STARTERS, formOf } from "../standing-model.ts";
import type { StandingForm } from "../standing-model.ts";
import { CodeSheet, NewChangeSheet, failWords } from "../building.tsx";
import { BUILDING_CODE, BUILDING_NEW } from "../building-model.ts";
import type { BuildingView } from "../building-model.ts";
import { askToRecord } from "../record-start.ts";
import { RECORDINGS_PATH, RECORDINGS_TITLE, RECORD_MEETING } from "../recordings-model.ts";
import { COMPARE_PATH } from "../compare-model.ts";
import { MoreMenu } from "../more-menu.tsx";
import { WorkRows, useWorkDoing } from "../work-rows.tsx";
import { countWords, groups } from "../work-list-model.ts";
import type { Group } from "../work-list-model.ts";
import { holdWork, lookAtWork, useWork } from "../work-live.ts";
import { parseWork } from "../../../../packages/shared/src/work-item.ts";
import type { WorkItem, WorkView } from "../../../../packages/shared/src/work-item.ts";
import type { NewJobBody } from "../new-job-model.ts";
import { answerApproval, listApprovals, redirectJob, startJob, stopJob } from "../work-api.ts";
import type { Approval as ServerApproval, ApprovalAnswer } from "../work-api.ts";
import { nextStep } from "../approve-flow.ts";
import type { FlowState } from "../approve-flow.ts";
import { approveWithPasskey } from "../passkey-api.ts";
import { passkeysAvailable } from "../passkey.ts";
import { JobDetailSheet } from "../job-detail.tsx";
import { Sheet, Toast } from "../overlays.tsx";
import type { ToastMessage } from "../overlays.tsx";
import {
  inFilter,
  spentToday,
  WORK_ERROR_REASON,
  watchWork,
  WORK_NOT_SENT,
  WORK_OFFLINE_BODY,
  WORK_OFFLINE_TITLE,
  WORK_OFFLINE_WHY,
  WORK_RETRY_LABEL,
} from "../work-model.ts";
import type { JobRow } from "../work-model.ts";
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
import { startedToastLine } from "../workshop-model.ts";

interface WorkLoaded {
  rows: JobRow[];
  waiting: ServerApproval[];
  spend: SpendMonth | null;
}

interface WorkKept extends WorkLoaded {
  view: WorkView | null;
}

function keptWork(value: unknown): WorkKept | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.rows) || !Array.isArray(record.waiting)) return null;
  return {
    rows: record.rows as JobRow[],
    waiting: record.waiting as ServerApproval[],
    view: parseWork(record.view),
    spend: parseSpend(record.spend),
  };
}

type Panel = "code" | "schedules" | null;
const said = (e: unknown): string => failWords(e, "That did not work. Try again.");

export function Work({ focus = null, now = new Date(), onAsk }: { focus?: WorkFocus | null; now?: Date; /** Opens Chat for a new question. */ onAsk?: () => void } = {}) {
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
  const [panel, setPanel] = useState<Panel>(null);
  const [building, setBuilding] = useState<BuildingView | null>(null);
  const [changing, setChanging] = useState(false);
  const [making, setMaking] = useState<Partial<StandingForm> | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [ending, setEnding] = useState(false);
  const [made, setMade] = useState<number | null>(null);
  const online = useOnline();
  const all = useWork();

  const live = useLive<WorkLoaded>({
    online,
    errorFallback: WORK_ERROR_REASON,
    read: async () => {
      try {
        const [running, needsYou, finished, waiting, spend] = await Promise.all([
          api.jobs("running"),
          api.jobs("needs-you"),
          api.jobs("finished"),
          listApprovals(),
          getSpend().catch(() => null),
          lookAtWork(),
        ]);
        setOfflineFailure(false);
        return { rows: [...running.jobs, ...needsYou.jobs, ...finished.jobs], waiting, spend };
      } catch (cause) {
        setOfflineFailure(isOfflineFailure(cause));
        throw cause;
      }
    },
  });
  const load = () => live.reload();
  useEffect(() => { void load(); }, []);
  // What is on the screen is kept on the device, to be there when AGNTI is not.
  useEffect(() => {
    if (live.data === null || all.view === null) return;
    const kept = keepLastGood("work", { ...live.data, view: all.view });
    if (kept) setLastGood(kept);
  }, [live.data, all.view]);

  // A job at work on the other computer moves in seconds, so while one runs it is read again every few seconds.
  const atWork = online && (live.data?.rows ?? []).some((j) => inFilter(j, "running"));
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!atWork) return;
    return watchWork(() => loadRef.current(), () => document.hidden);
  }, [atWork]);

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
  const canAct = online && !offlineNow;
  const view = stale !== null ? stale.data.view ?? all.view : all.view;
  const lost = view !== null ? null : all.lost ?? live.error;
  const shownLoading = useShownLoading(view === null && lost === null && online);
  const workshopSetUp = useWorkshopSetUp(canAct);
  const staleLineText = stale !== null ? staleWords(stale.entry.savedAt) : null;
  const spendNow = stale !== null ? (cachedWork?.spend ?? null) : (live.data?.spend ?? null);
  const spend = spendSummary(spendNow, spentToday(jobs ?? [], now));
  const spendOfflineNote = stale !== null ? staleLineText : null;
  const focusState = workFocus({ focus, jobs, approvals });
  const targetKey = focusState.kind === "target" ? focusState.card.key : null;
  const focusAddress = focus?.address ?? null;

  // An address that names a job opens it; one that names a question goes to the question.
  useEffect(() => {
    if (focusAddress === null) { shownFocus.current = null; return; }
    if (focusState.kind !== "target" || shownFocus.current === focusAddress) return;
    if (focusState.card.kind === "job") { shownFocus.current = focusAddress; openJob(focusState.card.id); return; }
    const card = targetCardRef.current;
    if (card === null) return;
    shownFocus.current = focusAddress;
    if (typeof card.scrollIntoView === "function") card.scrollIntoView({ block: "center" });
    if (typeof card.focus === "function") card.focus({ preventScroll: true });
  }, [focusState.kind, targetKey, focusAddress, view]);
  const selected = selectedId === null || !online ? null : jobs?.find((j) => j.id === selectedId) ?? null;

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

  const tell = (words: string): void => setToast({ id: Date.now(), text: words, error: true });

  // ---- standing jobs: the one that is open, a new one, and one that is changed
  const standing = useJobs(canAct);
  const openStanding = (id: number): void => { setSelectedId(null); setPanel(null); setMaking(null); standing.setFailed(null); standing.setChosen(id); standing.look(); frontPanel("standing"); };
  const beginStanding = (form: Partial<StandingForm>): void => { standing.setChosen(null); setPanel(null); setEditing(null); setMaking(form); frontPanel(STANDING_NEW); };
  const edit = (id: number): void => {
    const job = standing.view?.jobs.find((j) => j.id === id);
    if (job === undefined) { tell("It is being read. Try again in a moment."); standing.look(); return; }
    setPanel(null);
    setEditing(id);
    setMaking(formOf(job));
    frontPanel(CHANGE_TITLE);
  };
  const begun = useRef<Partial<StandingForm>>({});
  if (making !== null) begun.current = making;

  // ---- changes to code: what is needed to ask for one is read when it is asked for
  const withBuilding = (then: () => void): void => {
    void api.building().then((v) => { setBuilding(v); then(); }).catch((e: unknown) => tell(said(e)));
  };
  const beginChange = (): void => withBuilding(() => { standing.setChosen(null); setMaking(null); setPanel(null); setChanging(true); frontPanel(BUILDING_NEW); });

  const begin = useRef<() => void>(() => undefined);
  begin.current = () => { const what = takeWork(); if (what === "later") beginStanding({}); else if (what === "change") beginChange(); else if (what === "code") withBuilding(() => { setPanel("code"); frontPanel(BUILDING_CODE); }); };
  useEffect(() => { begin.current(); return onBeginWork(() => begin.current()); }, []);

  const open = (i: WorkItem): void => {
    const id = i.key.slice(i.key.indexOf(":") + 1);
    if (i.kind === "job") openJob(id);
    else if (i.kind === "standing" && !(i.state === "you" && i.opens !== null)) openStanding(Number(id));
    else if (i.opens !== null) openAddress(i.opens);
  };
  const doing = useWorkDoing(tell, { change: (i) => edit(Number(i.key.slice("standing:".length))) });
  const everything = async (): Promise<void> => {
    if (!canAct) { tell(WORK_NOT_SENT); return; }
    try { await holdWork(view?.held === null); } catch (e) { tell(said(e)); }
  };

  // The jobs of a second computer have a place here only where there is one, or where some were kept.
  const other = workshopSetUp === true || (jobs ?? []).length > 0 || (approvals ?? []).length > 0;
  const waiting = approvals ?? [];
  // A job whose question stands here as a question is not a row as well.
  const items = (view?.items ?? []).filter((i) => !waiting.some((a) => i.key === `job:${a.jobId}`));
  const { going, standing: by } = groups(items);
  const held = view?.held !== null && view?.held !== undefined;
  const why = canAct ? undefined : WORK_OFFLINE_WHY;
  const chosen = standing.job === null ? selected === null ? null : `job:${selected.id}` : `standing:${standing.job.id}`;
  const never = view !== null && items.length === 0 && waiting.length === 0;

  const news = [
    { label: "Ask for something now", line: "It is answered in Chat, and goes on when you leave", icon: MessageSquare, onPress: () => (onAsk ?? (() => openAddress("/chat")))() },
    { label: "Something for later", line: "Once or on repeat, at the time you set", icon: CalendarClock, onPress: () => beginStanding({}) },
    { label: "A change to your code", line: "Made on a copy, checked, and put in by you", icon: Hammer, onPress: beginChange },
    { label: RECORD_MEETING, line: "What was said, decided and promised", icon: Mic, onPress: () => askToRecord() },
    { label: "Compare AIs", line: "The same work for several, and you choose", icon: Columns3, onPress: () => openAddress(COMPARE_PATH) },
    ...(other ? [{ label: "A job on another computer", line: "Research from files or the web", icon: Monitor, onPress: openNewJob }] : []),
  ];
  const more = [
    { label: RECORDINGS_TITLE, icon: Mic, onPress: () => openAddress(RECORDINGS_PATH) },
    { label: "Your code and its key", icon: FolderGit2, onPress: () => withBuilding(() => { setPanel("code"); frontPanel(BUILDING_CODE); }) },
    ...(spend === null || !other ? [] : [{ label: "Spending and the limit", icon: PiggyBank, onPress: () => setSpendOpen(true) }]),
    ...(other ? [{ label: "Schedules on another computer", icon: CalendarClock, onPress: () => { setPanel("schedules"); frontPanel("Schedules"); } }] : []),
  ];

  const group = (g: Group) => (
    <section key={g.id} aria-label={g.title} className="min-w-0">
      <SectionHeader title={g.title} count={g.items.length + (g.id === "you" ? waiting.length : 0)} />
      {g.id === "you" && questions}
      <WorkRows title={g.title} items={g.items} now={now} onOpen={open} onDo={doing.press} tell={tell} selected={chosen} sorts={g.id === "next"} />
    </section>
  );
  const questions = waiting.length > 0 && (
    <ul className="my-3 flex flex-col gap-3" aria-label="Questions">
      {waiting.map((a) => {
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
            <ApprovalCard a={approvalFor(a, jobs?.find((j) => j.id === a.jobId)?.spentPence ?? 0)}
              top={card.top} deadline={card.note} tone={card.tone} busy={busy}
              disabled={!canAct} why={why}
              onApprove={() => void answer(a.id, "approve")}
              onRefuse={() => void answer(a.id, "decline")}
              onOpen={jobs?.some((j) => j.id === a.jobId) ? () => openJob(a.jobId) : undefined} />
          </li>
        );
      })}
    </ul>
  );

  return (
    // On a desk an open sheet stands beside the page, not under it.
    <div className="lg:flex [&>main]:min-w-0">
      <Page title="Work" wide="full" actions={(
        <>
          {(held || items.some((i) => ["working", "next", "repeat"].includes(i.state))) && (
            <Button look={held ? "primary" : "secondary"} icon={held ? CirclePlay : Pause} waiting={all.busy.has("all")} disabled={!canAct} why={why} onClick={() => { void everything(); }}>{held ? "Carry on" : "Pause all"}</Button>
          )}
          <MoreMenu label="New work" items={canAct ? news : []} button={{ words: "New", icon: Plus }} />
          <MoreMenu label="More about work" items={canAct ? more : []} />
        </>
      )} line={(
        <>
          {view !== null && !never && <p role="status">{countWords(items, held)}{held && " What was done is kept, and nothing starts until you carry on. Chat still answers."}</p>}
          {spend !== null && (spend.monthPence > 0 || spend.tone !== "ordinary") && (
        <button type="button" onClick={() => setSpendOpen(true)}
          className={cx("inline-block max-w-full min-h-tap py-2 text-left underline decoration-border-strong underline-offset-4 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary",
            spend.tone === "warning" ? "text-attention" : spend.tone === "danger" ? "text-danger" : "text-text-secondary")}>
          {spendLineParts(spend).map((part, index) => part.figure
            ? <span key={index} className="tabular font-medium text-text">{part.text}</span>
            : <span key={index}>{part.text}</span>)}
        </button>
          )}
        </>
      )}>
        {staleLineText !== null && (
          <p role="status" className="mb-4 break-words text-md lg:text-sm text-text-secondary">{staleLineText}</p>
        )}
        {focusState.kind === "gone" && (
          <p role="status" className="mb-4 text-md lg:text-sm text-text-secondary">{focusState.line}</p>
        )}
        {view === null && !online && (
          <Empty icon={CloudOff} title={WORK_OFFLINE_TITLE}
            action={<Button look="secondary" disabled why={WORK_OFFLINE_WHY}>{WORK_RETRY_LABEL}</Button>}>
            {WORK_OFFLINE_BODY}
          </Empty>
        )}
        {view === null && online && lost === null && shownLoading && <SkeletonRows rows={3} label="Loading the work" />}
        {view === null && online && lost !== null && <ErrorState title="Couldn't load the work" reason={lost} onRetry={() => { void lookAtWork(); void load(); }} />}
        {never && <Nothing onStanding={beginStanding} onChange={beginChange} disabled={!canAct} />}
        {view !== null && !never && (
          <div className="work-columns">
            {(going.length > 0 || waiting.length > 0) && (
              <div className="flex min-w-0 flex-col gap-10">
                {waiting.length > 0 && !going.some((g) => g.id === "you") && (
                  <section aria-label="For you" className="min-w-0"><SectionHeader title="For you" count={waiting.length} />{questions}</section>
                )}
                {going.map(group)}
              </div>
            )}
            {by.length > 0 && <div className="flex min-w-0 flex-col gap-10">{by.map(group)}</div>}
          </div>
        )}
      </Page>
      <div ref={setBeside} className="contents" />
      <NewJobSheet open={newJobOpen && canAct} onClose={() => setNewJobOpen(false)} onStart={start} />
      <JobDetailSheet key={selected?.id ?? "none"} job={selected} open={selected !== null} onClose={() => setSelectedId(null)} onStop={stop} onRedirect={redirect} onAnswer={answer} answering={answering} now={now} />
      <SpendSheet open={spendOpen} summary={spend} offlineNote={spendOfflineNote}
        onClose={() => setSpendOpen(false)} onChanged={() => void load()}
        onOpenJob={(id) => { setSpendOpen(false); openJob(id); }} />
      {standing.view !== null && (
        <>
          <NewSheet open={making !== null} start={begun.current} view={standing.view} edit={editing} onClose={() => { setMaking(null); setEditing(null); }}
            onMade={(v) => { standing.setView(v); setMaking(null); void lookAtWork(); if (editing === null) { setMade(v.made); if (v.made !== null) standing.setChosen(v.made); } setEditing(null); }} />
          <OneSheet job={making === null ? standing.job : null} fresh={standing.job !== null && standing.job.id === made} now={now} busy={standing.busy} failed={standing.failed} onClose={() => standing.setChosen(null)}
            onDo={(what) => { void standing.act(what).then(() => lookAtWork()); }} onEnd={() => setEnding(true)} onEdit={() => { if (standing.job !== null) edit(standing.job.id); }} />
          <EndDialog open={ending && standing.job !== null} onEnd={() => { setEnding(false); void standing.act("end").then(() => lookAtWork()); }} onCancel={() => setEnding(false)} />
        </>
      )}
      {building !== null && changing && <NewChangeSheet open view={building} onClose={() => setChanging(false)} onView={setBuilding} onMade={() => { setChanging(false); void lookAtWork(); }} />}
      {building !== null && <CodeSheet open={panel === "code"} view={building} onClose={() => setPanel(null)} onView={setBuilding} />}
      <Sheet open={panel === "schedules"} title="Schedules" onClose={() => { setPanel(null); void lookAtWork(); }}><SchedulesSection beside={beside} /></Sheet>
      {doing.drawn}
      <Toast toast={toast} onGone={() => setToast(null)} />
    </div>
  );
}

/** Before there is any work: what there could be, each a press away. */
function Nothing({ onStanding, onChange, disabled }: { onStanding: (form: Partial<StandingForm>) => void; onChange: () => void; disabled: boolean }) {
  const ways = [
    ...STARTERS.map((s) => ({ key: s.ask, icon: s.form.every === "once" ? CalendarClock : Repeat, title: s.ask.trim().replace(/:$/, ""), line: s.line, press: () => onStanding({ ...s.form, ask: s.ask }) })),
    { key: "change", icon: Code, title: "Change one of your own products", line: "Say it in a sentence. An AI makes it on a copy, your checks run, and you put it in", press: onChange },
  ];
  return (
    <section aria-label="Ways to begin" className="flex flex-col gap-4">
      <p className="max-w-reading text-lg text-text">AGNTI works while you do something else. Give it something to do.</p>
      <ul className="ways">
        {ways.map(({ key, icon: Icon, title, line, press }) => (
          <li key={key} className="flex">
            <button type="button" onClick={press} disabled={disabled} className="flex min-h-tap w-full flex-col items-start gap-2 rounded-card border border-border p-5 text-left transition-colors duration-fast ease-out hover:border-border-control hover:bg-surface-hover active:bg-surface-selected">
              <Icon aria-hidden className="size-5 text-text-secondary" strokeWidth={1.75} />
              <span className="text-lg text-text">{title}</span>
              <span className="text-sm text-text-secondary">{line}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
