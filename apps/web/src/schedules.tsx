// The schedules section: what runs by itself, with a form to add one and words before ending one.
import { useEffect, useId, useState } from "react";
import { CircleAlert, Clock } from "lucide-react";
import { Dialog, Sheet } from "./overlays.tsx";
import {
  Button,
  Empty,
  ErrorState,
  Field,
  ListGroup,
  ListRow,
  SectionHeader,
  Segmented,
  SkeletonRows,
  cx,
  fieldBase,
  useShowSkeleton,
} from "./ui.tsx";
import { checkScheduleForm, costLine, scheduleLine } from "./schedule-model.ts";
import type { ScheduleErrors, ScheduleForm } from "./schedule-model.ts";
import { addSchedule, endSchedule, listSchedules, pauseSchedule } from "./schedules-api.ts";
import type { AddScheduleBody, ScheduleRow } from "./schedules-api.ts";

function message(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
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
          {failure && (
            <p role="alert" className="text-sm flex items-center gap-1 text-danger">
              <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />{failure}
            </p>
          )}
          <Button wide waiting={waiting} onClick={submit}>Add schedule</Button>
        </div>
      }>
      <div className="flex flex-col gap-4">
        <Field label="Title" value={form.title} onChange={(e) => set("title", e.target.value)} error={errors.title} />
        <div className="flex flex-col">
          <Segmented label="Kind of work" value={form.lane === "build" ? "build" : "research"}
            onChange={(v) => set("lane", v)}
            options={[{ value: "research", label: "Research" }, { value: "build", label: "Build" }]} />
          {errors.lane && (
            <p className="text-sm mt-1 flex items-center gap-1 text-danger">
              <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />{errors.lane}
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
              <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />{errors.ask}
            </p>
          )}
        </div>
        <Field label="Budget in pounds" hint="£0 runs without asking. Above £0, each run waits for your yes."
          inputMode="decimal" value={form.budget} onChange={(e) => set("budget", e.target.value)} error={errors.budget} />
        <Field label="Rule" hint="daily 06:30, weekdays 07:00 or every 2h"
          value={form.rule} onChange={(e) => set("rule", e.target.value)} error={errors.rule} />
        {open && cost && <p className="text-sm text-muted">{cost}</p>}
      </div>
    </Sheet>
  );
}

export function SchedulesSection() {
  const [rows, setRows] = useState<ScheduleRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [ending, setEnding] = useState<ScheduleRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const showSkeleton = useShowSkeleton(loading);

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await listSchedules();
      setRows(data);
    } catch (e) {
      setLoadError(message(e, "Could not load the schedules."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const add = async (body: AddScheduleBody) => {
    const row = await addSchedule(body);
    setRows((prev) => (prev ? [...prev, row] : [row]));
    setAdding(false);
  };

  const togglePause = async (schedule: ScheduleRow) => {
    const next = !schedule.paused;
    setActionError(null);
    setBusy(`${schedule.id}-pause`);
    try {
      await pauseSchedule(schedule.id, next);
      setRows((prev) =>
        prev ? prev.map((r) => (r.id === schedule.id ? { ...r, paused: next } : r)) : prev,
      );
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
    } catch (e) {
      setActionError(message(e, "Could not end the schedule."));
    } finally {
      setBusy(null);
    }
  };

  const now = new Date();

  return (
    <div>
      <SectionHeader title="Schedules" count={rows ? rows.filter((r) => r.endedAt === null).length : undefined} />
      {loadError ? (
        <ErrorState title="Could not load schedules" reason={loadError} onRetry={() => { void load(); }} />
      ) : rows === null ? (
        showSkeleton ? <SkeletonRows rows={2} label="Loading schedules" /> : null
      ) : rows.length === 0 ? (
        <Empty icon={Clock} title="Nothing runs by itself yet"
          action={<Button onClick={() => setAdding(true)}>Add a schedule</Button>}>
          Add a schedule to run a job at a set time.
        </Empty>
      ) : (
        <>
          <div className="mb-3 flex justify-end">
            <Button look="secondary" onClick={() => setAdding(true)}>Add a schedule</Button>
          </div>
          {actionError && (
            <p role="alert" className="text-sm mb-3 flex items-center gap-1 text-danger">
              <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />{actionError}
            </p>
          )}
          <ListGroup label="Schedules">
            {rows.filter((r) => r.endedAt === null).map((schedule) => (
              <ListRow key={schedule.id} title={schedule.title} line={scheduleLine(schedule, now)}
                trailing={schedule.endedAt === null ? (
                  <>
                    <Button look="quiet" waiting={busy === `${schedule.id}-pause`}
                      disabled={busy !== null && busy !== `${schedule.id}-pause`}
                      onClick={() => { void togglePause(schedule); }}>
                      {schedule.paused ? "Resume" : "Pause"}
                    </Button>
                    <Button look="danger-quiet" waiting={busy === `${schedule.id}-end`}
                      disabled={busy !== null && busy !== `${schedule.id}-end`}
                      onClick={() => setEnding(schedule)}>End</Button>
                  </>
                ) : undefined} />
            ))}
          </ListGroup>
          {rows.some((r) => r.endedAt !== null) && (
            <div className="mt-6">
              <h3 className="text-sm mb-3 font-medium text-text-secondary">Ended</h3>
              <ListGroup label="Ended schedules">
                {rows.filter((r) => r.endedAt !== null).map((schedule) => (
                  <ListRow key={schedule.id} title={schedule.title} line={scheduleLine(schedule, now)} />
                ))}
              </ListGroup>
            </div>
          )}
        </>
      )}
      <AddScheduleSheet open={adding} onClose={() => setAdding(false)} onAdd={add} />
      <Dialog open={ending !== null} title="End this schedule?"
        body="It will not run again. It stays in the record." action="End" cancel="Keep" danger
        onAction={() => { void confirmEnd(); }} onCancel={() => setEnding(null)} />
    </div>
  );
}
