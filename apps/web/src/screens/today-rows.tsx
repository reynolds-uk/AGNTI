// Today's rows: each promise group or activity row the Today screen draws.
import { Fragment } from "react";
import { Check, ChevronRight } from "lucide-react";
import type { ActivityRow } from "../activity-model.ts";
import type { Brief } from "../brief-model.ts";
import { BRIEF_STALE_NOTE, briefView } from "../brief-model.ts";
import { FIRST_DAY_OPTIONAL_LABEL } from "../first-day-model.ts";
import type { FirstDayRow } from "../first-day-model.ts";
import { PROMISE_OFFLINE_WHY, PROMISE_WORKING_WHY, promiseDoneLabel } from "../promise-actions-model.ts";
import type { TodayGroup, TodayLine } from "../today-model.ts";
import { TODAY_GROUP_HIDE, TODAY_GROUP_SHOW } from "../today-model.ts";
import type { TodayFactoryRow } from "../today-factory-model.ts";
import { Card, SectionHeader, Tag, cx } from "../ui.tsx";

/** Words holding a command's path, which may wrap after each slash, so it never splits inside a name on a narrow phone. */
export function PathWords({ text }: { text: string }) {
  return (
    <>
      {text.split("/").map((part, i) => (
        <Fragment key={i}>{i > 0 && "/"}{i > 0 && <wbr />}{part}</Fragment>
      ))}
    </>
  );
}

export function FirstDayRowView({ row, onOpen }: { row: FirstDayRow; onOpen: () => void }) {
  const status = row.done ? "done" : row.next ? "next step" : null;
  const optional = row.optional === true;
  const label = `${row.title}${status === null ? "" : `, ${status}`}${optional ? `, ${FIRST_DAY_OPTIONAL_LABEL.toLowerCase()}` : ""}${row.line === undefined ? "" : `. ${row.line}`}`;
  return (
    <li className={cx("list-row", optional && "mt-2")}>
      <button type="button" onClick={onOpen} aria-label={label}
        className={cx(
          "relative flex min-h-tap w-full items-center gap-3 px-4 py-3 text-left",
          "transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2",
        )}>
        <span aria-hidden className={cx(
          "flex size-5 shrink-0 items-center justify-center rounded-pill border",
          row.next ? "border-accent text-accent" : "border-border-strong text-text-tertiary",
        )}>
          <span className={cx(
            "size-2 rounded-pill",
            row.next ? "bg-accent" : row.done ? "bg-ok-dot" : "bg-border-strong",
          )} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cx(
            "break-words text-md",
            row.done ? "text-text-secondary" : "text-text",
          )}>{row.title}</span>
          {optional && (
            <span className="mt-0.5 block text-xs text-text-tertiary">{FIRST_DAY_OPTIONAL_LABEL}</span>
          )}
          {row.line !== undefined && (
            <span className="mt-0.5 block break-words text-sm text-text-secondary"><PathWords text={row.line} /></span>
          )}
        </span>
        {row.done ? (
          <Check aria-hidden className="size-4 shrink-0 text-ok" strokeWidth={2} />
        ) : (
          <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
        )}
      </button>
    </li>
  );
}

export function ActivityRowView({ row, isNew, onOpen }: { row: ActivityRow; isNew?: boolean; onOpen?: () => void }) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-md text-text">{row.title}</span>
        <span className="mt-0.5 block break-words text-sm text-text-secondary">{row.detail}</span>
      </span>
      {isNew && <span className="shrink-0"><Tag>New</Tag></span>}
      {row.opens !== null && (
        <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
      )}
    </>
  );
  const look = "relative flex w-full items-center gap-3 px-4 py-3 text-left";
  return (
    <li className="list-row">
      {onOpen ? (
        <button type="button" onClick={onOpen}
          className={cx("min-h-tap", look, "transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2")}>
          {body}
        </button>
      ) : <div className={cx("min-h-tap", look)}>{body}</div>}
    </li>
  );
}

export function FactoryRowView({ row, onOpen }: { row: TodayFactoryRow; onOpen: () => void }) {
  return (
    <li className="list-row">
      <button type="button" onClick={onOpen}
        className={cx(
          "relative flex min-h-tap w-full items-center gap-3 px-4 py-3 text-left",
          "transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2",
        )}>
        <span className="min-w-0 flex-1">
          <span className="block line-clamp-2 break-words text-md text-text">{row.title}</span>
          {row.detail && (
            <span className="mt-0.5 block break-words text-sm text-text-secondary">{row.detail}</span>
          )}
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
      </button>
    </li>
  );
}

