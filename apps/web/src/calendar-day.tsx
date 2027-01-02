// The day on Today: what is on now, what is next, and the rest in order. What is over folds away, so the next thing is on top.
// Design: time stands in a column of its own, so a glance down the page reads the day. No yellow: a meeting is not a promise.
import { useEffect, useState } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import { openAddress } from "./address.ts";
import { CALENDAR_PATH, DAY_TITLE, TWO_WEEKS, allDayWords, clockWords, daysFrom, eventWords, oldWords, placesOf, shortTitle } from "./calendar-model.ts";
import type { CalendarDay, DayEvent, DaysView, Place } from "./calendar-model.ts";
import { EventSheet } from "./event-sheet.tsx";
import type { OpenEvent } from "./event-sheet.tsx";
import { frontPanel } from "./panel-room.ts";
import { systemSectionHref } from "./system-hub-model.ts";
import { Button, SectionHeader, cx } from "./ui.tsx";

/** The time now, looked at often enough that "in 5 minutes" is true. A given one stays as it is. */
export function useNow(given?: Date): Date {
  const [now, setNow] = useState(() => given ?? new Date());
  useEffect(() => {
    if (given !== undefined) { setNow(given); return; }
    const look = (): void => setNow(new Date());
    const timer = setInterval(look, 20_000);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, [given]);
  return now;
}

/**
 * The way into a meeting, with the host it leads to in plain sight. An address AGNTI does not know as a meeting is no "Join": it
 * is written out whole, because a well-known host can lead on to another. It opens in another tab, as every address outside does.
 */
export function EventLink({ link, near }: { link: NonNullable<DayEvent["link"]>; near: boolean }) {
  return (
    <a href={link.url} target="_blank" rel="noopener noreferrer" className={cx(
      "mt-1 inline-flex min-h-tap max-w-full items-center gap-2 text-sm font-medium transition-colors duration-fast ease-out focus-visible:-outline-offset-2",
      near && link.join ? "my-2 rounded-control bg-action px-4 py-1 text-action-text hover:bg-action-hover active:bg-action-pressed" : "text-link underline underline-offset-2 hover:text-text active:text-text-secondary",
    )}>
      <span className={cx("min-w-0", link.join ? "break-words" : "break-all")}>{link.join ? "Join at " : "Open "}<bdi>{link.join ? link.host : link.url}</bdi></span>
      <ExternalLink aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
    </a>
  );
}

/** One event. The words open it, and the way in stands under them. */
function EventRow({ event, place, now, from, link, selected, onOpen }: { event: DayEvent; place: Place; now: number; /** The calendar it is in, when there are more than one. */ from?: string; link: boolean; selected: boolean; onOpen?: () => void }) {
  const over = place === "over";
  const words = eventWords(event, place, now);
  return (
    <li className="flex flex-col border-t border-border first:border-t-0">
      <button type="button" onClick={onOpen} disabled={onOpen === undefined} aria-current={selected || undefined}
        className={cx("-ml-4 flex min-h-tap min-w-0 gap-4 rounded-control py-3 pl-4 pr-2 text-left transition-colors duration-fast ease-out enabled:hover:bg-surface-hover enabled:active:bg-surface-selected focus-visible:-outline-offset-2", selected && "bg-surface-selected")}>
      <span className={cx("w-12 shrink-0 tabular text-md", over ? "text-text-tertiary" : place === "later" ? "text-text" : "font-semibold text-text")}>{event.from ?? "00:00"}</span>
      <span className="block min-w-0 flex-1">
        <span className="flex items-baseline gap-3">
          <span className={cx("min-w-0 flex-1 break-words", place === "on" || place === "next" ? "text-lg" : "text-md", over ? "text-text-tertiary" : "text-text")}>{event.title}{over && <span className="sr-only">, over</span>}</span>
          {from !== undefined && <span className="max-w-24 shrink-0 truncate text-sm text-text-tertiary">{from}</span>}
        </span>
        {words !== "" && <span className={cx("block break-words text-sm", over ? "text-text-tertiary" : place === "on" ? "font-medium text-text" : "text-text-secondary")}>{words}</span>}
        {event.place !== "" && !over && <span className="block break-words text-sm text-text-secondary">{event.place}</span>}
      </span>
      </button>
      {event.link !== null && link && !over && <div className="-mt-3 min-w-0 pb-3 pl-16"><EventLink link={event.link} near={place === "on" || place === "next"} /></div>}
    </li>
  );
}

/** One day's events: what takes the whole day in one line, and the rest by time. `fold` puts what is over behind a button. */
export function DayEvents({ day, now, today = false, fold = false, links = true, names, none, opened, onOpen }: {
  day: CalendarDay; now: number; today?: boolean; fold?: boolean; /** Whether the ways into its meetings are shown. */ links?: boolean; names?: ReadonlyMap<string, string>; none: string;
  opened: OpenEvent | null; onOpen: (event: DayEvent) => void;
}) {
  const [open, setOpen] = useState(false);
  const all = allDayWords(day), days = day.events.filter((e) => e.allDay);
  const isOpen = (e: DayEvent): boolean => opened !== null && opened.date === day.date && opened.event.id === e.id;
  // What was kept on this device by an earlier version of the app has no name to open it by.
  const opens = (e: DayEvent): (() => void) | undefined => (e.id === "" ? undefined : () => onOpen(e));
  const timed = day.events.filter((e) => !e.allDay);
  const places = today ? placesOf(timed, now) : timed.map((): Place => "later");
  const over = places.filter((p) => p === "over").length;
  const folded = fold && over > 0 && !open;
  const rows = timed.map((event, i) => ({ event, place: places[i]!, i })).filter((r) => !folded || r.place !== "over");
  return (
    <div className="min-w-0">
      {all !== "" && (
        <div className="flex min-w-0 items-baseline gap-4 pb-1 text-md text-text-secondary">
          <span className="w-12 shrink-0 whitespace-nowrap text-sm text-text">All day</span>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-5">
          {days.map((e, i) => (
            <button key={i} type="button" onClick={opens(e)} disabled={e.id === ""} aria-current={isOpen(e) || undefined}
              className={cx("inline-flex -mx-1 min-h-tap min-w-0 max-w-full items-center rounded-control px-1 text-left transition-colors duration-fast ease-out enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected focus-visible:-outline-offset-2", isOpen(e) && "bg-surface-selected")}>
              <span className="min-w-0 break-words">{shortTitle(e.title)}</span>
            </button>
          ))}
          {day.more.allDay > 0 && <span>and {day.more.allDay} more</span>}
          </div>
        </div>
      )}
      {fold && over > 0 && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
          className="-ml-4 flex min-h-tap w-full items-center gap-2 rounded-control px-4 text-left text-sm font-medium text-text-secondary transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
          {over} earlier today
          <ChevronDown aria-hidden className={cx("size-4 shrink-0 text-text-tertiary", open && "rotate-180")} strokeWidth={1.75} />
        </button>
      )}
      {rows.length > 0 && (
        <ul>{rows.map(({ event, place, i }) => <EventRow key={i} event={event} place={place} now={now} link={links} selected={isOpen(event)} onOpen={opens(event)} from={names === undefined || names.size < 2 ? undefined : event.calendars.map((c) => names.get(c)).filter((n) => n !== undefined).join(", ")} />)}</ul>
      )}
      {day.more.timed > 0 && <p className="border-t border-border py-3 text-md text-text-secondary">and {day.more.timed} more</p>}
      {timed.length === 0 && all === "" && <p className="py-2 text-md text-text-secondary">{none}</p>}
      {folded && rows.length === 0 && day.more.timed === 0 && <p className="py-2 text-md text-text-secondary">Nothing more today.</p>}
    </div>
  );
}

