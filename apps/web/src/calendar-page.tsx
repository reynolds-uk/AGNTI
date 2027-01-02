// The next two weeks, day by day. A list and not a grid: on a phone a grid has room for dots, and a list has room for words.
import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, CloudOff } from "lucide-react";
import { beginAt } from "./begin.ts";
import { ConnectAccount } from "./connect-account.tsx";
import { api } from "./api.ts";
import { openAddress } from "./address.ts";
import { CALENDARS_ADD, CALENDARS_OFFER, TWO_WEEKS, dayHeading, daysFrom, parseDays } from "./calendar-model.ts";
import type { DaysView } from "./calendar-model.ts";
import { EventSheet } from "./event-sheet.tsx";
import type { OpenEvent } from "./event-sheet.tsx";
import { useKeptPage } from "./kept-page.ts";
import { frontPanel } from "./panel-room.ts";
import { CalendarNotes, DayEvents, useNow } from "./calendar-day.tsx";
import { readLastGood } from "./last-good.ts";
import { staleWords } from "./last-good-model.ts";
import { Button, Empty, ErrorState, Page, SkeletonRows, useDesk, useOnline, useShowSkeleton } from "./ui.tsx";

const DAYS = 14;
const LOOK_MS = 60_000;

/** The days Today kept on this device, for when AGNTI can't be reached. */
function keptDays(): { view: DaysView; words: string } | null {
  const kept = readLastGood("today");
  const view = parseDays((kept?.data as { calendar?: unknown } | undefined)?.calendar);
  return kept === null || view === null || view.calendars.length === 0 ? null : { view, words: staleWords(kept.savedAt) };
}

export function CalendarPage() {
  const online = useOnline(), desk = useDesk();
  const now = useNow();
  // Days further on have no "Join": nobody needs it yet, and the list is half as long without.
  const [view, setView] = useKeptPage<DaysView>("days");
  const [opened, setOpened] = useState<OpenEvent | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [lost, setLost] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const look = (): void => { void api.calendarDays(DAYS).then((v) => { if (live.current) { setView(v); setLost(null); } }).catch((e: unknown) => { if (live.current) setLost(e instanceof Error && e.message !== "" ? e.message : "The days could not be read."); }); };
  useEffect(() => {
    if (!online) return;
    look();
    const timer = setInterval(() => { if (!document.hidden) look(); }, LOOK_MS);
    return () => clearInterval(timer);
  }, [online]);
  const skeleton = useShowSkeleton(view === null && lost === null && online);
  const kept = view === null && (!online || lost !== null) ? keptDays() : null;
  const shown = view ?? kept?.view ?? null;
  const stale = view !== null && (!online || lost !== null) ? "This may be out of date. AGNTI can't be reached now." : kept?.words ?? null;
  const { today, days } = shown === null ? { today: "", days: [] } : daysFrom(shown, now);
  const names = new Map((shown?.calendars ?? []).map((c) => [c.id, c.name]));
  return (
    <Page title={TWO_WEEKS} wide="full" over={desk ? undefined : <div className="-ml-4 -mt-2 flex"><Button look="quiet" icon={ChevronLeft} onClick={() => openAddress("/today")}>Today</Button></div>}>
      {shown === null ? (
        lost !== null ? <ErrorState title="The days could not be read" reason={lost} onRetry={look} />
          : !online ? <Empty icon={CloudOff} title="You're offline">Your calendar is shown when this device reaches AGNTI again.</Empty>
            : skeleton && <SkeletonRows rows={6} label="Loading your calendar" />
      ) : shown.calendars.length === 0 ? (
        <Empty icon={CalendarDays} title="No calendar yet" action={<Button onClick={() => setConnecting(true)}>{CALENDARS_ADD}</Button>}>{CALENDARS_OFFER}</Empty>
      ) : (
        <div className="flex flex-col gap-8">
          {stale !== null && <p role="status" className="text-md text-text-secondary">{stale}</p>}
          <CalendarNotes view={shown} now={now} />
          <div className="days">{days.map((day, i) => {
            const { name, more } = dayHeading(day.date, today);
            const empty = day.events.length === 0;
            return (
              <section key={day.date} aria-label={more === "" ? name : `${name}, ${more}`} className="min-w-0 border-t-2 border-text pt-3">
                <h2 className="flex flex-wrap items-baseline gap-x-2 text-md font-semibold text-text">
                  {name}{more !== "" && <span className="font-normal text-text-secondary">{more}</span>}
                  {empty && <span className="ml-auto font-normal text-text-tertiary">Nothing</span>}
                </h2>
                {!empty && <div className="mt-1"><DayEvents day={day} now={now.getTime()} today={day.date === today} links={i < 2} names={names} none="" opened={opened} onOpen={(event) => { setOpened({ event, date: day.date, today }); frontPanel(event.title); }} /></div>}
              </section>
            );
          })}</div>
        </div>
      )}
      <ConnectAccount open={connecting} onClose={() => { setConnecting(false); look(); }} onView={look} onAddress={() => beginAt("address")} />
      <EventSheet open={opened} now={now.getTime()} onClose={() => setOpened(null)} />
    </Page>
  );
}
