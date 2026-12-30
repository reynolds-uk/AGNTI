// A finished job's result: the verdict, the text, what it used, spend, quiet actions and Start again.
// Design: the result reads like a document: one verdict line with its tone first, then the text in a reading measure.
// Design: the verdict tone uses only status tokens; the text reuses Chat's answer blocks for lists and code.
// Design: quiet actions sit together: Copy, Keep in my record once, and This was wrong.
// Design: kept results say where the note went and offer Undo; a failed or stopped job offers Start again prefilled.
// Design: a job that was given notes has kept its own answer, so it says so and opens it, and never offers a second copy.
import { useState } from "react";
import type { JSX } from "react";
import { api } from "./api.ts";
import { AnswerText, CopyButton } from "./answer.tsx";
import type { AnswerSource } from "./answer.tsx";
import { WrongButton } from "./feedback-button.tsx";
import { openItem } from "./item-reader.tsx";
import { Button, ListGroup, ListRow, SectionHeader, StatusPill, cx, useOnline } from "./ui.tsx";
import { signedOut } from "./signed-out.ts";
import {
  RESULT_KEEP_ERROR_REASON,
  RESULT_KEEP_LABEL,
  RESULT_KEEP_RETRY_LABEL,
  RESULT_KEEPING_LABEL,
  RESULT_KEEPING_WHY,
  RESULT_NO_SOURCES,
  RESULT_PAGES_LINE,
  RESULT_KEPT_WORD,
  RESULT_OFFLINE_WHY,
  RESULT_OPEN_KEPT_LABEL,
  RESULT_ASK_AGAIN_LABEL,
  RESULT_UNPASSED_COPY,
  RESULT_UNPASSED_LINE,
  RESULT_UNPASSED_NOTES_LINE,
  RESULT_UNPASSED_TITLE,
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
import { SAVE_ID_HEADER, saveIds } from "./save-id.ts";
import { plainReason, statusReason } from "./went-wrong.ts";

const TONE_CLASS: Record<ResultTone, string> = {
  ok: "border-ok-dot",
  danger: "border-danger",
  neutral: "border-border-strong",
};

const BADGE_STATUS = {
  Passed: "passed",
  Failed: "failed",
  Stopped: "stopped",
} as const;

const UNREADABLE = "The answer from AGNTI could not be read. Try again.";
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
    return plainReason(data.error);
  }
  return statusReason(res.status);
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
      headers: { "X-AGNTI": "1", "Content-Type": "application/json", [SAVE_ID_HEADER]: saveIds.of(body) },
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
  saveIds.done(body);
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

function answerSourcesOf(sources: { answer: ResultAnswerSource }[]): AnswerSource[] {
  return sources.map((source) => source.answer);
}

export function ResultView({ job, now = new Date(), onStartAgain, startedAgain = false }: {
  job: ResultViewJob & { projectId?: number | null; projectName?: string | null };
  now?: Date;
  /** Opens the New job sheet with this job's own values. The person's word about its notes is not among them. */
  onStartAgain: (restart: ResultRestart) => void;
  startedAgain?: boolean;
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
    <section aria-label="Result" className="flex flex-col gap-4">
      <p role="status" className="sr-only">{keepStatus}</p>
      <div className={cx("flex flex-col gap-2 border-t-4 pt-3", TONE_CLASS[view.tone])}>
        <span className="w-fit"><StatusPill status={BADGE_STATUS[view.badge]} /></span>
        <p className="break-words text-lg text-text">{view.leadLine}</p>
      </div>
      {view.emptyResult ? (
        <p className="break-words text-md text-text-secondary">{view.emptyLine}</p>
      ) : (
        <div className="flex flex-col gap-2">
          {view.unpassed && (
            <>
              <SectionHeader title={RESULT_UNPASSED_TITLE} />
              <p className="break-words text-sm text-text-secondary">{view.wasGiven ? RESULT_UNPASSED_NOTES_LINE : RESULT_UNPASSED_LINE}</p>
            </>
          )}
          {view.measure !== null && (
            <p className="break-words text-sm text-text-secondary">{view.measure}</p>
          )}
          <AnswerText text={view.resultText} sources={sources} />
        </div>
      )}
      <div className="-ml-4 flex flex-wrap items-center lg:-ml-3">
        {!view.emptyResult && <CopyButton text={view.unpassed ? `${RESULT_UNPASSED_COPY}\n\n${view.resultText}` : view.resultText} sources={sources} used={used} />}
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
      {view.keptItemId !== null && (
        <div className="-ml-4 flex flex-wrap items-center lg:-ml-3">
          <p className="min-w-0 break-words text-md text-text-secondary">{RESULT_KEPT_WORD}.</p>
          <Button look="quiet" label="Open the kept answer" onClick={() => openItem(view.keptItemId as number)}>
            {RESULT_OPEN_KEPT_LABEL}
          </Button>
        </div>
      )}
      {keepError !== null && (
        <div className="-ml-4 flex flex-wrap items-center lg:-ml-3">
          <p role="alert" className="min-w-0 break-words text-md text-danger">{keepError}</p>
          <Button look="quiet" disabled={!online} why={online ? undefined : RESULT_OFFLINE_WHY}
            onClick={() => { void keep(); }}>{RESULT_KEEP_RETRY_LABEL}</Button>
        </div>
      )}
      {kept !== null && (
        <div className="-ml-4 flex flex-wrap items-center lg:-ml-3">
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
      {view.restart !== null && (
        <div className="-ml-4 flex flex-wrap items-center lg:-ml-3">
          <Button look={view.status === "passed" ? "secondary" : "primary"} onClick={() => { if (view.restart !== null) onStartAgain(view.restart); }}>
            {view.status === "passed" ? RESULT_ASK_AGAIN_LABEL : RESULT_START_AGAIN_LABEL}
          </Button>
          {startedAgain && <p role="status" className="min-w-0 break-words text-md text-text-secondary">{RESULT_STARTED_LINE}</p>}
        </div>
      )}
      {!view.wasGiven && (
        <section aria-label={RESULT_WHAT_IT_USED}>
          <SectionHeader title={RESULT_WHAT_IT_USED} count={view.sources.length > 0 ? view.sources.length : undefined} />
          {!view.unpassed && view.sources.some((source) => source.href !== null) && (
            <p className="mb-2 break-words text-sm text-text-secondary">{RESULT_PAGES_LINE}</p>
          )}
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
                const detailLine = source.href !== null ? (
                  <span className="flex flex-col gap-1 break-words">
                    <a href={source.href} target="_blank" rel="noopener noreferrer"
                      className="inline-flex min-h-tap items-center self-start break-all underline underline-offset-2 lg:min-h-0">{new URL(source.href).hostname}</a>
                    {source.passage !== null && <span>“{source.passage}”</span>}
                  </span>
                ) : detail ? <span className="break-words">{detail}</span> : undefined;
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
      )}
      <p className="break-words text-md text-text-secondary">{view.spendLine}</p>
    </section>
  );
}
