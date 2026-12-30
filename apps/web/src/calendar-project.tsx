// What is in the calendar for one project: the next events that name it. Read afresh each time and written by no AI, so it is
// right when a meeting is moved, and gone when the calendar is taken away.
import { useEffect, useState } from "react";
import { api } from "./api.ts";
import { whenWords } from "./calendar-model.ts";
import type { DayEvent } from "./calendar-model.ts";
import { EventSheet } from "./event-sheet.tsx";
import type { OpenEvent } from "./event-sheet.tsx";
import { frontPanel } from "./panel-room.ts";
import { ListGroup, ListRow, SectionHeader } from "./ui.tsx";

const DAYS_ON = 60;
const MOST = 4;
const TITLE = "In your calendar";

export function ProjectCalendar({ projectId, name }: { projectId: number; name: string }) {
  const [next, setNext] = useState<{ when: string; date: string; today: string; event: DayEvent }[]>([]);
  const [opened, setOpened] = useState<OpenEvent | null>(null);
  useEffect(() => {
    let live = true;
    void api.calendarDays(DAYS_ON, projectId).then((view) => {
      if (!live) return;
      // One that goes on for days is said once, on its first.
      setNext(view.days.flatMap((d, i) => d.events.filter((e) => !(e.end !== null && e.end <= Date.now()) && !view.days[i - 1]?.events.some((p) => p.title === e.title && p.start === e.start)).map((event) => ({ when: whenWords(d.date, view.today, event), date: d.date, today: view.today, event }))).slice(0, MOST));
    }).catch(() => { /* The page says enough without it. */ });
    return () => { live = false; };
  }, [projectId]);
  if (next.length === 0) return null;
  return (
    <section aria-label={TITLE} className="mb-10">
      <SectionHeader title={TITLE} />
      <ListGroup label={TITLE}>
        {next.map(({ when, date, today, event }, i) => <ListRow key={i} selected={opened?.event.id === event.id && opened.date === date} onClick={() => { setOpened({ event, date, today, project: { id: projectId, name } }); frontPanel(event.title); }} title={<span className="whitespace-normal break-words">{event.title}</span>} line={<span className="break-words">{when}{event.place === "" ? "" : `, ${event.place}`}</span>} />)}
      </ListGroup>
      <EventSheet open={opened} now={Date.now()} onClose={() => setOpened(null)} />
    </section>
  );
}
