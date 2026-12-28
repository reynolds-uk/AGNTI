// The review screen: one waiting change, its files and their lines, drawn
// from the change-review model with a fold for every file.
import { useId, useState } from "react";
import { changeFiles, changeNote, changeSummary } from "./change-review-model.ts";
import type { ParsedDiff, ReviewFile } from "./change-review-model.ts";
import { cx } from "./ui.tsx";

function FileBlock({ file }: { file: ReviewFile }) {
  const [open, setOpen] = useState(file.open);
  const panelId = useId();

  return (
    <li className="min-w-0 overflow-hidden rounded-card border border-border bg-surface">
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
            <span className="block break-all font-mono text-xs text-text-secondary">{file.folder}</span>
          )}
          <span className="block break-words text-md font-medium text-text">{file.name}</span>
          {file.label && (
            <span className="inline-block max-w-full self-start break-all rounded-pill bg-surface-selected px-2 py-1 text-xs text-text-secondary">
              {file.label}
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
          {file.note ? (
            <p className="break-words px-4 py-3 text-sm text-text-secondary">{file.note}</p>
          ) : (
            file.hunks.map((hunk, hunkIndex) => (
              <div key={`${hunk.header}:${hunkIndex}`} className="border-t border-border first:border-t-0">
                <p className="break-all px-4 py-2 font-mono text-xs text-text-tertiary">{hunk.header}</p>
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
            ))
          )}
        </div>
      )}
    </li>
  );
}

export function ChangeReview({ task, diff }: { task: string; diff: ParsedDiff }) {
  const files = changeFiles(diff);
  const note = changeNote(diff);

  return (
    <main className="mx-auto flex w-full max-w-reading flex-col gap-4 px-gutter py-6">
      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="break-words text-xl text-text">{task}</h1>
        <p className="break-words text-md text-text-secondary">{changeSummary(diff)}</p>
      </header>
      {note && (
        <p className="break-words rounded-card border border-border bg-surface px-4 py-3 text-sm text-text-secondary">
          {note}
        </p>
      )}
      {files.length > 0 && (
        <ul aria-label="Files" className="flex flex-col gap-3">
          {files.map((file, index) => (
            <FileBlock key={`${file.folder}/${file.name}:${index}`} file={file} />
          ))}
        </ul>
      )}
    </main>
  );
}
