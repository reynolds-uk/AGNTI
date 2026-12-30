// The review screen: one waiting change, its files and their lines, drawn
// from the change-review model with a fold for every file.
import { Fragment, useEffect, useId, useRef, useState } from "react";
import {
  REVIEW_MARKS,
  REVIEW_NOTE_COUNT_FROM,
  REVIEW_NOTE_LIMIT,
  changeFiles,
  changeNote,
  changeSummary,
  markLine,
  pathParts,
  reviewNote,
  reviewNoteCount,
  reviewNoteRows,
  toggleReviewMark,
} from "./change-review-model.ts";
import type { ParsedDiff, ReviewFile, ReviewMark } from "./change-review-model.ts";
import { Button, cx, fieldBase } from "./ui.tsx";

function PathText({ text }: { text: string }) {
  return pathParts(text).map((part, index) => (
    <Fragment key={index}>
      {index > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}

export function FileBlock({ file }: { file: ReviewFile }) {
  const [open, setOpen] = useState(file.open);
  const panelId = useId();

  return (
    <li className="min-w-0 border-t border-border first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className={cx(
          "flex min-h-tap w-full items-start gap-3 px-4 py-3 text-left",
          "transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected",
          "focus-visible:-outline-offset-2",
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          {file.folder && (
            <span className="block break-words font-mono text-xs text-text-secondary">
              <PathText text={file.folder} />
            </span>
          )}
          <span className="block break-words text-md font-medium text-text">{file.name}</span>
          {file.label && (
            <span className="inline-block max-w-full self-start break-words rounded-pill bg-surface-selected px-2 py-1 text-xs text-text-secondary">
              <PathText text={file.label} />
            </span>
          )}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span aria-hidden="true" className="font-mono tabular text-sm text-text-secondary">
            {file.counts}
          </span>
          <span className="sr-only">{file.countsSpoken}</span>
        </span>
      </button>
      {open && (
        <div id={panelId} className="border-t border-border">
          {file.note && <p className="break-words px-4 py-3 text-sm text-text-secondary">{file.note}</p>}
          {file.hunks.map((hunk, hunkIndex) => (
              <div key={`${hunk.where}:${hunkIndex}`} className="border-t border-border first:border-t-0">
                <p
                  title={hunk.inside ? `${hunk.where} ${hunk.inside}` : hunk.where}
                  className="truncate px-4 py-2 text-xs"
                >
                  <span className="text-text-secondary">{hunk.where}</span>
                  {hunk.inside && (
                    <>
                      {" "}
                      <span className="font-mono text-text-tertiary">{hunk.inside}</span>
                    </>
                  )}
                </p>
                <ol className="flex flex-col">
                  {hunk.lines.map((line, lineIndex) => (
                    <li
                      key={lineIndex}
                      className={cx(
                        "flex min-w-0 items-start gap-2 px-4 py-1 font-mono text-sm",
                        line.spoken === "added" && "bg-ok-bg",
                        line.spoken === "removed" && "bg-danger-bg",
                      )}
                    >
                      <span className="w-10 shrink-0 text-right tabular text-text-tertiary">
                        {line.number ?? ""}
                      </span>
                      <span aria-hidden="true" className="w-4 shrink-0 text-center text-text-secondary">
                        {line.sign}
                      </span>
                      {line.spoken && <span className="sr-only">{line.spoken}</span>}
                      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-text">
                        {line.text || " "}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
        </div>
      )}
    </li>
  );
}

export function ChangeReview({
  task,
  diff,
  mark = null,
  note = "",
  saving = false,
  problem = null,
  marksDisabled = false,
  marksUnset = false,
  marksWhy = null,
  onMark,
}: {
  task: string;
  diff: ParsedDiff;
  mark?: ReviewMark | null;
  note?: string;
  saving?: boolean;
  problem?: string | null;
  marksDisabled?: boolean;
  marksUnset?: boolean;
  marksWhy?: string | null;
  onMark?: (mark: ReviewMark | null, note: string) => void;
}) {
  const files = changeFiles(diff);
  const changeText = changeNote(diff);
  const noteId = useId();
  const whyId = useId();
  const [draft, setDraft] = useState(note);
  const sentNote = useRef(reviewNote(note));
  const tried = useRef<{ mark: ReviewMark | null; note: string } | null>(null);
  const marksOff = saving || marksDisabled;

  useEffect(() => {
    // What was typed and not kept stays in the box, beside the reason.
    if (problem !== null) return;
    setDraft(note);
    sentNote.current = reviewNote(note);
  }, [note]);

  const choose = (chosen: ReviewMark) => {
    if (marksOff || !onMark) return;
    const next = toggleReviewMark(mark, chosen);
    const text = reviewNote(draft);
    sentNote.current = text;
    tried.current = { mark: next, note: text };
    onMark(toggleReviewMark(mark, chosen), text);
  };

  // Leaving the box by pressing a mark sends the note with the mark. Sent on its own, it would swallow that press.
  const marking = useRef(false);
  const leaveNote = () => {
    if (marksOff || !onMark || marking.current) return;
    const text = reviewNote(draft);
    if (text === sentNote.current) return;
    sentNote.current = text;
    tried.current = { mark, note: text };
    onMark(mark, text);
  };

  const retry = () => {
    if (marksOff || !onMark) return;
    const last = tried.current ?? { mark, note: reviewNote(draft) };
    sentNote.current = last.note;
    onMark(last.mark, last.note);
  };

  const chosenLine = markLine(mark);
  const shownProblem = problem !== null && problem.trim() !== "" ? problem : null;

  return (
    <main className="mx-auto flex w-full max-w-reading flex-col gap-4 px-gutter py-6">
      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="break-words text-xl text-text">{task}</h1>
        <p className="break-words text-md text-text-secondary">{changeSummary(diff)}</p>
      </header>
      {changeText && (
        <p className="break-words rounded-card bg-field px-4 py-3 text-sm text-text-secondary">
          {changeText}
        </p>
      )}
      {files.length > 0 && (
        <ul aria-label="Files" className="flex flex-col gap-3">
          {files.map((file, index) => (
            <FileBlock key={`${file.folder}/${file.name}:${index}`} file={file} />
          ))}
        </ul>
      )}
      {onMark && (
        <footer className="sheet-foot sticky bottom-0 z-10 -mx-gutter mt-2 flex flex-col gap-3 border-t border-border bg-canvas px-gutter pt-3">
          <div
            role="radiogroup"
            aria-label="Your mark"
            className="grid grid-cols-3 gap-1 rounded-control bg-surface-selected p-0.5"
          >
            {REVIEW_MARKS.map((option) => {
              const on = mark === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-describedby={marksDisabled && !saving && marksWhy ? whyId : undefined}
                  disabled={marksOff}
                  title={marksDisabled && !saving && marksWhy ? marksWhy : undefined}
                  onPointerDown={() => { marking.current = true; }}
                  onPointerUp={() => { marking.current = false; }}
                  onPointerCancel={() => { marking.current = false; leaveNote(); }}
                  onPointerLeave={() => { if (marking.current) { marking.current = false; leaveNote(); } }}
                  onClick={() => choose(option.id)}
                  className={cx(
                    "inline-flex min-h-tap w-full items-center justify-center rounded-inner px-2 text-center text-sm font-medium",
                    "transition-colors duration-fast ease-out",
                    "enabled:hover:bg-surface-hover enabled:active:bg-surface-selected",
                    "disabled:cursor-not-allowed disabled:text-text-disabled",
                    "focus-visible:-outline-offset-2",
                    on ? "bg-surface text-text" : "text-text-secondary",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          {marksUnset && (
            <p className="break-words text-sm text-text-secondary">
              Marks are not kept here yet. Set the factory inbox folder in the configuration file (
              <code className="font-mono">AGNTI_FACTORY_INBOX</code>).
            </p>
          )}
          {marksDisabled && !saving && marksWhy && (
            <p id={whyId} className="break-words text-sm text-text-secondary">{marksWhy}</p>
          )}
          {saving ? (
            <p role="status" className="text-sm text-text-secondary">Saving</p>
          ) : chosenLine !== null ? (
            <p className="text-sm text-text-secondary">{chosenLine}</p>
          ) : null}
          {shownProblem !== null && (
            <div role="alert" className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-danger">
              <span className="min-w-0 break-words">{shownProblem}</span>
              <Button look="quiet" disabled={saving} onClick={retry}>Try again</Button>
            </div>
          )}
          <div className="flex flex-col gap-1">
            <label htmlFor={noteId} className="sr-only">Add a note (optional)</label>
            <textarea
              id={noteId}
              value={draft}
              rows={reviewNoteRows(draft)}
              maxLength={REVIEW_NOTE_LIMIT}
              disabled={marksOff}
              title={marksDisabled && !saving && marksWhy ? marksWhy : undefined}
              autoComplete="off"
              placeholder="Add a note (optional)"
              onChange={(event) => setDraft(event.target.value)}
              onBlur={leaveNote}
              className={cx(fieldBase, "min-h-tap resize-none py-2")}
            />
            {draft.length >= REVIEW_NOTE_COUNT_FROM && (
              <p className="tabular text-right text-xs text-text-tertiary">{reviewNoteCount(draft)}</p>
            )}
          </div>
        </footer>
      )}
    </main>
  );
}
