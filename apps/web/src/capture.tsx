// The Add a note sheet: one growing text box, a kind, a project and Save as the one primary button.
// Design: the text box is the one clear thing first, growing with what is typed up to twelve rows.
// Design: kind is Note, Decision, Fact or Promise; Promise adds its due day, shown as words through dates.ts.
// Design: the project is the last one used on this device and can be changed; the last saved project is kept.
// Design: offline says plainly that a note cannot be saved now and keeps the text and draft.
// Design: after saving, one quiet line says Saved to <project> with Undo for ten seconds.
// Design: a draft stays on the device and comes back after closing the sheet by mistake.
// Design: a project's page opens the sheet with its project chosen; a draft being written keeps its own project.
import { useEffect, useId, useLayoutEffect, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { CloudOff } from "lucide-react";
import { api } from "./api.ts";
import { openItem } from "./item-reader.tsx";
import { signedOut } from "./signed-out.ts";
import { Sheet } from "./overlays.tsx";
import {
  Button,
  ErrorState,
  Field,
  ListGroup,
  ListRow,
  Segmented,
  cx,
  fieldBase,
  useDesk,
  useOnline,
} from "./ui.tsx";
import {
  CAPTURE_CANCEL_LABEL,
  CAPTURE_CONFIDENTIAL_DRAFT_LINE,
  CAPTURE_CONFIDENTIAL_LABEL,
  CAPTURE_CONFIDENTIAL_LINE,
  CAPTURE_CONFIDENTIAL_OPEN_LABEL,
  CAPTURE_DRAFT_HINT,
  CAPTURE_DUE_HINT,
  CAPTURE_DUE_LABEL,
  CAPTURE_ERROR_REASON,
  CAPTURE_KIND_LABEL,
  CAPTURE_LOADING_PROJECTS_LABEL,
  CAPTURE_OFFLINE_WHY,
  CAPTURE_NO_PROJECT_LABEL,
  CAPTURE_PROJECTS_ERROR_BODY,
  CAPTURE_PROJECT_LABEL,
  CAPTURE_SAVE_LABEL,
  CAPTURE_SAVING_WHY,
  CAPTURE_TEXT_LABEL,
  CAPTURE_TITLE,
  CAPTURE_UNDO_MS,
  captureAnnouncement,
  captureDueDay,
  captureDueLine,
  captureProjects,
  captureRequestBody,
  captureStartDraft,
  captureSurface,
  captureTextRows,
  checkCapture,
  clearCaptureDraft,
  emptyCaptureDraft,
  loadCaptureDraft,
  loadLastProject,
  normalizeCaptureDraft,
  saveCaptureDraft,
  saveLastProject,
} from "./capture-model.ts";
import type { CaptureBody, CaptureDraft, CaptureKind, CaptureProject, CaptureSaved } from "./capture-model.ts";
import { ADDABLE_KINDS } from "./kinds.ts";
import { recordChanged } from "./record-changed.ts";

function firstDraft(seed?: CaptureDraft, project: CaptureProject | null = null): CaptureDraft {
  if (seed !== undefined) return normalizeCaptureDraft(seed);
  return captureStartDraft(loadCaptureDraft(), project, loadLastProject());
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() !== "" ? error.message : fallback;
}

async function responseReason(res: Response): Promise<string> {
  let data: unknown = null;
  try { data = await res.json(); } catch { data = null; }
  if (typeof data === "object" && data !== null && !Array.isArray(data)) {
    const reason = (data as { error?: unknown }).error;
    if (typeof reason === "string" && reason.trim() !== "") return reason;
  }
  return CAPTURE_ERROR_REASON;
}

async function saveWithProject(body: CaptureBody): Promise<{ item: { id: number }; undoUntil: string }> {
  let res: Response;
  try {
    res = await fetch("/api/records", {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-AGNTI": "1", "Content-Type": "application/json" },
      body: JSON.stringify(captureRequestBody(body)),
    });
  } catch {
    throw new Error(CAPTURE_ERROR_REASON);
  }
  if (res.status === 401) signedOut();
  if (!res.ok) throw new Error(await responseReason(res));
  recordChanged();
  let data: unknown;
  try { data = await res.json(); } catch { throw new Error(CAPTURE_ERROR_REASON); }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error(CAPTURE_ERROR_REASON);
  }
  const record = data as { item?: unknown; undoUntil?: unknown };
  if (typeof record.item !== "object" || record.item === null || Array.isArray(record.item)
    || typeof (record.item as { id?: unknown }).id !== "number"
    || typeof record.undoUntil !== "string") {
    throw new Error(CAPTURE_ERROR_REASON);
  }
  return { item: { id: (record.item as { id: number }).id }, undoUntil: record.undoUntil };
}

