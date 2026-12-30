// What is in the calendar for one project: the next events that name it. Read afresh each time and written by no AI, so it is
// right when a meeting is moved, and gone when the calendar is taken away.
import { useEffect, useState } from "react";
import { api } from "./api.ts";
import { whenWords } from "./calendar-model.ts";
import type { DayEvent } from "./calendar-model.ts";
import { ListGroup, ListRow, SectionHeader } from "./ui.tsx";

const DAYS_ON = 60;
const MOST = 4;
const TITLE = "In your calendar";

export function ProjectCalendar({ projectId }: { projectId: number }) {
  const [next, setNext] = useState<{ when: string; event: DayEvent }[]>([]);
  useEffect(() => {
    let live = true;
    void api.calendarDays(DAYS_ON, projectId).then((view) => {
      if (!live) return;
      // One that goes on for days is said once, on its first.
      setNext(view.days.flatMap((d, i) => d.events.filter((e) => !(e.end !== null && e.end <= Date.now()) && !view.days[i - 1]?.events.some((p) => p.title === e.title && p.start === e.start)).map((event) => ({ when: whenWords(d.date, view.today, event), event }))).slice(0, MOST));
    }).catch(() => { /* The page says enough without it. */ });
    return () => { live = false; };
  }, [projectId]);
  if (next.length === 0) return null;
  return (
    <section aria-label={TITLE} className="mb-10">
      <SectionHeader title={TITLE} />
      <ListGroup label={TITLE}>
        {next.map(({ when, event }, i) => <ListRow key={i} title={<span className="whitespace-normal break-words">{event.title}</span>} line={<span className="break-words">{when}{event.place === "" ? "" : `, ${event.place}`}</span>} />)}
      </ListGroup>
    </section>
  );
}
