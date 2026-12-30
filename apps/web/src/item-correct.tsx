// The correction sheet: the item's words in a text box, its kind among fact, decision and note,
// and Save. Words of a sheet that was closed by mistake are there when it opens again; Cancel lets go of them.
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { CloudOff } from "lucide-react";
import { api } from "./api.ts";
import { replaceItem } from "./item-api.ts";
import { Sheet } from "./overlays.tsx";
import {
  Button,
  ErrorState,
  ListGroup,
  ListRow,
  Segmented,
  cx,
  fieldBase,
  useOnline,
} from "./ui.tsx";
import {
  CORRECT_KIND_OPTIONS,
  ITEM_CORRECT_CANCEL_LABEL,
  ITEM_CORRECT_CONFIDENTIAL_LINE,
  ITEM_CORRECT_ERROR_REASON,
  ITEM_CORRECT_HINT,
  ITEM_CORRECT_KIND_LABEL,
  ITEM_CORRECT_NO_PROJECT_LABEL,
  ITEM_CORRECT_OFFLINE_WHY,
  ITEM_CORRECT_PROJECTS_ERROR,
  ITEM_CORRECT_PROJECT_LABEL,
  ITEM_CORRECT_REPLACED,
  ITEM_CORRECT_SAVE_LABEL,
  ITEM_CORRECT_SAVING_WHY,
  ITEM_CORRECT_TEXT_LABEL,
  ITEM_CORRECT_TITLE,
  checkCorrection,
  correctProjectField,
  correctStartDraft,
  correctTextRows,
  correctionAnnouncement,
  correctionSurface,
} from "./item-correct-model.ts";
import type { CorrectDraft, CorrectKind, CorrectProjectOption } from "./item-correct-model.ts";
import type { ItemReaderView } from "./item-reader-model.ts";
import { heldWords, holdWords } from "./typed-words.ts";
import { REPLACED_ALREADY } from "./went-wrong.ts";

/** Once it is known that there is a newer note, the words wait for that one. */
const placeOf = (view: ItemReaderView): string => `correct:${view.supersededBy?.id ?? view.id}`;

function startDraft(view: ItemReaderView): CorrectDraft {
  const draft = correctStartDraft(view);
  const words = heldWords(placeOf(view));
  return words === "" ? draft : { ...draft, text: words };
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() !== "" ? error.message : fallback;
}

