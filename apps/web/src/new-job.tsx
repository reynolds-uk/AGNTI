// The New job sheet: starters first, then a title, what to do, the kind of work, and how much it may spend.
// Design: the sheet opens on a short list of starters, with Start from nothing as a quiet last row.
// Design: choosing a starter fills the form and puts the cursor in the ask's blank; every field stays editable.
// Design: kind of work has a visible label, so Research and Build say what they choose between.
// Design: the spend cap is shown in plain money under its field, so the figure says what it measures.
// Design: offline is one quiet row rather than a large card, with no icon above it, and Start job stays the only primary button.
// Design: the offline row title wraps to two lines rather than being cut.
import { useEffect, useId, useRef, useState } from "react";
import { CircleAlert } from "lucide-react";
import { Sheet } from "./overlays.tsx";
import { Button, ErrorState, Field, ListGroup, ListRow, Segmented, cx, fieldBase, useOnline } from "./ui.tsx";
import {
  JOB_STARTERS,
  starterFill,
  starterLine,
} from "./job-starters.ts";
import type { JobStarter } from "./job-starters.ts";
import {
  NEW_JOB_ERROR_REASON,
  checkNewJob,
  newJobAnnouncement,
  newJobCapLine,
  newJobSurface,
  poundsError,
} from "./new-job-model.ts";
import type { NewJobBody, NewJobErrors, NewJobForm, NewJobStart } from "./new-job-model.ts";
import { useWorkshopSetUp } from "./workshop-hook.ts";
import { newJobWorkshopLine } from "./workshop-model.ts";

type FocusTarget = { field: "title" } | { field: "ask"; start: number; end: number };

