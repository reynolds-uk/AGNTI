// One event of the calendar: when, where, who, what is written in it as plain words, and the way in. Its one main button takes it to
// Chat, to be made ready for. Nothing here can answer an invitation: that is done in the calendar itself.
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Wrong } from "./ais-parts.tsx";
import { api } from "./api.ts";
import { EventLink } from "./calendar-day.tsx";
import { whenWords } from "./calendar-model.ts";
import type { DayEvent, OneEvent } from "./calendar-model.ts";
import type { ChatProject } from "./chat-store.ts";
import { timeWords } from "./dates.ts";
import { MailText } from "./mail-text.tsx";
import { Sheet } from "./overlays.tsx";
import { askToRecord } from "./record-start.ts";
import { PREPARE, prepareWords } from "./picked-model.ts";
import { askFrom } from "./picked-start.ts";
import { Button, SkeletonRows, useOnline, useShowSkeleton } from "./ui.tsx";

/** An event, the day it stands on, and what is today where AGNTI runs. */
export interface OpenEvent { event: DayEvent; date: string; today: string; /** The page of a project it was opened on. */ project?: ChatProject }

const Part = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="min-w-0"><dt className="text-sm text-text-secondary">{name}</dt><dd className="break-words text-md text-text">{children}</dd></div>
);

export function EventSheet({ open, now, onClose }: { open: OpenEvent | null; now: number; onClose: () => void }) {
  const online = useOnline();
  const [more, setMore] = useState<OneEvent | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const id = open?.event.id ?? null;
  useEffect(() => {
    setMore(null); setWrong(null);
    if (id === null || !online) return;
    let live = true;
    void api.calendarEvent(id).then((e) => { if (live) setMore(e); }).catch((e: unknown) => { if (live) setWrong(e instanceof Error && e.message !== "" ? e.message : "The event could not be read. Try again."); });
    return () => { live = false; };
  }, [id, online]);
  const skeleton = useShowSkeleton(open !== null && online && more === null && wrong === null);
  if (open === null) return <Sheet open={false} title="" onClose={onClose}>{null}</Sheet>;
  const { event, date, today, project } = open, over = event.end !== null && event.end <= now;
  const length = event.start !== null && event.end !== null && event.end > event.start ? `, for ${timeWords(event.end - event.start)}` : "";
  const why = !online ? "You are offline" : wrong !== null ? "The event could not be read" : "Reading the event";
  return (
    <Sheet open title={event.title} onClose={onClose} footer={over ? undefined : (
      <>
      <Button wide disabled={!online || more === null} why={why} onClick={() => askFrom({ kind: "event", id: event.id }, prepareWords(event, date, today), project ?? more?.project ?? null)}>{PREPARE}</Button>
      <Button wide look="secondary" disabled={!online} why="You are offline" onClick={() => { onClose(); askToRecord({ title: event.title, project: project ?? more?.project ?? undefined }); }}>Record it</Button>
      </>
    )}>
      <div className="flex flex-col gap-5">
        <dl className="flex flex-col gap-3">
          <Part name="When">{event.allDay ? `${whenWords(date, today, event)}, all day` : `${whenWords(date, today, event)}${length}`}{over && ". It is over"}</Part>
          {event.place !== "" && <Part name="Where">{event.place}</Part>}
          {more !== null && more.who.length > 0 && <Part name="Who"><bdi>{more.who.join(", ")}</bdi></Part>}
        </dl>
        {event.link !== null && !over && <div className="-mt-3"><EventLink link={event.link} near={false} /></div>}
        {wrong !== null && <Wrong words={wrong} />}
        {skeleton && <SkeletonRows rows={2} label="Loading the event" />}
        {more !== null && more.notes !== "" && <div className="border-t border-border pt-4"><MailText words={more.notes} /></div>}
        <div className="flex flex-col gap-1 border-t border-border pt-4 text-sm text-text-secondary">
          {more?.cut && <p>More is written in it than AGNTI keeps. The rest is in your calendar.</p>}
          {more !== null && more.notes === "" && !more.cut && <p>Nothing is written in it.</p>}
          {!online && <p>What is written in it is shown when this device reaches AGNTI again.</p>}
          <p>AGNTI only reads. Change it in your calendar.</p>
        </div>
      </div>
    </Sheet>
  );
}