export function CorrectSheet({ open, view, onClose, onCorrected, onReplaced }: {
  open: boolean;
  view: ItemReaderView;
  onClose: () => void;
  onCorrected: (id: number) => void;
  /** It was corrected on another device meanwhile. */
  onReplaced?: () => void;
}) {
  const [draft, setDraft] = useState<CorrectDraft>(() => startDraft(view));
  const [failure, setFailure] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [projects, setProjects] = useState<CorrectProjectOption[] | null>(null);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const sending = useRef(false);
  const place = placeOf(view);
  const before = useRef(place);
  useEffect(() => {
    if (before.current === place) return;
    holdWords(place, heldWords(before.current));
    holdWords(before.current, "");
    before.current = place;
  }, [place]);
  const textId = useId();
  const textBelow = `${textId}-below`;
  const projectFieldId = useId();
  const online = useOnline();
  const checked = checkCorrection(draft);
  const state = correctionSurface({ online, draft, saving: waiting, failure });
  const projectField = correctProjectField({
    projects,
    loading: projectsLoading,
    error: projectsError,
    draft,
  });
  const textError = !checked.ok && checked.field === "text" ? checked.reason : undefined;
  const why = !online
    ? ITEM_CORRECT_OFFLINE_WHY
    : waiting
      ? ITEM_CORRECT_SAVING_WHY
      : !checked.ok
        ? checked.reason
        : undefined;
  const canSave = online && !waiting && checked.ok;

  useEffect(() => {
    if (!open) {
      sending.current = false;
      setDraft(correctStartDraft(view));
      setFailure(null);
      setWaiting(false);
      return;
    }
    sending.current = false;
    setDraft(startDraft(view));
    setFailure(null);
    setWaiting(false);
  }, [open, view.id, view.text, view.kind, view.project?.id, view.project?.name]);

  useEffect(() => {
    if (!open || !online) return;
    let live = true;
    setProjectsLoading(true);
    setProjectsError(null);
    void api.projects()
      .then((reply) => {
        if (!live) return;
        setProjects(reply.projects.map((project) => ({ id: project.id, name: project.name, life: project.life })));
      })
      .catch(() => {
        if (!live) return;
        setProjects(null);
        setProjectsError(ITEM_CORRECT_PROJECTS_ERROR);
      })
      .finally(() => {
        if (live) setProjectsLoading(false);
      });
    return () => { live = false; };
  }, [open, online]);

  const edit = (patch: Partial<Pick<CorrectDraft, "text" | "kind" | "projectId" | "projectName">>) => {
    if (sending.current) return;
    if (patch.text !== undefined) holdWords(place, patch.text === view.text ? "" : patch.text);
    setDraft((prev) => ({ ...prev, ...patch }));
    setFailure(null);
  };

  const close = () => {
    if (!sending.current) onClose();
  };

  const cancel = () => {
    if (sending.current) return;
    holdWords(place, "");
    onClose();
  };

  const save = async () => {
    if (sending.current || !online) return;
    const current = checkCorrection(draft);
    if (!current.ok) return;
    sending.current = true;
    setWaiting(true);
    setFailure(null);
    try {
      const reply = await replaceItem(view.id, current.body);
      holdWords(place, "");
      onCorrected(reply.item.id);
    } catch (error) {
      const reason = errorText(error, ITEM_CORRECT_ERROR_REASON);
      setFailure(reason === REPLACED_ALREADY ? ITEM_CORRECT_REPLACED : reason);
      if (reason === REPLACED_ALREADY) onReplaced?.();
    } finally {
      sending.current = false;
      setWaiting(false);
    }
  };

  const key = (event: ReactKeyboardEvent<HTMLFormElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (canSave) void save();
    }
  };

  return (
    <Sheet
      open={open}
      title={ITEM_CORRECT_TITLE}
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
            {ITEM_CORRECT_SAVE_LABEL}
            {why && <span className="sr-only">{". "}{why}</span>}
          </Button>
          <Button
            look="secondary"
            wide
            onClick={cancel}
            disabled={waiting}
            why={waiting ? ITEM_CORRECT_SAVING_WHY : undefined}>
            {ITEM_CORRECT_CANCEL_LABEL}
            {waiting && <span className="sr-only">{". "}{ITEM_CORRECT_SAVING_WHY}</span>}
          </Button>
        </>
      )}>
      <p role="status" className="sr-only">{correctionAnnouncement(state)}</p>
      <div className="flex flex-col gap-4">
        {state.kind === "offline" && (
          <ListGroup label="Offline">
            <ListRow
              leading={<CloudOff aria-hidden className="size-4" strokeWidth={1.75} />}
              title={<span className="line-clamp-2 whitespace-normal break-words">{state.title}</span>}
              line={state.body} />
          </ListGroup>
        )}
        {state.kind === "saving" && (
          <p className="text-md text-text-secondary lg:text-sm">{state.label}</p>
        )}
        {state.kind === "error" && <ErrorState title={state.title} reason={state.reason} />}
        {view.confidential && (
          <p className="text-sm text-text-secondary">{ITEM_CORRECT_CONFIDENTIAL_LINE}</p>
        )}
        <form
          onSubmit={(event) => { event.preventDefault(); void save(); }}
          onKeyDown={key}
          className="flex flex-col gap-4">
          <div className="flex flex-col">
            <label htmlFor={textId} className="mb-2 block text-sm font-medium text-text">
              {ITEM_CORRECT_TEXT_LABEL}
            </label>
            <textarea
              id={textId}
              value={draft.text}
              rows={correctTextRows(draft.text)}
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
              {!checked.ok ? checked.reason : ITEM_CORRECT_HINT}
            </p>
          </div>
          <div className="flex flex-col">
            <span aria-hidden className="mb-2 text-sm font-medium text-text">{ITEM_CORRECT_KIND_LABEL}</span>
            <div className="[&_button]:px-1">
              <Segmented
                label={ITEM_CORRECT_KIND_LABEL}
                value={draft.kind}
                onChange={(kind: CorrectKind) => edit({ kind })}
                options={[...CORRECT_KIND_OPTIONS]} />
            </div>
          </div>
          <div className="flex flex-col">
            <label htmlFor={projectFieldId} className="mb-2 block text-sm font-medium text-text">
              {ITEM_CORRECT_PROJECT_LABEL}
            </label>
            {projectField.kind === "error" ? (
              <p role="status" className="break-words text-sm text-text-secondary">{projectField.reason}</p>
            ) : (
              <>
                <select
                  id={projectFieldId}
                  value={draft.projectId === null ? "" : String(draft.projectId)}
                  disabled={waiting}
                  onChange={(event) => {
                    const found = projectField.options.find((item) => String(item.id) === event.target.value) ?? null;
                    edit({ projectId: found?.id ?? null, projectName: found?.name ?? "" });
                  }}
                  className={cx(fieldBase, "h-tap border-border-control active:bg-surface-selected")}>
                  {projectField.allowNone && (
                    <option value="">{ITEM_CORRECT_NO_PROJECT_LABEL}</option>
                  )}
                  {projectField.options.map((project) => (
                    <option key={project.id} value={String(project.id)}>{project.name}</option>
                  ))}
                </select>
                {projectField.notice !== null && (
                  <p className="mt-1 break-words text-sm text-text-secondary">
                    {projectField.notice}
                  </p>
                )}
                {projectField.loadingLabel !== null && (
                  <p role="status" className="mt-1 break-words text-sm text-text-secondary">
                    {projectField.loadingLabel}
                  </p>
                )}
              </>
            )}
          </div>
        </form>
      </div>
    </Sheet>
  );
}