/** Why what is shown may be old, or by another clock. */
export function CalendarNotes({ view, now }: { view: DaysView; now: Date }) {
  const old = oldWords(view, now), clock = clockWords(view.offset, now);
  if (old === null && clock === null) return null;
  return (
    <div className="flex flex-col items-start gap-1 text-sm text-text-secondary">
      {clock !== null && <p>{clock}</p>}
      {old !== null && <p role="status" className="break-words">{old} <button type="button" onClick={() => openAddress(systemSectionHref("accounts"))} className="inline-flex min-h-tap items-center font-medium text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary">See why</button></p>}
    </div>
  );
}

export function DaySection({ view, now: given }: { view: DaysView; now?: Date }) {
  const now = useNow(given);
  const { today: there, days: [today, tomorrow], evening } = daysFrom(view, now);
  const [opened, setOpened] = useState<OpenEvent | null>(null);
  const open = (day: CalendarDay) => (event: DayEvent): void => { setOpened({ event, date: day.date, today: there }); frontPanel(event.title); };
  // Fetched now, so that it opens later on a phone that is out of reach.
  useEffect(() => { void import("./calendar-page.tsx").catch(() => { /* fetched again when it is opened */ }); }, []);
  if (view.calendars.length === 0 || today === undefined) return null;
  return (
    <section aria-label={DAY_TITLE} className="min-w-0 max-w-reading">
      <SectionHeader title={DAY_TITLE} />
      <DayEvents day={today} now={now.getTime()} today fold none="Nothing in your calendar today." opened={opened} onOpen={open(today)} />
      {evening && tomorrow !== undefined && (
        <div className="mt-6"><SectionHeader title="Tomorrow" /><DayEvents day={tomorrow} now={now.getTime()} none="Nothing in your calendar tomorrow." opened={opened} onOpen={open(tomorrow)} /></div>
      )}
      <CalendarNotes view={view} now={now} />
      <div className="-ml-5 mt-1 lg:-ml-4"><Button look="quiet" onClick={() => openAddress(CALENDAR_PATH)}>{TWO_WEEKS}</Button></div>
      <EventSheet open={opened} now={now.getTime()} onClose={() => setOpened(null)} />
    </section>
  );
}
