// The New task sheet: write one task file for the factory inbox, with a live preview.
// Design: the preview shows the exact file text as it will be written, updated as the fields change.
// Design: each refusal sits beside the field it is about, or in one alert when it is about the whole task.
// Design: the files list gives every path a New tick, so the preview adds (new) where it belongs.
// Design: sending stays the one primary action; offline or unset inbox disables it with its reason.
import { useId, useState } from "react";
import { CircleAlert } from "lucide-react";
import { Sheet } from "./overlays.tsx";
import { Button, Field, cx, fieldBase, useOnline } from "./ui.tsx";
import type { FactoryInboxTask } from "./factory-model.ts";
import { NOT_AVAILABLE_YET } from "./factory-model.ts";
import { sendFactoryTask } from "./factory-api.ts";
import {
  EMPTY_FACTORY_TASK_FORM,
  INBOX_UNSET_WORDS,
  NEW_TASK_LABEL,
  checkFactoryTask,
  parseTaskLines,
  previewTaskFile,
  taskErrorsFromServer,
} from "./factory-task-model.ts";
import type { FactoryTaskErrors, FactoryTaskField, FactoryTaskForm } from "./factory-task-model.ts";

const SEND_LABEL = "Send task";
const SEND_FALLBACK = "The task could not be sent.";

function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} className="text-sm mt-1 flex items-center gap-1 text-danger">
      <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

