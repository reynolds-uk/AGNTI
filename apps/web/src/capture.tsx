// The Add a note sheet: one growing text box, a kind, a project and Save as the one primary button.
// Design: the text box is the one clear thing first, growing with what is typed up to twelve rows.
// Design: kind is Note, Decision, Fact or Promise; Promise adds its due day, shown as words through dates.ts.
// Design: the project is the last one used on this device and can be changed; the last saved project is kept.
// Design: offline says plainly that a note cannot be saved now and keeps the text and draft.
// Design: after saving, the sheet closes and the frame says Saved to <project>, with Undo.
// Design: a draft stays on the device and comes back after closing the sheet by mistake.
// Design: an answer from Chat opens it with the answer's words. They are not written to the device: they are still in Chat.
// Design: a project's page opens the sheet with its project chosen; a draft being written keeps its own project.
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { CloudOff, Mic } from "lucide-react";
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
  Switch,
  cx,
  fieldBase,
  useDesk,
  useOnline,
} from "./ui.tsx";
import {
  CAPTURE_ANSWER_TITLE,
  CAPTURE_CANCEL_LABEL,
  CAPTURE_CHANGE_LABEL,
  CAPTURE_CLOSED_LINE,
  CAPTURE_CONFIDENTIAL_DRAFT_LINE,
  CAPTURE_CONFIDENTIAL_LABEL,
  CAPTURE_CONFIDENTIAL_LINE,
  CAPTURE_DRAFT_HINT,
  CAPTURE_DAY_HINT,
  CAPTURE_DUE_HINT,
  CAPTURE_DUE_LABEL,
  CAPTURE_ERROR_REASON,
  CAPTURE_NO_ANSWER,
  CAPTURE_KIND_LABEL,
  CAPTURE_LOADING_PROJECTS_LABEL,
  CAPTURE_OFFLINE_WHY,
  CAPTURE_NO_PROJECT_LABEL,
  CAPTURE_PROJECTS_ERROR_BODY,
  CAPTURE_PROJECT_LABEL,
  CAPTURE_READ_LINE,
  CAPTURE_REMIND_HINT,
  CAPTURE_SAVE_LABEL,
  CAPTURE_SAVING_WHY,
  CAPTURE_TEXT_LABEL,
  CAPTURE_TITLE,
  captureAnnouncement,
  captureAnswerLines,
  captureDueDay,
  captureDueLine,
  captureProjects,
  captureRequestBody,
  captureStartDraft,
  captureSummary,
  captureSurface,
  captureTextRows,
  checkCapture,
  clearCaptureDraft,
  emptyCaptureDraft,
  loadCaptureDraft,
  loadLastProject,
  normalizeCaptureDraft,
  readDraft,
  saveCaptureDraft,
  saveLastProject,
  withStart,
} from "./capture-model.ts";
import type { CaptureAnswer, CaptureBody, CaptureDraft, CaptureChosen, CaptureKind, CaptureProject, CaptureSaved, CaptureStart } from "./capture-model.ts";
import { ADDABLE_KINDS } from "./kinds.ts";
import { askToRecord } from "./record-start.ts";
import { RECORD_LINE, RECORD_MEETING } from "./recordings-model.ts";
import { recordChanged } from "./record-changed.ts";
import { SAVE_ID_HEADER, saveIds } from "./save-id.ts";
import { heldWords, holdWords } from "./typed-words.ts";
import { plainReason } from "./went-wrong.ts";

const HELD_CLOSED = "note-confidential";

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
    if (typeof reason === "string" && reason.trim() !== "") return plainReason(reason);
  }
  return CAPTURE_ERROR_REASON;
}

async function saveWithProject(body: CaptureBody): Promise<{ item: { id: number; confidential: boolean }; undoUntil: string }> {
  const sent = captureRequestBody(body);
  let res: Response;
  try {
    res = await fetch("/api/records", {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-AGNTI": "1", "Content-Type": "application/json", [SAVE_ID_HEADER]: saveIds.of(sent) },
      body: JSON.stringify(sent),
    });
  } catch {
    throw new Error(CAPTURE_NO_ANSWER);
  }
  if (res.status === 401) signedOut();
  if (!res.ok) throw new Error(await responseReason(res));
  recordChanged();
  let data: unknown;
  try { data = await res.json(); } catch { throw new Error(CAPTURE_NO_ANSWER); }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new Error(CAPTURE_NO_ANSWER);
  }
  const record = data as { item?: unknown; undoUntil?: unknown };
  if (typeof record.item !== "object" || record.item === null || Array.isArray(record.item)
    || typeof (record.item as { id?: unknown }).id !== "number"
    || typeof record.undoUntil !== "string") {
    throw new Error(CAPTURE_NO_ANSWER);
  }
  saveIds.done(sent);
  return { item: { id: (record.item as { id: number }).id, confidential: (record.item as { confidential?: unknown }).confidential === true }, undoUntil: record.undoUntil };
}

