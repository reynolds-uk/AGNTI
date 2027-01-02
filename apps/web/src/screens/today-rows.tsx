// Today's rows: each promise group or activity row the Today screen draws.
import { ArrowUp, Check, ChevronDown, ChevronRight } from "lucide-react";
import type { ActivityRow } from "../activity-model.ts";
import type { Brief } from "../brief-model.ts";
import { BRIEF_STALE_NOTE, briefView } from "../brief-model.ts";
import { PROMISE_OFFLINE_WHY, PROMISE_WORKING_WHY, promiseDoneLabel } from "../promise-actions-model.ts";
import type { TodayGroup, TodayLine } from "../today-model.ts";
import { TODAY_GROUP_HIDE, TODAY_GROUP_SHOW } from "../today-model.ts";
import type { TodayFactoryRow } from "../today-factory-model.ts";
import type { ToRead, WeekDay } from "../today-needs-model.ts";
import { READ_TITLE, WEEK_TITLE } from "../today-needs-model.ts";
import { CHAT_COMPOSER_HINT } from "../chat-composer-model.ts";
import { Card, ListGroup, SectionHeader, Tag, cx } from "../ui.tsx";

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
          <span className="line-clamp-2 break-words text-md text-text">{row.title}</span>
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
        <span className="shrink-0 text-danger">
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
        <span className="line-clamp-2 break-words text-md text-text">{line.title}</span>
        {(line.detail || line.overdue || isNew) && detail}
      </span>
      {line.figure && (
        <span className="ml-auto shrink-0 text-right tabular text-md text-text">{line.figure}</span>
      )}
    </>
  );
  const openClass = cx(
    "relative flex min-w-0 flex-1 items-center gap-3 py-3 pr-4 text-left", line.promiseId === undefined ? "pl-4" : "pl-0",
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
      <div className="flex min-h-tap items-stretch rounded-control transition-colors duration-fast ease-out hover:bg-surface-hover">
        <button type="button"
          aria-label={promiseDoneLabel(line.title)}
          disabled={off && !why}
          aria-disabled={off && why ? true : undefined}
          title={off ? why : undefined}
          onClick={off ? undefined : onDone}
          className={cx(
            "group flex min-h-tap w-12 shrink-0 items-start pl-4 pt-3",
            "focus-visible:-outline-offset-2 disabled:text-text-disabled aria-disabled:text-text-disabled",
            "disabled:cursor-not-allowed aria-disabled:cursor-not-allowed",
          )}>
          <span className="flex size-5 items-center justify-center rounded-pill border border-border-control text-transparent transition-colors duration-fast ease-out group-hover:border-text group-hover:text-text group-active:bg-surface-selected">
            <Check aria-hidden className="size-3" strokeWidth={2.5} />
          </span>
        </button>
        {openButton}
      </div>
    </li>
  );
}