function LinesField({ label, hint, value, error, disabled, onChange }: {
  label: string;
  hint: string;
  value: string;
  error?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const below = `${id}-below`;
  return (
    <div className="flex flex-col">
      <label htmlFor={id} className="text-sm mb-2 font-medium text-text">{label}</label>
      <textarea id={id} value={value} disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={below}
        className={cx(fieldBase, "min-h-24 py-2", error ? "border-danger hover:border-danger" : "border-border-control")} />
      {error ? <FieldError id={below}>{error}</FieldError> : (
        <p id={below} className="text-sm mt-1 text-text-secondary">{hint}</p>
      )}
    </div>
  );
}

export interface NewTaskSheetProps {
  open: boolean;
  onClose: () => void;
  onSent?: (task: FactoryInboxTask) => void | Promise<void>;
  inboxTasks?: readonly FactoryInboxTask[];
  inboxUnset?: boolean;
  inboxUnavailable?: boolean;
  now?: Date;
  initialForm?: FactoryTaskForm;
  initialServerError?: string | null;
}

export function NewTaskSheet({
  open,
  onClose,
  onSent,
  inboxTasks = [],
  inboxUnset = false,
  inboxUnavailable = false,
  now = new Date(),
  initialForm,
  initialServerError = null,
}: NewTaskSheetProps) {
  const online = useOnline();
  const [form, setForm] = useState<FactoryTaskForm>(() => initialForm ?? EMPTY_FACTORY_TASK_FORM);
  const [errors, setErrors] = useState<FactoryTaskErrors>(() =>
    initialServerError ? taskErrorsFromServer(initialServerError) : {});
  const [waiting, setWaiting] = useState(false);
  const paths = parseTaskLines(form.mayTouch);
  const preview = previewTaskFile(form, now, inboxTasks.map((task) => task.name));

  const clearError = (field: FactoryTaskField) => {
    setErrors((prev) => {
      const next = { ...prev };
      delete next[field];
      if (prev.form !== undefined) delete next.form;
      return next;
    });
  };

  const setField = (field: Exclude<FactoryTaskField, "mayTouch">, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    clearError(field);
  };

  const setMayTouch = (value: string) => {
    setForm((prev) => ({ ...prev, mayTouch: value }));
    clearError("mayTouch");
  };

  const toggleNew = (path: string, checked: boolean) => {
    setForm((prev) => ({
      ...prev,
      newPaths: checked
        ? Array.from(new Set([...prev.newPaths, path]))
        : prev.newPaths.filter((item) => item !== path),
    }));
  };

  const submit = async () => {
    if (!online || inboxUnset || inboxUnavailable || waiting) return;
    const checked = checkFactoryTask(form);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    setWaiting(true);
    try {
      const task = await sendFactoryTask(checked.body);
      if (onSent) await onSent(task);
    } catch (cause) {
      const message = cause instanceof Error && cause.message ? cause.message : SEND_FALLBACK;
      setErrors(taskErrorsFromServer(message));
    } finally {
      setWaiting(false);
    }
  };

  const why = !online
    ? "You're offline"
    : inboxUnset
      ? INBOX_UNSET_WORDS
      : inboxUnavailable
        ? `The factory inbox: ${NOT_AVAILABLE_YET}.`
        : undefined;

  return (
    <Sheet open={open} title={NEW_TASK_LABEL} onClose={onClose}
      footer={(
        <div className="flex w-full flex-col gap-2">
          <Button wide waiting={waiting} disabled={why !== undefined} why={why}
            onClick={() => { void submit(); }}>
            {SEND_LABEL}
            {why && <span className="sr-only">{". "}{why}</span>}
          </Button>
        </div>
      )}>
      <p role="status" className="sr-only">{waiting ? "Sending the task" : ""}</p>
      <div className="flex flex-col gap-4">
        {inboxUnset && <p className="text-md text-text-secondary">{INBOX_UNSET_WORDS}</p>}
        {inboxUnavailable && <p className="text-md text-text-secondary">{`The factory inbox: ${NOT_AVAILABLE_YET}.`}</p>}
        {errors.form && (
          <p role="alert" className="flex items-center gap-1 rounded-card border border-danger bg-danger-bg p-4 text-md text-danger">
            <CircleAlert aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            <span className="min-w-0 break-words">{errors.form}</span>
          </p>
        )}
        <Field label="Title" value={form.title} disabled={waiting}
          onChange={(event) => setField("title", event.target.value)} error={errors.title} />
        <LinesField label="What should be true" hint="One short paragraph on what the task must achieve."
          value={form.goal} error={errors.goal} disabled={waiting}
          onChange={(value) => setField("goal", value)} />
        <LinesField label="Done looks like" hint="One line for each thing that should be true when it is done."
          value={form.doneLooksLike} error={errors.doneLooksLike} disabled={waiting}
          onChange={(value) => setField("doneLooksLike", value)} />
        <div className="flex flex-col">
          <LinesField label="Files it may touch" hint="One path per line. Tick New for a file that does not exist yet."
            value={form.mayTouch} error={errors.mayTouch} disabled={waiting}
            onChange={setMayTouch} />
          {paths.length > 0 && (
            <ul aria-label="New files" className="mt-2 flex flex-col gap-1">
              {paths.map((path, index) => (
                <li key={`${path}:${index}`}>
                  <label className="flex min-h-tap items-center gap-3 text-md text-text">
                    <input type="checkbox" checked={form.newPaths.includes(path)} disabled={waiting}
                      aria-label={`New: ${path}`}
                      onChange={(event) => toggleNew(path, event.target.checked)}
                      className="size-5 shrink-0 rounded-inner border border-border-control accent-accent" />
                    <span className="min-w-0 flex-1 break-words font-mono text-sm">{path}</span>
                    <span className="shrink-0 text-sm text-text-secondary">new</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <LinesField label="How it is checked" hint="One shell check per line, such as node --test <path>."
          value={form.doneWhen} error={errors.doneWhen} disabled={waiting}
          onChange={(value) => setField("doneWhen", value)} />
        <div className="flex flex-col">
          <p className="text-sm mb-2 font-medium text-text">Preview</p>
          <pre aria-label="Preview" className="max-h-64 overflow-x-auto rounded-card border border-border bg-surface px-4 py-3 text-sm">
            <code className="block whitespace-pre-wrap break-words font-mono text-sm text-text lg:whitespace-pre">{preview}</code>
          </pre>
        </div>
      </div>
    </Sheet>
  );
}