export async function saveCaptureBody(current: { body: CaptureBody }): Promise<{ item: { id: number }; undoUntil: string }> {
  if (current.body.projectId === null) {
    const reply = await api.save(current.body.text, current.body.kind, current.body.confidential === true);
    return reply;
  }
  return saveWithProject(current.body);
}

/** One quiet confidential choice with its plain explanation, under the project choice on Add a note and Share to AGNTI. */
export function ConfidentialSwitch({ checked, onChange, disabled = false }: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  const hintId = useId();
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium text-text">{CAPTURE_CONFIDENTIAL_LABEL}</span>
      <fieldset
        disabled={disabled}
        aria-disabled={disabled || undefined}
        aria-describedby={hintId}
        className={cx(
          "m-0 min-w-0 border-0 p-0",
          disabled && "[&_button]:cursor-not-allowed [&_button]:text-text-disabled",
        )}>
        <Segmented
          label={CAPTURE_CONFIDENTIAL_LABEL}
          value={checked ? "on" : "off"}
          onChange={(value: "off" | "on") => { if (!disabled) onChange(value === "on"); }}
          options={[
            { value: "off", label: "Off" },
            { value: "on", label: "On" },
          ]} />
      </fieldset>
      <p id={hintId} className="break-words text-sm text-text-secondary">{CAPTURE_CONFIDENTIAL_LINE}</p>
    </div>
  );
}