export function PromiseGroupHeader({ group, more, open, onToggle }: {
  group: TodayGroup;
  /** How many there are beside the ones it lists. */
  more: number;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <h2 className="-ml-3 flex">
      <button type="button" aria-expanded={open} onClick={onToggle}
        className={cx("btn inline-flex min-h-tap items-center gap-2 rounded-control px-3 text-md font-semibold text-text lg:min-h-10",
          "transition-colors duration-fast ease-out",
          "enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected",
          "focus-visible:-outline-offset-2")}>
        {group.title}
        <span className="tabular font-normal text-text-tertiary">{group.lines.length + more}</span>
        <span className="sr-only">{open ? TODAY_GROUP_HIDE : TODAY_GROUP_SHOW}</span>
        <ChevronDown aria-hidden className={cx("size-4 text-text-tertiary transition-transform duration-fast", open && "rotate-180")} strokeWidth={1.75} />
      </button>
    </h2>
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

const OVERDUE = "Overdue.";
/** Under what needs the owner: when a promise is due, or how much a job asks for and by when. */
function needDetail(line: TodayLine): string {
  if (line.figure) return [`Asks for ${line.figure}`, line.detail].filter(Boolean).join(". ") + ".";
  return [line.overdue ? OVERDUE : null, line.detail ?? null].filter(Boolean).join(" ");
}
/** One thing that needs the owner: its words under the marker, and a ring to tick when it is a promise. */
export function NeedBlock({ line, onOpen, onDone, busy, offline }: {
  line: TodayLine; onOpen: () => void; onDone?: () => void; busy?: boolean; offline?: boolean;
}) {
  const promise = line.promiseId !== undefined;
  const off = Boolean(offline || busy);
  const why = offline ? PROMISE_OFFLINE_WHY : busy ? PROMISE_WORKING_WHY : undefined;
  return (
    <li className="list-row flex min-w-0 items-stretch rounded-control transition-colors duration-fast ease-out hover:bg-surface-hover">
      {promise && (
        <button type="button" aria-label={promiseDoneLabel(line.title)} title={off ? why : "Done"}
          disabled={off && !why} aria-disabled={off && why ? true : undefined} onClick={off ? undefined : onDone}
          className="group flex min-h-tap w-12 shrink-0 items-start pl-4 pt-3.5 focus-visible:-outline-offset-4 aria-disabled:cursor-not-allowed">
          <span className="flex size-5 items-center justify-center rounded-pill border border-border-control text-transparent transition-colors duration-fast ease-out group-hover:border-text group-hover:text-text group-active:bg-surface-selected">
            <Check aria-hidden className="size-3" strokeWidth={2.5} />
          </span>
        </button>
      )}
      <button type="button" onClick={onOpen}
        className={cx("flex min-h-tap min-w-0 flex-1 flex-col gap-1 py-3 pr-4 text-left focus-visible:-outline-offset-4", promise ? "pl-0" : "pl-4")}>
        <span className="line-clamp-3 break-words text-lg"><span className="marked-line">{line.title}</span></span>
        <span className="break-words text-sm text-text-secondary">{needDetail(line)}</span>
      </button>
    </li>
  );
}

/** What AGNTI finished and nobody has read. It can wait for the next meeting, so it is a quiet list. */
export function ReadSection({ items, onOpen }: { items: readonly ToRead[]; onOpen: (address: string) => void }) {
  return (
    <section aria-label={READ_TITLE} className="min-w-0 max-w-reading">
      <SectionHeader title={READ_TITLE} />
      <ListGroup label={READ_TITLE}>
        {items.map((item) => (
          <li key={item.key} className="list-row">
            <button type="button" onClick={() => onOpen(item.opens)}
              className="relative flex min-h-tap w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 break-words text-md font-semibold text-text">{item.title}</span>
                <span className="mt-0.5 block break-words text-sm text-text-secondary">{item.detail}</span>
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
            </button>
          </li>
        ))}
      </ListGroup>
    </section>
  );
}

/** Seven days side by side, on a desk. */
export function WeekStrip({ days, onOpen }: { days: readonly WeekDay[]; onOpen: (id: number) => void }) {
  return (
    <section aria-label={WEEK_TITLE}>
      <ol className="grid grid-cols-7 gap-3">
        {days.map((d) => (
          <li key={d.key} className={cx("flex min-w-0 flex-col gap-1 border-t pt-3", d.today ? "border-text" : "border-border")}>
            <span className={cx("text-sm", d.today ? "font-semibold text-text" : "font-medium text-text-tertiary")}>{d.day}</span>
            {d.above > 0 && <span className="text-sm text-text-tertiary">{d.above} above</span>}
            {d.items.map((item) => (
              <button key={item.id} type="button" onClick={() => onOpen(item.id)}
                className="-mx-2 min-h-tap rounded-card px-2 py-1 text-left text-sm font-medium transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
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
    <div className="ask-bar mt-auto w-full max-w-content">
      <button type="button" onClick={onAsk}
        className="flex min-h-tap w-full items-center justify-between gap-3 rounded-control bg-field py-1.5 pl-6 pr-2 text-left text-md text-text-tertiary transition-colors duration-fast ease-out hover:bg-surface-selected active:bg-surface-selected">
        {CHAT_COMPOSER_HINT}
        <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-control bg-action text-action-text"><ArrowUp className="size-5" strokeWidth={2.25} /></span>
      </button>
    </div>
  );
}
