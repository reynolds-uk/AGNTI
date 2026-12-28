// Keeping what another app shared: the same kind and project as Add a note, Keep as the main button
// and a quiet Don't keep. After Keep the screen says it was kept, with Undo and Open item.
import { useEffect, useId, useState } from "react";
import type { FormEvent } from "react";
import { MessageSquare } from "lucide-react";
import { api } from "./api.ts";
import { Button, Empty, ErrorState, Field, Page, Segmented, cx, fieldBase } from "./ui.tsx";
import {
  CAPTURE_DUE_LABEL,
  CAPTURE_ERROR_REASON,
  CAPTURE_KIND_LABEL,
  CAPTURE_LOADING_PROJECTS_LABEL,
  CAPTURE_NO_PROJECT_LABEL,
  CAPTURE_PROJECTS_ERROR_BODY,
  CAPTURE_PROJECT_LABEL,
  CAPTURE_SAVING_WHY,
  CAPTURE_UNDO_MS,
  captureDueLine,
  captureProjects,
  loadLastProject,
  saveLastProject,
} from "./capture-model.ts";
import type { CaptureKind, CaptureProject } from "./capture-model.ts";
import { ConfidentialSwitch, saveCaptureBody } from "./capture.tsx";
import { ADDABLE_KINDS } from "./kinds.ts";
import {
  SHARE_DONT_KEEP_LABEL,
  SHARE_KEEP_LABEL,
  SHARE_KEPT_ERROR_FALLBACK,
  SHARE_OPEN_ITEM_LABEL,
  SHARE_TEXT_LABEL,
  SHARE_TITLE,
  SHARE_UNDO_LABEL,
  shareCheck,
  shareKeptLine,
  shareRequestBody,
  shareStartDraft,
} from "./share-model.ts";
import type { ShareState } from "./share-model.ts";

export type SavedNote = { item: { id: number }; undoUntil: string };

interface Kept {
  saved: SavedNote;
  line: string;
  undoOpen: boolean;
  undone: boolean;
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() !== "" ? error.message : fallback;
}

