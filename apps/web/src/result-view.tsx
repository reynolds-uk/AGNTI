// A finished job's result: the verdict, the text, what it used, spend, quiet actions and Start again.
// Design: the result reads like a document: one verdict line with its tone first, then the text in a reading measure.
// Design: the verdict tone uses only status tokens; the text reuses Chat's answer blocks for lists and code.
// Design: quiet actions sit together: Copy, Keep in my record once, and This was wrong.
// Design: kept results say where the note went and offer Undo; a failed or stopped job offers Start again prefilled.
import { useEffect, useId, useState } from "react";
import type { JSX } from "react";
import { CloudOff } from "lucide-react";
import { api } from "./api.ts";
import { AnswerText, CopyButton } from "./answer.tsx";
import type { AnswerSource } from "./answer.tsx";
import { WrongButton } from "./feedback-button.tsx";
import { openItem } from "./item-reader.tsx";
import { Sheet } from "./overlays.tsx";
import {
  Button,
  Field,
  ListGroup,
  ListRow,
  SectionHeader,
  Segmented,
  StatusPill,
  cx,
  fieldBase,
  useOnline,
} from "./ui.tsx";
import { startJob } from "./work-api.ts";
import { signedOut } from "./signed-out.ts";
import {
  NEW_JOB_ERROR_REASON,
  NEW_JOB_LOADING_LABEL,
  NEW_JOB_LOADING_WHY,
  NEW_JOB_OFFLINE_WHY,
  checkNewJob,
  newJobCapLine,
  poundsError,
} from "./new-job-model.ts";
import type { NewJobErrors, NewJobForm } from "./new-job-model.ts";
import {
  RESULT_EMPTY_TEXT,
  RESULT_KEEP_ERROR_REASON,
  RESULT_KEEP_LABEL,
  RESULT_KEEP_RETRY_LABEL,
  RESULT_KEEPING_LABEL,
  RESULT_KEEPING_WHY,
  RESULT_NO_SOURCES,
  RESULT_OFFLINE_WHY,
  RESULT_START_AGAIN_LABEL,
  RESULT_STARTED_LINE,
  RESULT_UNDOING_LABEL,
  RESULT_UNDOING_WHY,
  RESULT_UNDO_ERROR,
  RESULT_UNDO_LABEL,
  RESULT_UNDONE_LINE,
  RESULT_WHAT_IT_USED,
  keepResultLine,
  resultView,
} from "./result-model.ts";
import type { ResultAnswerSource, ResultRestart, ResultTone, ResultViewJob } from "./result-model.ts";
import { recordChanged } from "./record-changed.ts";

const TONE_CLASS: Record<ResultTone, string> = {
  ok: "border-ok bg-ok-bg text-ok",
  danger: "border-danger bg-danger-bg text-danger",
  neutral: "border-border-strong bg-surface-selected text-text-secondary",
};

const BADGE_STATUS = {
  Passed: "passed",
  Failed: "failed",
  Stopped: "stopped",
} as const;

const UNREADABLE = "The reply could not be read.";
const UNREACHABLE = "Can't reach AGNTI. Check you're on your private network and try again.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message.trim() !== "" ? cause.message : fallback;
}

async function responseError(res: Response): Promise<string> {
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (isRecord(data) && typeof data.error === "string" && data.error.trim() !== "") {
    return data.error;
  }
  return `Could not read the reply (${res.status}).`;
}

function projectIdOf(job: ResultViewJob & { projectId?: unknown }): number | null {
  const value = job.projectId;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : null;
}

async function resolveProjectName(job: ResultViewJob & { projectId?: unknown }): Promise<string> {
  const given = typeof job.projectName === "string" ? job.projectName.trim() : "";
  if (given !== "") return given;
  const id = projectIdOf(job);
  if (id === null) return "";
  try {
    const reply = await api.projects();
    return reply.projects.find((project) => project.id === id)?.name ?? "";
  } catch {
    return "";
  }
}

