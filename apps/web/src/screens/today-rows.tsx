// Today's rows: each promise group or activity row the Today screen draws.
import { ArrowUp, Check, ChevronRight } from "lucide-react";
import type { ActivityRow } from "../activity-model.ts";
import type { Brief } from "../brief-model.ts";
import { BRIEF_STALE_NOTE, briefView } from "../brief-model.ts";
import { PROMISE_OFFLINE_WHY, PROMISE_WORKING_WHY, promiseDoneLabel } from "../promise-actions-model.ts";
import type { TodayGroup, TodayLine } from "../today-model.ts";
import { TODAY_GROUP_HIDE, TODAY_GROUP_SHOW } from "../today-model.ts";
import type { TodayFactoryRow } from "../today-factory-model.ts";
import type { ToRead, WeekDay } from "../today-needs-model.ts";
import { WEEK_TITLE } from "../today-needs-model.ts";
import { CHAT_COMPOSER_HINT } from "../chat-composer-model.ts";
import { Card, SectionHeader, Tag, cx } from "../ui.tsx";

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

const BLOCK = "flex min-h-tap min-w-0 flex-1 flex-col gap-1 p-4 text-left lg:p-5";
const OVERDUE = "Overdue.";
/** Under what needs the owner: when a promise is due, or how much a job asks for and by when. */
function needDetail(line: TodayLine): string {
  if (line.figure) return [`Asks for ${line.figure}`, line.detail].filter(Boolean).join(". ") + ".";
  return [line.overdue ? OVERDUE : null, line.detail ?? null].filter(Boolean).join(" ");
}
const BLOCK_TITLE = "line-clamp-3 break-words text-lg lg:text-xl";

/** One thing that needs the owner. A promise is theirs, so it is on the marker's yellow; what AGNTI asks or made is outlined. */
export function NeedBlock({ line, onOpen, onDone, busy, offline }: {
  line: TodayLine; onOpen: () => void; onDone?: () => void; busy?: boolean; offline?: boolean;
}) {
  const promise = line.promiseId !== undefined;
  const off = Boolean(offline || busy);
  const why = offline ? PROMISE_OFFLINE_WHY : busy ? PROMISE_WORKING_WHY : undefined;
  return (
    <li className={cx("flex min-w-0 items-stretch overflow-hidden rounded-card", "bg-mark text-mark-text")}>
      <button type="button" onClick={onOpen}
        className={cx("min-h-tap", BLOCK, "transition-colors duration-fast ease-out focus-visible:-outline-offset-4", "hover:bg-mark-pressed active:bg-mark-pressed")}>
        <span className={BLOCK_TITLE}>{line.title}</span>
        <span className="break-words text-md">{needDetail(line)}</span>
      </button>
      {promise && (
        <button type="button" aria-label={promiseDoneLabel(line.title)} title={off ? why : "Done"}
          disabled={off && !why} aria-disabled={off && why ? true : undefined} onClick={off ? undefined : onDone}
          className="flex min-h-tap w-14 shrink-0 items-center justify-center transition-colors duration-fast ease-out hover:bg-mark-pressed active:bg-mark-pressed focus-visible:-outline-offset-4 aria-disabled:cursor-not-allowed">
          <span className="flex size-8 items-center justify-center rounded-pill border-2 border-mark-text">
            <Check aria-hidden className="size-4" strokeWidth={2.5} />
          </span>
        </button>
      )}
    </li>
  );
}

/** Something AGNTI finished that has not been looked at. */
export function ReadBlock({ item, onOpen }: { item: ToRead; onOpen: () => void }) {
  return (
    <li className="flex min-w-0 overflow-hidden rounded-card border-2 border-text">
      <button type="button" onClick={onOpen}
        className={cx("min-h-tap", BLOCK, "transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-4")}>
        <span className={BLOCK_TITLE}>{item.title}</span>
        <span className="break-words text-md text-text-secondary">{item.detail}</span>
      </button>
    </li>
  );
}

/** Seven days side by side, on a desk. */
export function WeekStrip({ days, onOpen }: { days: readonly WeekDay[]; onOpen: (id: number) => void }) {
  return (
    <section aria-label={WEEK_TITLE}>
      <ol className="grid grid-cols-7 gap-3">
        {days.map((d) => (
          <li key={d.key} className={cx("flex min-w-0 flex-col gap-1 border-t-2 pt-3", d.today ? "border-text" : "border-border")}>
            <span className={cx("text-sm", d.today ? "font-bold text-text" : "font-medium text-text-tertiary")}>{d.day}</span>
            {d.items.map((item) => (
              <button key={item.id} type="button" onClick={() => onOpen(item.id)}
                className={cx("min-h-tap rounded-card text-left text-sm font-medium transition-colors duration-fast ease-out focus-visible:-outline-offset-2",
                  d.today ? "bg-mark px-2 py-2 text-mark-text hover:bg-mark-pressed active:bg-mark-pressed" : "-mx-2 px-2 py-1 hover:bg-surface-hover active:bg-surface-selected")}>
                <span className="line-clamp-3 break-words">{item.title}</span>
              </button>
            ))}
            {d.more > 0 && <span className="text-sm text-text-tertiary">and {d.more} more</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The way into Chat from Today: it stands where Chat's own box stands. */
export function AskBar({ onAsk }: { onAsk: () => void }) {
  return (
    <div className="ask-bar mt-auto">
      <button type="button" onClick={onAsk}
        className="flex min-h-tap w-full items-center justify-between gap-3 rounded-pill bg-field py-1.5 pl-6 pr-2 text-left text-md text-text-tertiary transition-colors duration-fast ease-out hover:bg-surface-selected active:bg-surface-selected">
        {CHAT_COMPOSER_HINT}
        <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-pill bg-action text-action-text"><ArrowUp className="size-5" strokeWidth={2.25} /></span>
      </button>
    </div>
  );
}