export function CaptureSheet({ open, onClose, initialDraft, project = null, onSaved, onUndone }: {
  open: boolean;
  onClose: () => void;
  /** Gallery-only starting draft; when set, the device draft is neither read nor written. */
  initialDraft?: CaptureDraft;
  /** The project chosen when the sheet opens, such as from that project's own page. */
  project?: CaptureProject | null;
  onSaved?: (saved: CaptureSaved) => void;
  onUndone?: () => void;
}) {
  const keepOnDevice = initialDraft === undefined;
  const [draft, setDraft] = useState<CaptureDraft>(() => firstDraft(initialDraft, project));
  const [projects, setProjects] = useState<CaptureProject[] | null>(null);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [saved, setSaved] = useState<CaptureSaved | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  const [confidential, setConfidential] = useState(false);
  const textId = useId();
  const textBelow = `${textId}-below`;
  const projectId = useId();
  const online = useOnline();
  // Side by side at a desk panel's foot, two full-width buttons pushed Save out of the panel.
  const desk = useDesk();
  const checked = checkCapture(draft);
  const state = captureSurface({ online, draft, saving: waiting, failure, saved });
  const dueLine = draft.kind === "promise" ? captureDueLine(captureDueDay(draft)) : null;
  const textError = draft.text.trim() !== "" && !checked.ok && checked.errors.text
    ? checked.errors.text
    : undefined;
  const dueError = draft.kind === "promise" && draft.due.trim() !== "" && !checked.ok ? checked.errors.due : undefined;
  const why = !online
    ? state.kind === "offline" ? state.why : CAPTURE_OFFLINE_WHY
    : waiting
      ? CAPTURE_SAVING_WHY
      : !checked.ok
        ? checked.errors.text ?? checked.errors.due
        : undefined;
  const canSave = online && !waiting && checked.ok;
  const options = captureProjects(projects, draft);

  useEffect(() => {
    if (initialDraft !== undefined) return;
    saveCaptureDraft(draft);
  }, [draft, initialDraft]);

  // Off each time the sheet opens, and only then: a new project given to an open sheet never turns it off.
  useEffect(() => {
    if (!open) return;
    setConfidential(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (initialDraft === undefined) {
      setDraft(firstDraft(undefined, project));
      setFailure(null);
      setWaiting(false);
      setSaved(null);
      setUndoError(null);
    }
    let live = true;
    setProjectsLoading(true);
    setProjectsError(null);
    void api.projects()
      .then((reply) => {
        if (!live) return;
        setProjects(reply.projects.map((project) => ({ id: project.id, name: project.name })));
      })
      .catch((error: unknown) => {
        if (!live) return;
        setProjectsError(errorText(error, CAPTURE_PROJECTS_ERROR_BODY));
      })
      .finally(() => {
        if (live) setProjectsLoading(false);
      });
    return () => { live = false; };
  }, [open, initialDraft, project]);

  useEffect(() => {
    if (saved === null) return;
    const timer = window.setTimeout(() => setSaved(null), CAPTURE_UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [saved]);

  const edit = (patch: Partial<CaptureDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setFailure(null);
    setUndoError(null);
  };

  const close = () => {
    if (keepOnDevice) saveCaptureDraft(draft);
    onClose();
  };

  const save = async () => {
    if (waiting || !online) return;
    const current = checkCapture(draft, undefined, confidential);
    if (!current.ok) return;
    setWaiting(true);
    setFailure(null);
    setUndoError(null);
    try {
      const reply = await saveCaptureBody(current);
      const savedProject = draft.projectId !== null && draft.projectName.trim() !== ""
        ? { id: draft.projectId, name: draft.projectName.trim() }
        : null;
      if (keepOnDevice) {
        saveLastProject(savedProject);
        clearCaptureDraft();
      }
      setDraft(emptyCaptureDraft(savedProject));
      const result: CaptureSaved = {
        id: reply.item.id,
        projectName: savedProject?.name ?? "",
        undo: true,
        confidential: confidential === true,
      };
      setConfidential(false);
      setSaved(result);
      onSaved?.(result);
    } catch (error) {
      setFailure(errorText(error, CAPTURE_ERROR_REASON));
    } finally {
      setWaiting(false);
    }
  };

  const undo = async () => {
    if (!saved || undoing) return;
    setUndoing(true);
    setUndoError(null);
    try {
      await api.undo(saved.id);
      setSaved(null);
      onUndone?.();
    } catch (error) {
      setUndoError(errorText(error, "The note could not be taken back."));
    } finally {
      setUndoing(false);
    }
  };

  // The shortcut runs the very save the button runs. `save` is new on every render and is named below, so the
  // listener is replaced with it, before the screen is painted, and never holds an older copy of any choice.
  useLayoutEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      if (!online || waiting) return;
      if (checkCapture(draft).ok) void save();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, online, waiting, draft, confidential, save]);

  const key = (event: ReactKeyboardEvent<HTMLFormElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (canSave) void save();
    }
  };

  return (
    <Sheet
      open={open}
      title={CAPTURE_TITLE}
      onClose={close}
      footer={(
        <>
          <Button
            look="primary"
            wide={!desk}
            waiting={waiting}
            disabled={!canSave}
            why={why}
            onClick={() => { void save(); }}>
            {CAPTURE_SAVE_LABEL}
            {why && <span className="sr-only">{". "}{why}</span>}
          </Button>
          <Button
            look="secondary"
            wide={!desk}
            onClick={close}
            disabled={waiting}
            why={waiting ? CAPTURE_SAVING_WHY : undefined}>
            {CAPTURE_CANCEL_LABEL}
            {waiting && <span className="sr-only">{". "}{CAPTURE_SAVING_WHY}</span>}
          </Button>
        </>
      )}>
      <p role="status" className="sr-only">{captureAnnouncement(state)}</p>
      <div className="flex flex-col gap-4">
        {state.kind === "offline" && (
          <ListGroup label="Offline">
            <ListRow
              leading={<CloudOff aria-hidden className="size-4" strokeWidth={1.75} />}
              title={<span className="line-clamp-2 whitespace-normal break-words">{state.title}</span>}
              line={state.body} />
          </ListGroup>
        )}
        {state.kind === "saved" && (
          <div className="flex min-h-tap flex-wrap items-center justify-between gap-2 rounded-card border border-border bg-surface px-4 py-2">
            <span role="status" className="min-w-0 break-words text-md text-text-secondary">{state.line}</span>
            <div className="flex shrink-0 items-center gap-1">
              {saved?.confidential === true && (
                <Button
                  look="quiet"
                  onClick={() => {
                    if (!saved) return;
                    const id = saved.id;
                    close();
                    openItem(id);
                  }}>
                  {CAPTURE_CONFIDENTIAL_OPEN_LABEL}
                </Button>
              )}
              {state.undo && (
                <Button
                  look="quiet"
                  waiting={undoing}
                  disabled={undoing}
                  onClick={() => { void undo(); }}>
                  Undo
                </Button>
              )}
            </div>
          </div>
        )}
        {undoError !== null && (
          <p role="alert" className="break-words text-md text-danger lg:text-sm">Not taken back: {undoError}</p>
        )}
        {state.kind === "error" && <ErrorState title={state.title} reason={state.reason} />}
        <form onSubmit={(event) => { event.preventDefault(); void save(); }} onKeyDown={key}
          className="flex flex-col gap-4">
          <div className="flex flex-col">
            <label htmlFor={textId} className="mb-2 block text-sm font-medium text-text">{CAPTURE_TEXT_LABEL}</label>
            <textarea
              id={textId}
              value={draft.text}
              rows={captureTextRows(draft.text)}
              disabled={waiting}
              autoComplete="off"
              aria-invalid={textError ? true : undefined}
              aria-describedby={textBelow}
              onChange={(event) => edit({ text: event.target.value })}
              className={cx(
                fieldBase,
                "resize-none py-2",
                textError ? "border-danger hover:border-danger" : "border-border-control",
              )} />
            <p id={textBelow} className={cx("mt-1 break-words text-sm", textError ? "text-danger" : "text-text-secondary")}>
              {textError ?? CAPTURE_DRAFT_HINT}
            </p>
          </div>
          <div className="flex flex-col">
            <span aria-hidden className="mb-2 text-sm font-medium text-text">{CAPTURE_KIND_LABEL}</span>
            <div className="[&_button]:px-1">
              <Segmented
                label={CAPTURE_KIND_LABEL}
                value={draft.kind}
                onChange={(kind: CaptureKind) => edit({ kind, due: kind === "promise" ? draft.due : "" })}
                options={[...ADDABLE_KINDS]} />
            </div>
          </div>
          {draft.kind === "promise" && (
            <Field
              label={CAPTURE_DUE_LABEL}
              type="date"
              value={captureDueDay(draft)}
              disabled={waiting}
              error={dueError}
              hint={dueLine ?? CAPTURE_DUE_HINT}
              onChange={(event) => edit({ due: event.target.value })} />
          )}
          <div className="flex flex-col">
            <label htmlFor={projectId} className="mb-2 block text-sm font-medium text-text">{CAPTURE_PROJECT_LABEL}</label>
            <select
              id={projectId}
              value={draft.projectId === null ? "" : String(draft.projectId)}
              disabled={waiting}
              onChange={(event) => {
                const found = options.find((item) => String(item.id) === event.target.value) ?? null;
                if (keepOnDevice) saveLastProject(found);
                edit({
                  projectId: found?.id ?? null,
                  projectName: found?.name ?? "",
                });
              }}
              className={cx(fieldBase, "h-tap border-border-control active:bg-surface-selected")}>
              <option value="">{CAPTURE_NO_PROJECT_LABEL}</option>
              {options.map((project) => (
                <option key={project.id} value={String(project.id)}>{project.name}</option>
              ))}
            </select>
            {(projectsLoading || projectsError !== null) && (
              <p role="status" className="mt-1 break-words text-sm text-text-secondary">
                {projectsError ?? CAPTURE_LOADING_PROJECTS_LABEL}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <ConfidentialSwitch
              checked={confidential}
              onChange={setConfidential}
              disabled={waiting} />
            {keepOnDevice && confidential && (
              <p className="break-words text-sm text-text-secondary">{CAPTURE_CONFIDENTIAL_DRAFT_LINE}</p>
            )}
          </div>
        </form>
      </div>
    </Sheet>
  );
}
