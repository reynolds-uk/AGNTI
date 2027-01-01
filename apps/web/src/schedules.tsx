// The schedules section: what runs by itself, with a form to add one and words before ending one.
// Design: the section says in one line what it is for, and groups active and ended schedules under headings with true counts.
// Design: schedule titles wrap to two lines, and empty and offline states are one quiet row rather than a large card.
// Design: Add controls are quiet; New job is the one primary button on Work.
// Design: a quiet row explains when there are ended schedules but none active.
import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, ChevronRight } from "lucide-react";
import { Dialog, Sheet } from "./overlays.tsx";
import {
  Button,
  ErrorState,
  Field,
  ListGroup,
  ListRow,
  SectionHeader,
  Segmented,
  SkeletonRows,
  Tag,
  cx,
  fieldBase,
  useDesk,
  useOnline,
} from "./ui.tsx";
import { frontPanel } from "./panel-room.ts";
import { ScheduleSheet } from "./schedule-sheet.tsx";
import {
  SCHEDULE_ADD_OFFLINE_WHY,
  SCHEDULE_EMPTY_ADD,
  SCHEDULE_EMPTY_BODY,
  SCHEDULE_NO_ACTIVE_TITLE,
  SCHEDULE_RETRY_LABEL,
  checkScheduleForm,
  costLine,
  scheduleAnnouncement,
  scheduleFormAnnouncement,
  scheduleFormSurface,
  scheduleSurface,
} from "./schedule-model.ts";
import type { ScheduleErrors, ScheduleForm } from "./schedule-model.ts";
import { addSchedule, endSchedule, listSchedules, pauseSchedule } from "./schedules-api.ts";
import type { AddScheduleBody, ScheduleRow } from "./schedules-api.ts";
import { useShownLoading } from "./use-shown-loading.ts";

function message(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

function wrapTitle(text: string) {
  return <span className="line-clamp-2 whitespace-normal break-words">{text}</span>;
}

function AddScheduleSheet({ open, onClose, onAdd }: {
  open: boolean;
  onClose: () => void;
  onAdd: (body: AddScheduleBody) => Promise<void>;
}) {
  const [form, setForm] = useState<ScheduleForm>({
    title: "",
    lane: "research",
    ask: "",
    budget: "",
    rule: "",
  });
  const [errors, setErrors] = useState<ScheduleErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const askId = useId();
  const askBelow = `${askId}-below`;
  const online = useOnline();
  const state = scheduleFormSurface({ online, waiting, failure, form });
  const offline = state.kind === "offline";

  const clear = () => {
    setForm({ title: "", lane: "research", ask: "", budget: "", rule: "" });
    setErrors({});
    setFailure(null);
    setWaiting(false);
  };

  useEffect(() => {
    if (!open) clear();
  }, [open]);

  const close = () => {
    clear();
    onClose();
  };

  const set = (key: keyof ScheduleForm, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
  };

  const submit = async () => {
    if (!online || waiting) return;
    const checked = checkScheduleForm(form);
    if (!checked.ok) {
      setErrors(checked.errors);
      setFailure(null);
      return;
    }
    setErrors({});
    setFailure(null);
    setWaiting(true);
    try {
      await onAdd({
        title: checked.body.title,
        lane: checked.body.lane === "build" ? "build" : "research",
        ask: checked.body.ask,
        budgetPence: checked.body.budgetPence,
        rule: checked.body.rule,
      });
    } catch (e) {
      setFailure(message(e, "Could not add the schedule."));
    } finally {
      setWaiting(false);
    }
  };

  const budgetText = form.budget.trim();
  const pence = /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(budgetText)
    ? Math.round(Number(budgetText) * 100)
    : 0;
  const cost = costLine(form.rule, pence, new Date());

  return (
    <Sheet open={open} title="Add a schedule" onClose={close}
      footer={
        <div className="flex w-full flex-col gap-2">
          {state.kind === "error" && (
            <p role="alert" className="text-md flex items-center gap-1 text-danger">
              <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} /><span className="min-w-0 break-words">{state.reason}</span>
            </p>
          )}
          <Button wide waiting={waiting} disabled={offline}
            why={offline ? SCHEDULE_ADD_OFFLINE_WHY : undefined} onClick={() => { void submit(); }}>
            Add schedule
            {offline && <span className="sr-only">{". "}{SCHEDULE_ADD_OFFLINE_WHY}</span>}
          </Button>
        </div>
      }>
      <p role="status" className="sr-only">{scheduleFormAnnouncement(state)}</p>
      <p className="text-md mb-4 text-text-secondary">A schedule runs a job by itself, at the time its rule sets.</p>
      {offline ? (
        <ListGroup label="Add a schedule">
          <ListRow title={wrapTitle(state.title)} line={state.body} />
        </ListGroup>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Title" value={form.title} onChange={(e) => set("title", e.target.value)} error={errors.title} />
          <div className="flex flex-col">
            <Segmented label="Kind of work" value={form.lane === "build" ? "build" : "research"}
              onChange={(v) => set("lane", v)}
              options={[{ value: "research", label: "Research" }, { value: "build", label: "Build" }]} />
            {errors.lane && (
              <p className="text-sm mt-1 flex items-center gap-1 text-danger">
                <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} /><span className="min-w-0 break-words">{errors.lane}</span>
              </p>
            )}
          </div>
          <div className="flex flex-col">
            <label htmlFor={askId} className="text-sm mb-2 font-medium text-text">What to do</label>
            <textarea id={askId} value={form.ask} onChange={(e) => set("ask", e.target.value)}
              aria-invalid={errors.ask ? true : undefined}
              aria-describedby={errors.ask ? askBelow : undefined}
              className={cx(fieldBase, "min-h-28 py-2", errors.ask ? "border-danger hover:border-danger" : "border-border-control")} />
            {errors.ask && (
              <p id={askBelow} className="text-sm mt-1 flex items-center gap-1 text-danger">
                <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} /><span className="min-w-0 break-words">{errors.ask}</span>
              </p>
            )}
          </div>
          <Field label="Budget in pounds" hint="£0 runs without asking. Above £0, each job waits for your yes."
            inputMode="decimal" value={form.budget} onChange={(e) => set("budget", e.target.value)} error={errors.budget} />
          <Field label="Rule" hint="daily 06:30, weekdays 07:00 or every 2h"
            value={form.rule} onChange={(e) => set("rule", e.target.value)} error={errors.rule} />
          {open && cost && <p className="text-md text-text-secondary">{cost}</p>}
        </div>
      )}
    </Sheet>
  );
}

