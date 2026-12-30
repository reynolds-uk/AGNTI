// The rows of the start, of an empty Chat and of an empty Projects: one look and one behaviour for all three.
import { CalendarDays, Check, ChevronRight, Compass, FileUp, KeyRound, MessageSquare, PenLine } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { FIRST_DAY_OPTIONAL_LABEL } from "./first-day-model.ts";
import type { FirstDayAction, FirstDayKey, FirstDayRow } from "./first-day-model.ts";
import type { SampleLoad } from "./sample.tsx";
import { SAMPLE_LOADING_LINE } from "./sample-model.ts";
import { ListGroup, Ring, cx } from "./ui.tsx";

/** What only the shell can open: its sheets for a note, for bringing notes in and for a passkey. */
export type StartGo = "capture" | "bring-in" | "passkey";

const ICONS: Record<FirstDayKey, LucideIcon> = {
  "first-note": PenLine,
  "bring-in": FileUp,
  sample: Compass,
  "first-question": MessageSquare,
  passkey: KeyRound,
  calendar: CalendarDays,
};

const LOOK = "relative flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left";

function StartRow({ row, onGo, waiting }: { row: FirstDayRow; onGo: (go: FirstDayAction) => void; waiting: boolean }) {
  const Icon = ICONS[row.key];
  // A step that is done needs no more words than its title.
  const line = waiting ? SAMPLE_LOADING_LINE : row.done ? undefined : row.line;
  const body = (
    <>
      <Icon aria-hidden className={cx("size-5 shrink-0", row.done || row.go === null ? "text-text-tertiary" : "text-text-secondary")} strokeWidth={1.75} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cx("break-words text-md", row.done || row.go === null ? "text-text-secondary" : "text-text")}>
          {row.title}{row.done && <span className="sr-only">, done</span>}
        </span>
        {line !== undefined && <span className="break-words text-sm text-text-secondary">{line}</span>}
        {row.optional === true && <span className="text-xs text-text-tertiary">{FIRST_DAY_OPTIONAL_LABEL}</span>}
      </span>
      {waiting ? <Ring />
        : row.done ? <Check aria-hidden className="size-4 shrink-0 text-ok" strokeWidth={2} />
          : row.go !== null && <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />}
    </>
  );
  const { go } = row;
  return (
    <li className="list-row">
      {go === null ? <div className={LOOK}>{body}</div> : (
        <button type="button" onClick={waiting ? undefined : () => onGo(go)} aria-busy={waiting || undefined}
          className={cx(LOOK, "min-h-tap transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2")}>
          {body}
        </button>
      )}
    </li>
  );
}

export function StartRows({ label, rows, sample, onGo }: {
  label: string;
  rows: readonly FirstDayRow[];
  sample: SampleLoad;
  /** Everything but the sample, which these rows load themselves. */
  onGo: (go: Exclude<FirstDayAction, "sample">) => void;
}) {
  return (
    <>
      <ListGroup label={label}>
        {rows.map((row) => (
          <StartRow key={row.key} row={row} waiting={row.key === "sample" && sample.loading}
            onGo={(go) => { if (go === "sample") void sample.open(); else onGo(go); }} />
        ))}
      </ListGroup>
      {sample.error !== null && <p role="alert" className="mt-2 break-words text-md text-danger">{sample.error}</p>}
    </>
  );
}