async function saveResultNote(
  text: string,
  projectId: number | null,
): Promise<{ id: number; undoUntil: string }> {
  const body: Record<string, unknown> = { kind: "note", text };
  if (projectId !== null) body.projectId = projectId;
  let res: Response;
  try {
    res = await fetch("/api/records", {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-AGNTI": "1", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(UNREACHABLE);
  }
  if (res.status === 401) {
    signedOut();
    throw new Error(await responseError(res));
  }
  if (!res.ok) throw new Error(await responseError(res));
  recordChanged();
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error(UNREADABLE);
  }
  if (!isRecord(data) || !isRecord(data.item)
    || typeof data.item.id !== "number" || !Number.isSafeInteger(data.item.id)
    || typeof data.undoUntil !== "string") {
    throw new Error(UNREADABLE);
  }
  return { id: data.item.id, undoUntil: data.undoUntil };
}

async function undoResultNote(id: number): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`/api/records/${encodeURIComponent(String(id))}/undo`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-AGNTI": "1" },
    });
  } catch {
    throw new Error(UNREACHABLE);
  }
  if (res.status === 401) {
    signedOut();
    throw new Error(await responseError(res));
  }
  if (!res.ok) throw new Error(await responseError(res));
  recordChanged();
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error(UNREADABLE);
  }
  if (!isRecord(data) || data.undone !== true) throw new Error(RESULT_UNDO_ERROR);
}

function StartAgainSheet({ open, restart, onClose, onStarted }: {
  open: boolean;
  restart: ResultRestart;
  onClose: () => void;
  onStarted: () => void;
}) {
  const [title, setTitle] = useState(restart.title);
  const [ask, setAsk] = useState(restart.ask);
  const [lane, setLane] = useState<NewJobForm["lane"]>(restart.lane);
  const [pounds, setPounds] = useState(restart.pounds);
  const [errors, setErrors] = useState<NewJobErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const askId = useId();
  const askBelow = `${askId}-below`;
  const online = useOnline();
  const capLine = newJobCapLine(pounds);

  useEffect(() => {
    if (!open) return;
    setTitle(restart.title);
    setAsk(restart.ask);
    setLane(restart.lane);
    setPounds(restart.pounds);
    setErrors({});
    setFailure(null);
    setWaiting(false);
  }, [open, restart.title, restart.ask, restart.lane, restart.pounds]);

  const close = () => {
    if (waiting) return;
    onClose();
  };

  const submit = async () => {
    if (waiting || !online) return;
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
      await startJob(checked.body);
      setWaiting(false);
      onStarted();
    } catch (cause) {
      setWaiting(false);
      setFailure(errorText(cause, NEW_JOB_ERROR_REASON));
    }
  };

  const offlineWhy = !online ? NEW_JOB_OFFLINE_WHY : undefined;
  const why = offlineWhy ?? (waiting ? NEW_JOB_LOADING_WHY : undefined);
  const status = waiting ? NEW_JOB_LOADING_LABEL : "";

  return (
    <Sheet open={open} title={RESULT_START_AGAIN_LABEL} onClose={close}
      footer={(
        <Button wide waiting={waiting} disabled={!online} why={why} onClick={() => { void submit(); }}>
          Start job
          {offlineWhy && <span className="sr-only">{". "}{offlineWhy}</span>}
        </Button>
      )}>
      <div className="flex flex-col gap-4 pt-2">
        <p role="status" className="sr-only">{status}</p>
        <p className="text-md text-text-secondary">Change anything before you start it again.</p>
        {!online && (
          <p className="flex items-center gap-2 text-md text-text-secondary">
            <CloudOff aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
            <span className="min-w-0 break-words"><span className="font-medium text-text">{offlineWhy}.</span> A job can't be started until you're back online.</span>
          </p>
        )}
        {failure !== null && (
          <p role="alert" className="break-words text-md text-danger">{failure}</p>
        )}
        <Field label="Title" value={title} disabled={waiting}
          onChange={(event) => { setTitle(event.target.value); setErrors((prev) => ({ ...prev, title: undefined })); setFailure(null); }}
          error={errors.title} />
        <div className="flex flex-col">
          <label htmlFor={askId} className="text-sm mb-2 font-medium text-text">What to do</label>
          <textarea id={askId} value={ask} disabled={waiting}
            onChange={(event) => { setAsk(event.target.value); setErrors((prev) => ({ ...prev, ask: undefined })); setFailure(null); }}
            aria-invalid={errors.ask ? true : undefined}
            aria-describedby={errors.ask ? askBelow : undefined}
            className={cx(fieldBase, "min-h-28 py-2", errors.ask ? "border-danger hover:border-danger" : "border-border-control")} />
          {errors.ask && <p id={askBelow} role="alert" className="mt-1 break-words text-sm text-danger">{errors.ask}</p>}
        </div>
        <div className="flex flex-col">
          <span aria-hidden className="text-sm mb-2 font-medium text-text">Kind of work</span>
          <Segmented label="Kind of work" value={lane}
            onChange={(value) => { if (waiting) return; setLane(value); setFailure(null); }}
            options={[{ value: "research", label: "Research" }, { value: "build", label: "Build" }]} />
        </div>
        <div className="flex flex-col gap-1">
          <Field label="Most it may spend (£)" hint="Anything above £0 asks for your yes first."
            inputMode="decimal" enterKeyHint="done" value={pounds} disabled={waiting}
            onChange={(event) => {
              const value = event.target.value;
              setPounds(value);
              setErrors((prev) => ({ ...prev, pounds: poundsError(value) }));
              setFailure(null);
            }}
            error={errors.pounds} />
          {capLine && <p className="break-words text-md text-text-secondary">{capLine}</p>}
        </div>
      </div>
    </Sheet>
  );
}