export function ShareNote({ state, online, offlineWhy, onDontKeep, onOpenItem }: {
  state: ShareState;
  online: boolean;
  offlineWhy: string | null;
  onDontKeep?: () => void;
  onOpenItem?: (saved: SavedNote) => void;
}) {
  const [draft, setDraft] = useState(() => shareStartDraft(state, loadLastProject()));
  const [projects, setProjects] = useState<CaptureProject[] | null>(null);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kept, setKept] = useState<Kept | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  const [confidential, setConfidential] = useState(false);
  const textId = useId();
  const projectId = useId();
  const requestFor = (on: boolean) => (on ? shareRequestBody(draft, undefined, true) : shareRequestBody(draft));

  useEffect(() => {
    if (state.kind !== "ready") return;
    let live = true;
    setProjectsLoading(true);
    setProjectsError(null);
    void api.projects()
      .then((reply) => {
        if (!live) return;
        setProjects(reply.projects.map((project) => ({ id: project.id, name: project.name })));
      })
      .catch((err: unknown) => {
        if (!live) return;
        setProjectsError(errorText(err, CAPTURE_PROJECTS_ERROR_BODY));
      })
      .finally(() => {
        if (live) setProjectsLoading(false);
      });
    return () => { live = false; };
  }, [state.kind]);

  useEffect(() => {
    if (!kept || !kept.undoOpen || kept.undone) return;
    const timer = window.setTimeout(() => {
      setKept((current) => (current ? { ...current, undoOpen: false } : current));
    }, CAPTURE_UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [kept]);

  if (state.kind === "empty") {
    return (
      <Page title={SHARE_TITLE}>
        <Empty icon={MessageSquare} title={state.title}>{state.body}</Empty>
      </Page>
    );
  }
  if (state.kind === "too-long") {
    return (
      <Page title={SHARE_TITLE}>
        <ErrorState title={state.title} reason={state.reason} />
      </Page>
    );
  }

  const undo = async () => {
    if (!kept || undoing) return;
    setUndoing(true);
    setUndoError(null);
    try {
      await api.undo(kept.saved.item.id);
      setKept((current) => (current ? { ...current, undoOpen: false, undone: true } : current));
    } catch (err) {
      setUndoError(errorText(err, SHARE_KEPT_ERROR_FALLBACK));
    } finally {
      setUndoing(false);
    }
  };

  if (kept !== null) {
    return (
      <Page title={SHARE_TITLE}>
        <div className="flex flex-col gap-4">
          <div className="flex min-h-tap items-center justify-between gap-3 rounded-card border border-border bg-surface px-4 py-2">
            <span role="status" className="min-w-0 break-words text-md text-text-secondary">
              {kept.undone ? "Taken back" : kept.line}
            </span>
            {kept.undoOpen && !kept.undone && (
              <Button
                look="quiet"
                waiting={undoing}
                disabled={undoing}
                onClick={() => { void undo(); }}>
                {SHARE_UNDO_LABEL}
              </Button>
            )}
          </div>
          {undoError !== null && (
            <p role="alert" className="break-words text-md text-danger lg:text-sm">Not taken back: {undoError}</p>
          )}
          <Button look="primary" wide onClick={() => onOpenItem?.(kept.saved)}>
            {SHARE_OPEN_ITEM_LABEL}
          </Button>
        </div>
      </Page>
    );
  }

  const check = shareCheck(draft.text);
  const checked = requestFor(confidential);
  const dueLine = draft.kind === "promise" ? captureDueLine(draft.due) : null;
  const textError = draft.text.trim() !== "" && !checked.ok && checked.errors.text
    ? checked.errors.text
    : undefined;
  const dueError = draft.kind === "promise" && !checked.ok ? checked.errors.due : undefined;
  const reason = !online
    ? (offlineWhy ?? "You're offline")
    : check.kind === "empty"
      ? "Type what to keep"
      : check.kind === "too-long"
        ? check.reason
        : !checked.ok
          ? checked.errors.text ?? checked.errors.due ?? CAPTURE_ERROR_REASON
          : null;
  const off = reason !== null;
  const options = captureProjects(projects, draft);

  const edit = (patch: Partial<typeof draft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
    setUndoError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !online) return;
    const keep = requestFor(confidential);
    if (!keep.ok) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await saveCaptureBody(keep);
      const savedProject = draft.projectId !== null && draft.projectName.trim() !== ""
        ? { id: draft.projectId, name: draft.projectName.trim() }
        : null;
      saveLastProject(savedProject);
      setKept({
        saved,
        line: shareKeptLine(keep.body.kind, savedProject?.name ?? ""),
        undoOpen: true,
        undone: false,
      });
    } catch (err) {
      setError(errorText(err, CAPTURE_ERROR_REASON));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page title={SHARE_TITLE}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col">
          <label htmlFor={textId} className="mb-2 block text-sm font-medium text-text">{SHARE_TEXT_LABEL}</label>
          <textarea id={textId} rows={5} value={draft.text}
            disabled={busy}
            aria-invalid={textError ? true : undefined}
            aria-describedby={state.source ? "share-note-source" : undefined}
            onChange={(e) => edit({ text: e.target.value })}
            className={cx(
              fieldBase,
              "min-h-tap resize-y py-2",
              textError ? "border-danger hover:border-danger" : "border-border-control",
            )} />
          {state.source && (
            <p id="share-note-source" className="mt-3 break-words text-md text-text-secondary lg:text-sm">
              From <span className="break-all">{state.source}</span>
            </p>
          )}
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
            disabled={busy}
            error={dueError}
            hint={dueLine ?? undefined}
            onChange={(event) => edit({ due: event.target.value })} />
        )}
        <div className="flex flex-col">
          <label htmlFor={projectId} className="mb-2 block text-sm font-medium text-text">{CAPTURE_PROJECT_LABEL}</label>
          <select
            id={projectId}
            value={draft.projectId === null ? "" : String(draft.projectId)}
            disabled={busy}
            onChange={(event) => {
              const found = options.find((item) => String(item.id) === event.target.value) ?? null;
              saveLastProject(found);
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
        <ConfidentialSwitch checked={confidential} onChange={setConfidential} disabled={busy} />
        {error !== null && <p role="alert" className="break-words text-md text-danger lg:text-sm">Couldn't keep the note: {error}</p>}
        <p role="status" className="sr-only">{busy ? "Keeping the note" : ""}</p>
        <div className="flex flex-col gap-2">
          <Button type="submit" look="primary" wide waiting={busy} disabled={off} why={reason ?? undefined}>
            {SHARE_KEEP_LABEL}
          </Button>
          <Button
            look="quiet"
            wide
            disabled={busy}
            why={busy ? CAPTURE_SAVING_WHY : undefined}
            onClick={onDontKeep}>
            {SHARE_DONT_KEEP_LABEL}
          </Button>
        </div>
      </form>
    </Page>
  );
}
