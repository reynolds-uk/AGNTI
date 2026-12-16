// The New job sheet: a title, what to do, the kind of work, and how much it may spend.
import { useEffect, useId, useState } from "react";
import { CircleAlert } from "lucide-react";
import { Sheet } from "./overlays.tsx";
import { Button, Field, Segmented, cx, fieldBase } from "./ui.tsx";
import { checkNewJob } from "./new-job-model.ts";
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

  const submit = async () => {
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
      setFailure(e instanceof Error && e.message ? e.message : "Could not start the job.");
    } finally {
      setWaiting(false);
    }
  };

  return (
    <Sheet open={open} title="New job" onClose={close}
      footer={
        <div className="flex w-full flex-col gap-2">
          {failure && (
            <p role="alert" className="text-sm flex items-center gap-1 text-danger">
              <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />{failure}
            </p>
          )}
          <Button wide waiting={waiting} onClick={submit}>Start job</Button>
        </div>
      }>
      <div className="flex flex-col gap-4">
        <Field label="Title" value={title} onChange={(e) => setTitle(e.target.value)} error={errors.title} />
        <div className="flex flex-col">
          <label htmlFor={askId} className="text-sm mb-2 font-medium text-text">What to do</label>
          <textarea id={askId} value={ask} onChange={(e) => setAsk(e.target.value)}
            aria-invalid={errors.ask ? true : undefined}
            aria-describedby={errors.ask ? askBelow : undefined}
            className={cx(fieldBase, "min-h-28 py-2", errors.ask ? "border-danger hover:border-danger" : "border-border-control")} />
          {errors.ask && (
            <p id={askBelow} className="text-sm mt-1 flex items-center gap-1 text-danger">
              <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />{errors.ask}
            </p>
          )}
        </div>
        <Segmented label="Kind of work" value={lane} onChange={setLane}
          options={[{ value: "research", label: "Research" }, { value: "build", label: "Build" }]} />
        <Field label="Most it may spend (£)" hint="Anything above £0 asks for your yes first."
          inputMode="decimal" value={pounds} onChange={(e) => setPounds(e.target.value)} error={errors.pounds} />
      </div>
    </Sheet>
  );
}
