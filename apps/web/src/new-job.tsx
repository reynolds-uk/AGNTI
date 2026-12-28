// The New job sheet: a title, what to do, the kind of work, and how much it may spend.
// Design: the sheet opens with one plain line saying what to do, then the fields in order.
// Design: kind of work has a visible label, so Research and Build say what they choose between.
// Design: the spend cap is shown in plain money under its field, so the figure says what it measures.
// Design: offline is one quiet row rather than a large card, with no icon above it, and Start job stays the only primary button.
// Design: the offline row title wraps to two lines rather than being cut.
import { useEffect, useId, useState } from "react";
import { CircleAlert } from "lucide-react";
import { Sheet } from "./overlays.tsx";
import { Button, ErrorState, Field, ListGroup, ListRow, Segmented, cx, fieldBase, useOnline } from "./ui.tsx";
import {
  NEW_JOB_ERROR_REASON,
  checkNewJob,
  newJobAnnouncement,
  newJobCapLine,
  newJobSurface,
  poundsError,
} from "./new-job-model.ts";
import type { NewJobBody, NewJobErrors, NewJobForm } from "./new-job-model.ts";

export function NewJobSheet({ open, onClose, onStart }: {
  open: boolean;
  onClose: () => void;
  onStart: (body: NewJobBody) => Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [ask, setAsk] = useState("");
  const [lane, setLane] = useState<NewJobForm["lane"]>("research");
  const [pounds, setPounds] = useState("");
  const [errors, setErrors] = useState<NewJobErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const askId = useId();
  const askBelow = `${askId}-below`;
  const online = useOnline();
  const state = newJobSurface({ online, starting: waiting, failure, form: { title, ask, lane, pounds } });
  const starting = state.kind === "loading";
  const capLine = newJobCapLine(pounds);

  const clear = () => {
    setTitle("");
    setAsk("");
    setLane("research");
    setPounds("");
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

  return (
    <Sheet open={open} title="New job" onClose={close}
      footer={
        <div className="flex w-full flex-col gap-2">
          <Button wide waiting={starting} disabled={state.kind === "offline"} why={offlineWhy}
            onClick={() => { void submit(); }}>
            Start job
            {offlineWhy && <span className="sr-only">{". "}{offlineWhy}</span>}
          </Button>
        </div>
      }>
      <p role="status" className="sr-only">{newJobAnnouncement(state)}</p>
      {state.kind === "offline" && (
        <ListGroup label="New job">
          <ListRow
            title={<span className="line-clamp-2 whitespace-normal break-words">{state.title}</span>}
            line={state.body} />
        </ListGroup>
      )}
      {state.kind !== "offline" && (
        <div className="flex flex-col gap-4">
          {state.kind === "error" && (
            <ErrorState title={state.title} reason={state.reason} onRetry={() => { void submit(); }} />
          )}
          <p className="text-md text-text-secondary">Write what to do, pick the kind of work and set the most it may spend.</p>
          <Field label="Title" value={title} disabled={starting}
            onChange={(e) => { setTitle(e.target.value); clearError("title"); edited(); }}
            error={errors.title} />
          <div className="flex flex-col">
            <label htmlFor={askId} className="text-sm mb-2 font-medium text-text">What to do</label>
            <textarea id={askId} value={ask} disabled={starting}
              onChange={(e) => { setAsk(e.target.value); clearError("ask"); edited(); }}
              aria-invalid={errors.ask ? true : undefined}
              aria-describedby={errors.ask ? askBelow : undefined}
              className={cx(fieldBase, "min-h-28 py-2", errors.ask ? "border-danger hover:border-danger" : "border-border-control")} />
            {errors.ask && (
              <p id={askBelow} className="text-sm mt-1 flex items-center gap-1 text-danger">
                <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />{errors.ask}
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
    </Sheet>
  );
}