export function SchedulesSection({ beside = null }: {
  /** Where a desk draws the schedule sheets: beside the page. Without it they are drawn in place. */
  beside?: HTMLElement | null;
} = {}) {
  const desk = useDesk();
  const [rows, setRows] = useState<ScheduleRow[] | null>(null);
  const [fetching, setFetching] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [ending, setEnding] = useState<ScheduleRow | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const online = useOnline();
  const loading = fetching && rows === null;
  const shownLoading = useShownLoading(loading);

  const load = async () => {
    setFetching(true);
    setLoadError(null);
    try {
      const data = await listSchedules();
      setRows(data);
    } catch (e) {
      setLoadError(message(e, "Could not load the schedules."));
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const add = async (body: AddScheduleBody) => {
    setNotice("");
    const row = await addSchedule(body);
    setRows((prev) => (prev ? [...prev, row] : [row]));
    setNotice("Schedule added.");
    setAdding(false);
  };

  const togglePause = async (schedule: ScheduleRow) => {
    const next = !schedule.paused;
    setActionError(null);
    setNotice("");
    setBusy(`${schedule.id}-pause`);
    try {
      await pauseSchedule(schedule.id, next);
      setRows((prev) =>
        prev ? prev.map((r) => (r.id === schedule.id ? { ...r, paused: next } : r)) : prev,
      );
      setNotice(next ? "Schedule resumed." : "Schedule paused.");
    } catch (e) {
      setActionError(message(e, next ? "Could not resume the schedule." : "Could not pause the schedule."));
    } finally {
      setBusy(null);
    }
  };

  const confirmEnd = async () => {
    const schedule = ending;
    if (!schedule) return;
    setEnding(null);
    setActionError(null);
    setNotice("");
    setBusy(`${schedule.id}-end`);
    try {
      await endSchedule(schedule.id);
      setRows((prev) =>
        prev
          ? prev.map((r) =>
              r.id === schedule.id ? { ...r, endedAt: new Date().toISOString(), paused: false } : r,
            )
          : prev,
      );
      setSelectedId((current) => (current === schedule.id ? null : current));
      setNotice("Schedule ended.");
    } catch (e) {
      setActionError(message(e, "Could not end the schedule."));
    } finally {
      setBusy(null);
    }
  };

  const now = new Date();
  const surface = scheduleSurface({
    online,
    loading: loading || shownLoading,
    error: loadError,
    schedules: rows,
    now,
  });
  const loaded = surface.kind === "one" || surface.kind === "many";
  const count = loaded ? surface.count : undefined;
  const selected = selectedId === null ? null : rows?.find((row) => row.id === selectedId) ?? null;
  const openSchedule = (schedule: ScheduleRow) => {
    setActionError(null);
    setSelectedId(schedule.id);
    frontPanel("schedule");
  };

  const sheets = (
    <>
      <AddScheduleSheet open={adding} onClose={() => setAdding(false)} onAdd={add} />
      <ScheduleSheet schedule={selected} online={online} busy={busy} actionError={actionError}
        now={now} onClose={() => setSelectedId(null)}
        onTogglePause={(schedule) => { void togglePause(schedule); }}
        onEnd={(schedule) => setEnding(schedule)} />
    </>
  );

  return (
    <div>
      <SectionHeader title="Schedules" count={count} />
      {surface.kind !== "empty" && (
        <p className="text-md mb-3 text-text-secondary">Jobs that start by themselves, at a time set by their rule.</p>
      )}
      <p role="status" className="sr-only">{scheduleAnnouncement(surface)}</p>
      <p role="status" className="sr-only">{notice}</p>
      {surface.kind === "offline" && (
        <ListGroup label="Schedules">
          <ListRow title={wrapTitle(surface.title)} line={surface.body}
            trailing={<Button look="secondary" disabled why={surface.why}>
              {SCHEDULE_RETRY_LABEL}<span className="sr-only">{". "}{surface.why}</span>
            </Button>} />
        </ListGroup>
      )}
      {surface.kind === "loading" && shownLoading && <SkeletonRows rows={2} label={surface.label} />}
      {surface.kind === "error" && (
        <ErrorState title={surface.title} reason={surface.reason} onRetry={() => { void load(); }} />
      )}
      {surface.kind === "empty" && (
        <ListGroup label="Schedules">
          <ListRow title={wrapTitle(surface.title)} line={surface.body}
            trailing={!adding && (
              <Button look="quiet" onClick={() => setAdding(true)}>{SCHEDULE_EMPTY_ADD}</Button>
            )} />
        </ListGroup>
      )}
      {loaded && (
        <>
          {!adding && (
            <div className="mb-3 flex justify-end">
              <Button look="quiet" onClick={() => setAdding(true)}>Add a schedule</Button>
            </div>
          )}
          {surface.active.length > 0 ? (
            <ListGroup label="Schedules">
              {surface.active.map(({ schedule, title, line, badge }) => (
                <ListRow key={schedule.id} title={wrapTitle(title)} line={line}
                  onClick={() => openSchedule(schedule)}
                  trailing={(
                    <>
                      {badge && <Tag>{badge}</Tag>}
                      <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
                    </>
                  )} />
              ))}
            </ListGroup>
          ) : (
            <ListGroup label="Schedules">
              <ListRow title={wrapTitle(SCHEDULE_NO_ACTIVE_TITLE)} line={SCHEDULE_EMPTY_BODY} />
            </ListGroup>
          )}
          {surface.ended.length > 0 && (
            <div className="mt-6">
              <SectionHeader title="Ended" count={surface.ended.length} />
              <ListGroup label="Ended schedules">
                {surface.ended.map(({ schedule, title, line }) => (
                  <ListRow key={schedule.id} title={wrapTitle(title)} line={line} />
                ))}
              </ListGroup>
            </div>
          )}
        </>
      )}
      {desk && beside ? createPortal(sheets, beside) : sheets}
      <Dialog open={ending !== null} title="End this schedule?"
        body="It will not run again. It stays in the list of what ran." action="End" cancel="Keep" danger
        onAction={() => { void confirmEnd(); }} onCancel={() => setEnding(null)} />
    </div>
  );
}
