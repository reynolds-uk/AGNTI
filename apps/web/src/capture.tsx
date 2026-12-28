// The Add a note sheet: one growing text box, a kind, a project and Save as the one primary button.
// Design: the text box is the one clear thing first, growing with what is typed up to twelve rows.
// Design: kind is Note, Decision, Fact or Promise; Promise adds its due day, shown as words through dates.ts.
// Design: the project is the last one used on this device and can be changed; the last saved project is kept.
// Design: offline says plainly that a note cannot be saved now and keeps the text and draft.
// Design: after saving, one quiet line says Saved to <project> with Undo for ten seconds.
// Design: a draft stays on the device and comes back after closing the sheet by mistake.
// Design: a project's page opens the sheet with its project chosen; a draft being written keeps its own project.
import { useEffect, useId, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { CloudOff } from "lucide-react";
import { api } from "./api.ts";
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
  useOnline,
} from "./ui.tsx";
import {
  CAPTURE_CANCEL_LABEL,
  CAPTURE_DRAFT_HINT,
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
    const reply = await api.save(current.body.text, current.body.kind);
    return reply;
  }
  return saveWithProject(current.body);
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
  const textId = useId();
  const textBelow = `${textId}-below`;
  const projectId = useId();
  const online = useOnline();
  const checked = checkCapture(draft);
  const state = captureSurface({ online, draft, saving: waiting, failure, saved });
  const dueLine = draft.kind === "promise" ? captureDueLine(draft.due) : null;
  const textError = draft.text.trim() !== "" && !checked.ok && checked.errors.text
    ? checked.errors.text
    : undefined;
  const dueError = draft.kind === "promise" && !checked.ok ? checked.errors.due : undefined;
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
    const current = checkCapture(draft);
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
      };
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

  useEffect(() => {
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
  }, [open, online, waiting, draft]);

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
            wide
            waiting={waiting}
            disabled={!canSave}
            why={why}
            onClick={() => { void save(); }}>
            {CAPTURE_SAVE_LABEL}
            {why && <span className="sr-only">{". "}{why}</span>}
          </Button>
          <Button
            look="secondary"
            wide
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
          <div className="flex min-h-tap items-center justify-between gap-3 rounded-card border border-border bg-surface px-4 py-2">
            <span role="status" className="min-w-0 break-words text-md text-text-secondary">{state.line}</span>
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
              value={draft.due}
              disabled={waiting}
              error={dueError}
              hint={dueLine ?? CAPTURE_DRAFT_HINT}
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
        </form>
      </div>
    </Sheet>
  );
}