export async function saveCaptureBody(current: { body: CaptureBody }): Promise<{ item: { id: number; confidential?: boolean }; undoUntil: string }> {
  if (current.body.from !== undefined) return saveWithProject(current.body);
  if (current.body.projectId === null) {
    const reply = await api.save(current.body.text, current.body.kind, current.body.confidential === true);
    return reply;
  }
  return saveWithProject(current.body);
}

/** One quiet confidential choice with its plain explanation, under the project choice on Add a note and Share to AGNTI. */
export function ConfidentialSwitch({ checked, onChange, disabled = false, line = CAPTURE_CONFIDENTIAL_LINE }: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  line?: string;
}) {
  return <div className="overflow-hidden rounded-card border border-border"><Switch title={CAPTURE_CONFIDENTIAL_LABEL} line={line} on={checked} disabled={disabled} onChange={onChange} /></div>;
}

export function CaptureSheet({ open, onClose, initialDraft, project = null, start = null, answer, onSaved }: {
  open: boolean;
  onClose: () => void;
  /** What the sheet starts with, as for a reminder made from a mail. The device's draft is then neither read nor written. */
  initialDraft?: CaptureDraft;
  /** The project chosen when the sheet opens, such as from that project's own page. */
  project?: CaptureProject | null;
  /** Words typed somewhere else that are to be kept. */
  start?: CaptureStart | null;
  /** An answer to keep. A sheet that takes answers is given null between two of them, and never reads or writes the device's draft. */
  answer?: CaptureAnswer | null;
  /** Called as the sheet closes. Whoever opened it says that the note was kept, and offers Undo. */
  onSaved?: (saved: CaptureSaved) => void;
}) {
  const keepOnDevice = initialDraft === undefined && answer === undefined;
  const [draft, setDraft] = useState<CaptureDraft>(() => (answer === undefined ? firstDraft(initialDraft, project) : emptyCaptureDraft()));
  const [projects, setProjects] = useState<CaptureProject[] | null>(null);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [confidential, setConfidential] = useState(() => keepOnDevice && heldWords(HELD_CLOSED) !== "");
  // What the owner chose himself, and where a note goes when its words name no project.
  const chosen = useRef<CaptureChosen>({ kind: true, project: true });
  const rest = useRef<CaptureProject | null>(null);
  const [read, setRead] = useState({ kind: false, project: false });
  /** The kind and the project are read from the words, and stand in one line until somebody wants another. */
  const [choosing, setChoosing] = useState(false);
  const textId = useId();
  const textBelow = `${textId}-below`;
  const projectId = useId();
  const online = useOnline();
  // Side by side at a desk panel's foot, two full-width buttons pushed Save out of the panel.
  const desk = useDesk();
  const checked = checkCapture(draft);
  const state = captureSurface({ online, draft, saving: waiting, failure });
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
    if (!keepOnDevice) return;
    saveCaptureDraft(draft);
  }, [draft, keepOnDevice]);

  // Off each time the sheet opens, and only then: a new project given to an open sheet never turns it off.
  // A sheet that a sign-out took away is the same sheet when it comes back: a note that was to be confidential still is.
  useEffect(() => {
    if (!open) return;
    setConfidential(keepOnDevice && heldWords(HELD_CLOSED) !== "");
  }, [open]);
  useEffect(() => {
    if (open && keepOnDevice) holdWords(HELD_CLOSED, confidential && draft.text.trim() !== "" ? "yes" : "");
  }, [open, keepOnDevice, confidential, draft.text]);

  useEffect(() => {
    if (!open) return;
    if (initialDraft === undefined) {
      if (answer) setDraft({ ...emptyCaptureDraft(answer.project), text: answer.words });
      else {
        const first = firstDraft(undefined, project), written = first.text.trim() !== "";
        // A draft that comes back is as it was left, and a project's own page has chosen the project.
        chosen.current = { kind: written, project: written || project !== null };
        rest.current = first.projectId === null ? null : { id: first.projectId, name: first.projectName };
        setDraft(withStart(first, start));
      }
      setRead({ kind: false, project: false });
      setChoosing(false);
      setFailure(null);
      setWaiting(false);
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
  }, [open, initialDraft, project, answer, start]);

  // The words say what kind of note it is and which project it is for, as they are typed.
  useEffect(() => {
    if (!open || !keepOnDevice) return;
    const now = readDraft(draft, chosen.current, projects ?? [], rest.current);
    setRead({ kind: now.kind, project: now.project });
    if (now.draft.kind !== draft.kind || now.draft.projectId !== draft.projectId) setDraft((was) => (was.text === draft.text ? { ...was, kind: now.draft.kind, projectId: now.draft.projectId, projectName: now.draft.projectName } : was));
  }, [open, keepOnDevice, draft.text, projects]);

  const edit = (patch: Partial<CaptureDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setFailure(null);
  };

  const close = () => {
    if (keepOnDevice) { saveCaptureDraft(draft); holdWords(HELD_CLOSED, ""); }
    onClose();
  };

  const save = async () => {
    if (waiting || !online) return;
    const current = checkCapture(draft, undefined, confidential);
    if (!current.ok) return;
    setWaiting(true);
    setFailure(null);
    if (answer) current.body.from = { conversationId: answer.conversationId, turnId: answer.turnId };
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
        confidential: confidential === true || reply.item.confidential === true,
      };
      setConfidential(false);
      onSaved?.(result);
      onClose();
    } catch (error) {
      setFailure(errorText(error, CAPTURE_ERROR_REASON));
    } finally {
      setWaiting(false);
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
      title={answer ? CAPTURE_ANSWER_TITLE : CAPTURE_TITLE}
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
              {textError ?? (answer ? captureAnswerLines(answer)[0] : initialDraft?.asksDay ? CAPTURE_REMIND_HINT : CAPTURE_DRAFT_HINT)}
            </p>
            {answer && captureAnswerLines(answer).slice(1).map((line) => <p key={line} className="mt-2 break-words text-sm text-text-secondary">{line}</p>)}
          </div>
          {!choosing && (
            <div className="flex items-center justify-between gap-3 rounded-card border border-border py-1 pl-4 pr-1">
              <p role="status" className="min-w-0 break-words text-md text-text">{captureSummary(draft)}</p>
              <Button look="quiet" disabled={waiting} onClick={() => setChoosing(true)}>{CAPTURE_CHANGE_LABEL}</Button>
            </div>
          )}
          {choosing && (
              <div className="flex flex-col">
                <span aria-hidden className="mb-2 text-sm font-medium text-text">{CAPTURE_KIND_LABEL}</span>
                <div className="[&_button]:px-1">
                  <Segmented
                    label={CAPTURE_KIND_LABEL}
                    value={draft.kind}
                    onChange={(kind: CaptureKind) => { chosen.current.kind = true; setRead((r) => ({ ...r, kind: false })); edit({ kind, due: kind === "promise" ? draft.due : "" }); }}
                    options={[...ADDABLE_KINDS]} />
                </div>
                {read.kind && <p className="mt-1 break-words text-sm text-text-secondary">{CAPTURE_READ_LINE}</p>}
              </div>
          )}
          {draft.kind === "promise" && (
            <Field
              label={CAPTURE_DUE_LABEL}
              type="date"
              value={captureDueDay(draft)}
              disabled={waiting}
              error={dueError}
              hint={dueLine ?? (draft.asksDay ? CAPTURE_DAY_HINT : CAPTURE_DUE_HINT)}
              onChange={(event) => edit({ due: event.target.value })} />
          )}
          {choosing && (
              <div className="flex flex-col">
                <label htmlFor={projectId} className="mb-2 block text-sm font-medium text-text">{CAPTURE_PROJECT_LABEL}</label>
                <select
                  id={projectId}
                  value={draft.projectId === null ? "" : String(draft.projectId)}
                  disabled={waiting}
                  onChange={(event) => {
                    const found = options.find((item) => String(item.id) === event.target.value) ?? null;
                    if (keepOnDevice) saveLastProject(found);
                    chosen.current.project = true;
                    setRead((r) => ({ ...r, project: false }));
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
                {read.project && <p className="mt-1 break-words text-sm text-text-secondary">{CAPTURE_READ_LINE}</p>}
                {(projectsLoading || projectsError !== null) && (
                  <p role="status" className="mt-1 break-words text-sm text-text-secondary">
                    {projectsError ?? CAPTURE_LOADING_PROJECTS_LABEL}
                  </p>
                )}
              </div>
          )}
          <div className="flex flex-col gap-2">
            <ConfidentialSwitch
              checked={confidential || answer?.closed === true}
              onChange={setConfidential}
              disabled={waiting || answer?.closed === true}
              line={answer?.closed ? CAPTURE_CLOSED_LINE : undefined} />
            {keepOnDevice && confidential && (
              <p className="break-words text-sm text-text-secondary">{CAPTURE_CONFIDENTIAL_DRAFT_LINE}</p>
            )}
          </div>
        </form>
        {keepOnDevice && online && (
          <div className="border-t border-border pt-2 lg:hidden">
            <ListGroup label="Another way">
              <ListRow title={RECORD_MEETING} line={RECORD_LINE} leading={<Mic aria-hidden className="size-5" strokeWidth={1.75} />} onClick={() => askToRecord({ project: draft.projectId === null ? undefined : { id: draft.projectId, name: draft.projectName } })} />
            </ListGroup>
          </div>
        )}
      </div>
    </Sheet>
  );
}