export function NewJobSheet({ open, onClose, onStart, initial }: {
  open: boolean;
  onClose: () => void;
  onStart: (body: NewJobBody) => Promise<void>;
  /** Gallery-only starting step and field values; without it the sheet opens on the starters. */
  initial?: NewJobStart;
}) {
  const [stage, setStage] = useState<"choose" | "edit">(initial?.step ?? "choose");
  const [title, setTitle] = useState(initial?.form.title ?? "");
  const [ask, setAsk] = useState(initial?.form.ask ?? "");
  const [lane, setLane] = useState<NewJobForm["lane"]>(initial?.form.lane ?? "research");
  const [pounds, setPounds] = useState(initial?.form.pounds ?? "");
  const [errors, setErrors] = useState<NewJobErrors>(() => ({ ...(initial?.errors ?? {}) }));
  const [failure, setFailure] = useState<string | null>(initial?.failure ?? null);
  const [waiting, setWaiting] = useState(initial?.waiting ?? false);
  const [focusTick, setFocusTick] = useState(0);
  const formRef = useRef<HTMLDivElement>(null);
  const askRef = useRef<HTMLTextAreaElement>(null);
  const focusTarget = useRef<FocusTarget | null>(null);
  const askId = useId();
  const askBelow = `${askId}-below`;
  const online = useOnline();
  const state = newJobSurface({ online, starting: waiting, failure, form: { title, ask, lane, pounds } });
  const starting = state.kind === "loading";
  const capLine = newJobCapLine(pounds);
  const workshopLine = newJobWorkshopLine(useWorkshopSetUp(open && online));

  const clear = () => {
    setStage("choose");
    setTitle("");
    setAsk("");
    setLane("research");
    setPounds("");
    setErrors({});
    setFailure(null);
    setWaiting(false);
    focusTarget.current = null;
  };

  useEffect(() => {
    if (!open) clear();
  }, [open]);

  useEffect(() => {
    if (stage !== "edit") return;
    const target = focusTarget.current;
    if (!target) return;
    focusTarget.current = null;
    if (target.field === "title") {
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
      return;
    }
    const field = askRef.current;
    if (!field) return;
    field.focus();
    field.setSelectionRange(target.start, target.end);
  }, [stage, focusTick]);

  const chooseStarter = (starter: JobStarter) => {
    const filled = starterFill(starter);
    setTitle(filled.form.title);
    setAsk(filled.form.ask);
    setLane(filled.form.lane);
    setPounds(filled.form.pounds);
    setErrors({});
    setFailure(null);
    focusTarget.current = { field: "ask", start: filled.blank.start, end: filled.blank.end };
    setFocusTick((tick) => tick + 1);
    setStage("edit");
  };

  const startFromNothing = () => {
    setTitle("");
    setAsk("");
    setLane("research");
    setPounds("");
    setErrors({});
    setFailure(null);
    focusTarget.current = { field: "title" };
    setFocusTick((tick) => tick + 1);
    setStage("edit");
  };

  const close = () => {
    clear();
    onClose();
  };

  const edited = () => {
    if (failure !== null) setFailure(null);
  };

  const clearError = (key: keyof NewJobErrors) => {
    setErrors((prev) => {
      if (prev[key] === undefined) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const changePounds = (value: string) => {
    setPounds(value);
    edited();
    setErrors((prev) => {
      if (prev.pounds === undefined) return prev;
      const next = { ...prev };
      const reason = poundsError(value);
      if (reason) next.pounds = reason;
      else delete next.pounds;
      return next;
    });
  };

  const blurPounds = () => {
    const reason = poundsError(pounds);
    setErrors((prev) => {
      const next = { ...prev };
      if (reason) next.pounds = reason;
      else delete next.pounds;
      return next;
    });
  };

  const submit = async () => {
    if (!online || waiting) return;
    const checked = checkNewJob({ title, ask, lane, pounds });
    if (!checked.ok) {
      setErrors(checked.errors);
      setFailure(null);
      return;
    }
    setErrors({});
    setFailure(null);
    setWaiting(true);
    try {
      await onStart(checked.body);
    } catch (e) {
      setFailure(e instanceof Error && e.message ? e.message : NEW_JOB_ERROR_REASON);
    } finally {
      setWaiting(false);
    }
  };

  const offlineWhy = state.kind === "offline" ? state.why : undefined;

  const showFooter = state.kind === "offline" || stage === "edit";

  return (
    <Sheet open={open} title="New job" onClose={close}
      footer={showFooter ? (
        <div className="flex w-full flex-col gap-2">
          <Button wide waiting={starting} disabled={state.kind === "offline"} why={offlineWhy}
            onClick={() => { void submit(); }}>
            Start job
            {offlineWhy && <span className="sr-only">{". "}{offlineWhy}</span>}
          </Button>
        </div>
      ) : undefined}>
      <p role="status" className="sr-only">{newJobAnnouncement(state)}</p>
      {state.kind === "offline" && (
        <ListGroup label="New job">
          <ListRow
            title={<span className="line-clamp-2 whitespace-normal break-words">{state.title}</span>}
            line={state.body} />
        </ListGroup>
      )}
      {state.kind !== "offline" && workshopLine !== null && (
        <p role="status" className="mb-4 break-words text-md text-text">{workshopLine}</p>
      )}
      {state.kind !== "offline" && stage === "choose" && (
        <div className="flex flex-col gap-4">
          <p className="text-md text-text-secondary">Pick a starter to fill in the form. You can change anything before you start.</p>
          <ListGroup label="Starters">
            {JOB_STARTERS.map((starter) => (
              <ListRow key={starter.id}
                title={<span className="line-clamp-2 whitespace-normal break-words">{starter.name}</span>}
                line={<span className="break-words">{starterLine(starter)}</span>}
                onClick={() => chooseStarter(starter)} />
            ))}
          </ListGroup>
          <Button look="quiet" wide onClick={startFromNothing}>Start from nothing</Button>
        </div>
      )}
      {state.kind !== "offline" && stage === "edit" && (
        <div ref={formRef} className="flex flex-col gap-4">
          {state.kind === "error" && (
            <ErrorState title={state.title} reason={state.reason} onRetry={() => { void submit(); }} />
          )}
          <p className="text-md text-text-secondary">Write what to do, pick the kind of work and set the most it may spend.</p>
          <Field label="Title" value={title} disabled={starting}
            onChange={(e) => { setTitle(e.target.value); clearError("title"); edited(); }}
            error={errors.title} />
          <div className="flex flex-col">
            <label htmlFor={askId} className="text-sm mb-2 font-medium text-text">What to do</label>
            <textarea id={askId} ref={askRef} value={ask} disabled={starting}
              onChange={(e) => { setAsk(e.target.value); clearError("ask"); edited(); }}
              aria-invalid={errors.ask ? true : undefined}
              aria-describedby={errors.ask ? askBelow : undefined}
              className={cx(fieldBase, "min-h-28 py-2", errors.ask ? "border-danger hover:border-danger" : "border-border-control")} />
            {errors.ask && (
              <p id={askBelow} className="text-sm mt-1 flex items-center gap-1 text-danger">
                <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
                <span className="min-w-0 break-words">{errors.ask}</span>
              </p>
            )}
          </div>
          <div className="flex flex-col">
            <span aria-hidden className="text-sm mb-2 font-medium text-text">Kind of work</span>
            <Segmented label="Kind of work" value={lane}
              onChange={(v) => { if (starting) return; setLane(v); edited(); }}
              options={[{ value: "research", label: "Research" }, { value: "build", label: "Build" }]} />
          </div>
          <div className="flex flex-col gap-1">
            <Field label="Most it may spend (£)" hint="Anything above £0 asks for your yes first."
              inputMode="decimal" enterKeyHint="done" value={pounds} disabled={starting}
              onChange={(e) => changePounds(e.target.value)} onBlur={blurPounds} error={errors.pounds} />
            {capLine && <p className="text-md text-text-secondary">{capLine}</p>}
          </div>
        </div>
      )}
      {open && !showFooter && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
    </Sheet>
  );
}