function answerSourcesOf(sources: { answer: ResultAnswerSource }[]): AnswerSource[] {
  return sources.map((source) => source.answer);
}

export function ResultView({ job, now = new Date(), onStarted }: {
  job: ResultViewJob & { projectId?: number | null; projectName?: string | null };
  now?: Date;
  onStarted?: () => void;
}): JSX.Element | null {
  const online = useOnline();
  const view = resultView(job, now);
  const [keeping, setKeeping] = useState(false);
  const [kept, setKept] = useState<{ id: number; projectName: string } | null>(null);
  const [offerKeep, setOfferKeep] = useState(true);
  const [keepError, setKeepError] = useState<string | null>(null);
  const [undone, setUndone] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  const [restartOpen, setRestartOpen] = useState(false);
  const [started, setStarted] = useState(false);

  if (view === null) return null;
  const sources = answerSourcesOf(view.sources);
  const used = view.sources.map((source) => source.n);
  const keepingWhy = !online ? RESULT_OFFLINE_WHY : keeping ? RESULT_KEEPING_WHY : undefined;
  const undoWhy = !online ? RESULT_OFFLINE_WHY : undoing ? RESULT_UNDOING_WHY : undefined;

  const keep = async () => {
    if (keeping || !view.canKeep || !online) return;
    setKeeping(true);
    setKeepError(null);
    try {
      const projectName = await resolveProjectName(job);
      const saved = await saveResultNote(view.keepText, projectIdOf(job));
      setKept({ id: saved.id, projectName });
      setOfferKeep(false);
      setUndone(false);
      setUndoError(null);
    } catch (cause) {
      setKeepError(errorText(cause, RESULT_KEEP_ERROR_REASON));
    } finally {
      setKeeping(false);
    }
  };

  const undo = async () => {
    if (!kept || undoing || !online) return;
    setUndoing(true);
    setUndoError(null);
    try {
      await undoResultNote(kept.id);
      setUndone(true);
    } catch (cause) {
      setUndoError(errorText(cause, RESULT_UNDO_ERROR));
    } finally {
      setUndoing(false);
    }
  };

  const keepStatus = keeping
    ? RESULT_KEEPING_LABEL
    : kept !== null
      ? undone ? RESULT_UNDONE_LINE : keepResultLine(kept.projectName)
      : "";

  return (
    <>
      <section aria-label="Result" className="flex flex-col gap-4">
        <p role="status" className="sr-only">{keepStatus}</p>
        <div className={cx("flex flex-col gap-2 rounded-card border p-4", TONE_CLASS[view.tone])}>
          <span className="w-fit"><StatusPill status={BADGE_STATUS[view.badge]} /></span>
          <p className="break-words text-md font-medium">{view.leadLine}</p>
        </div>
        {view.emptyResult ? (
          <p className="break-words text-md text-text-secondary">{RESULT_EMPTY_TEXT}</p>
        ) : (
          <div className="flex flex-col gap-2">
            {view.measure !== null && (
              <p className="break-words text-sm text-text-secondary">{view.measure}</p>
            )}
            <AnswerText text={view.resultText} sources={sources} />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {!view.emptyResult && <CopyButton text={view.resultText} sources={sources} used={used} />}
          {view.canKeep && offerKeep && (
            <Button look="quiet" waiting={keeping} disabled={!online} why={keepingWhy}
              onClick={() => { void keep(); }}>
              {keeping ? RESULT_KEEPING_LABEL : RESULT_KEEP_LABEL}
              {keepingWhy && (
                <span className="sr-only">{". "}{keepingWhy}</span>
              )}
            </Button>
          )}
          <WrongButton kind="job" about={view.title} />
        </div>
        {keepError !== null && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className="min-w-0 break-words text-md text-danger">{keepError}</p>
            <Button look="quiet" disabled={!online} why={online ? undefined : RESULT_OFFLINE_WHY}
              onClick={() => { void keep(); }}>{RESULT_KEEP_RETRY_LABEL}</Button>
          </div>
        )}
        {kept !== null && (
          <div className="flex flex-wrap items-center gap-2">
            {undone ? (
              <p className="min-w-0 break-words text-md text-text-secondary">{RESULT_UNDONE_LINE}</p>
            ) : (
              <>
                <p className="min-w-0 break-words text-md text-text-secondary">{keepResultLine(kept.projectName)}</p>
                <Button look="quiet" waiting={undoing} disabled={!online} why={undoWhy}
                  onClick={() => { void undo(); }}>
                  {undoing ? RESULT_UNDOING_LABEL : RESULT_UNDO_LABEL}
                  {undoWhy && <span className="sr-only">{". "}{undoWhy}</span>}
                </Button>
              </>
            )}
            {undoError !== null && <p role="alert" className="min-w-0 break-words text-md text-danger">{undoError}</p>}
          </div>
        )}
        {view.restart !== null && !restartOpen && (
          <div className="flex flex-wrap items-center gap-2">
            <Button look="primary" onClick={() => { setRestartOpen(true); setStarted(false); }}>
              {RESULT_START_AGAIN_LABEL}
            </Button>
            {started && <p role="status" className="min-w-0 break-words text-md text-text-secondary">{RESULT_STARTED_LINE}</p>}
          </div>
        )}
        <section aria-label={RESULT_WHAT_IT_USED}>
          <SectionHeader title={RESULT_WHAT_IT_USED} count={view.sources.length > 0 ? view.sources.length : undefined} />
          {view.sources.length === 0 ? (
            <p className="text-md text-text-secondary">{RESULT_NO_SOURCES}</p>
          ) : (
            <ListGroup label={RESULT_WHAT_IT_USED}>
              {view.sources.map((source) => {
                const detail = [source.kindWords, source.dateWords, source.locator]
                  .filter((part): part is string => typeof part === "string" && part.trim() !== "")
                  .join(" · ");
                const title = (
                  <span className="line-clamp-2 whitespace-normal break-words">{source.title}</span>
                );
                const detailLine = detail ? <span className="break-words">{detail}</span> : undefined;
                return source.canOpen && source.id !== null ? (
                  <ListRow key={source.key}
                    leading={<span className="font-mono tabular text-sm text-text-tertiary">{source.n}</span>}
                    title={title} line={detailLine}
                    onClick={() => openItem(source.id as number)} />
                ) : (
                  <ListRow key={source.key}
                    leading={<span className="font-mono tabular text-sm text-text-tertiary">{source.n}</span>}
                    title={title} line={detailLine} />
                );
              })}
            </ListGroup>
          )}
        </section>
        <p className="break-words text-md text-text-secondary">{view.spendLine}</p>
      </section>
      {view.restart !== null && (
        <StartAgainSheet open={restartOpen} restart={view.restart}
          onClose={() => setRestartOpen(false)}
          onStarted={() => {
            setRestartOpen(false);
            setStarted(true);
            onStarted?.();
          }} />
      )}
    </>
  );
}