export function TodayRow({ line, isNew, onOpen, onDone, busy, offline }: {
  line: TodayLine;
  isNew?: boolean;
  onOpen: () => void;
  onDone?: () => void;
  busy?: boolean;
  offline?: boolean;
}) {
  const detail = (
    <span className="mt-0.5 flex min-w-0 items-center gap-2 text-sm text-text-secondary">
      {line.overdue && (
        <span className="inline-flex h-5 shrink-0 items-center rounded-pill bg-danger-bg px-2 text-xs text-danger">
          Overdue
        </span>
      )}
      {line.detail && <span className="min-w-0 truncate">{line.detail}</span>}
      {isNew && <span className="shrink-0"><Tag>New</Tag></span>}
    </span>
  );
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block line-clamp-2 break-words text-md text-text">{line.title}</span>
        {(line.detail || line.overdue || isNew) && detail}
      </span>
      {line.figure && (
        <span className="ml-auto shrink-0 text-right font-mono tabular text-md text-text">{line.figure}</span>
      )}
    </>
  );
  const openClass = cx(
    "relative flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-2 text-left",
    "transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2",
  );
  const openButton = (
    <button type="button" onClick={onOpen} className={cx("min-h-tap", openClass)}>{body}</button>
  );
  if (line.promiseId === undefined) {
    return <li className="list-row">{openButton}</li>;
  }
  const off = Boolean(offline || busy);
  const why = offline ? PROMISE_OFFLINE_WHY : busy ? PROMISE_WORKING_WHY : undefined;
  return (
    <li className="list-row">
      <div className="flex min-h-tap items-center gap-2">
        {openButton}
        <span className="flex shrink-0 items-center pr-2">
          <button type="button"
            aria-label={promiseDoneLabel(line.title)}
            disabled={off && !why}
            aria-disabled={off && why ? true : undefined}
            title={off ? why : undefined}
            onClick={off ? undefined : onDone}
            className={cx(
              "btn inline-flex size-11 shrink-0 items-center justify-center rounded-pill text-text-secondary",
              "transition-colors duration-fast ease-out",
              "enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected",
              "focus-visible:-outline-offset-2 disabled:text-text-disabled aria-disabled:text-text-disabled",
              "disabled:cursor-not-allowed aria-disabled:cursor-not-allowed",
            )}>
            <Check aria-hidden className="size-5" strokeWidth={1.75} />
          </button>
        </span>
      </div>
    </li>
  );
}

export function PromiseGroupHeader({ group, open, onToggle }: {
  group: TodayGroup;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="mb-3 flex min-h-tap items-center justify-between gap-2">
      <h2 className="text-sm flex min-w-0 items-center gap-2 break-words font-medium text-text-secondary">
        {group.title}
        <span className="font-mono tabular text-text-tertiary">{group.lines.length}</span>
      </h2>
      <button type="button" aria-expanded={open} onClick={onToggle}
        className={cx("btn h-11 rounded-control px-3 text-md font-medium text-text-secondary",
          "transition-colors duration-fast ease-out",
          "enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected",
          "focus-visible:-outline-offset-2")}>
        {open ? TODAY_GROUP_HIDE : TODAY_GROUP_SHOW}
      </button>
    </div>
  );
}

export function CachedBriefCard({ brief, now, groupTitles }: { brief: Brief; now: Date; groupTitles: string[] }) {
  const view = briefView(brief, now, groupTitles);
  return (
    <Card label="The brief">
      <h2 className="text-xl break-words">{view.headline}</h2>
      {view.time && <p className="text-sm mt-1 text-text-secondary">Written {view.time}</p>}
      {view.sections.length > 0 && (
        <div className="mt-4 flex flex-col gap-6">
          {view.sections.map((section, i) => (
            <section key={i} className="flex flex-col">
              <SectionHeader title={section.title} count={section.lines.length + section.more} />
              <ul className="flex flex-col gap-1">
                {section.lines.map((line, j) => (
                  <li key={j} className="text-md break-words text-text">{line}</li>
                ))}
              </ul>
              {section.more > 0 && (
                <p className="text-md mt-2 text-text-tertiary">and {section.more} more</p>
              )}
            </section>
          ))}
        </div>
      )}
      {view.stale && <p className="text-md mt-4 text-text-tertiary">{BRIEF_STALE_NOTE}</p>}
    </Card>
  );
}
