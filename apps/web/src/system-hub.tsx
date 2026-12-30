// The System hub: what needs a look, then the doors to the detail, and the frame a detail page sits in.
import type { ReactNode } from "react";
import { Activity, Bot, Boxes, BrainCircuit, CalendarDays, ChevronLeft, ChevronRight, Cpu, ListChecks, Mail, SlidersHorizontal } from "lucide-react";
import { Button, ListGroup, ListRow, SectionHeader } from "./ui.tsx";
import {
  SYSTEM_ATTENTION_WORDS,
  SYSTEM_BACK_LABEL,
  SYSTEM_DOORS_TITLE,
  SYSTEM_NEEDS_TITLE,
  systemMoreNeedsWords,
} from "./system-hub-model.ts";
import type { SystemHub, SystemHubDoorKey, SystemSection } from "./system-hub-model.ts";

const CHEVRON = <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />;
const DOT = <span aria-hidden className="size-2 shrink-0 rounded-pill bg-attention" />;

const DOOR_ICON: Record<SystemHubDoorKey, typeof ListChecks> = {
  ais: BrainCircuit,
  calendars: CalendarDays,
  mail: Mail,
  setup: ListChecks,
  settings: SlidersHorizontal,
  health: Activity,
  workers: Cpu,
  parts: Boxes,
  apps: Bot,
};

export function SystemHubView({ hub, header, onOpen }: {
  hub: SystemHub;
  header: ReactNode;
  onOpen: (section: SystemSection) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {header}
      {hub.needs.length > 0 && (
        <section className="flex min-w-0 flex-col">
          <SectionHeader title={SYSTEM_NEEDS_TITLE} count={hub.needs.length + hub.moreNeeds} />
          <ListGroup label={SYSTEM_NEEDS_TITLE}>
            {hub.needs.map((need) => (
              <ListRow key={need.key} title={need.title} line={need.line} leading={DOT} trailing={CHEVRON}
                onClick={() => onOpen(need.door)} />
            ))}
          </ListGroup>
          {hub.moreNeeds > 0 && (
            <p className="mt-2 break-words text-sm text-text-secondary">{systemMoreNeedsWords(hub.moreNeeds)}</p>
          )}
        </section>
      )}
      <section className="flex min-w-0 flex-col">
        {hub.needs.length > 0 && <SectionHeader title={SYSTEM_DOORS_TITLE} />}
        <ListGroup label={SYSTEM_DOORS_TITLE}>
          {hub.doors.map((door) => {
            const Icon = DOOR_ICON[door.key];
            return (
              <ListRow key={door.key} title={door.title} line={door.line}
                leading={<Icon aria-hidden className="size-5 shrink-0 text-text-secondary" strokeWidth={1.75} />}
                trailing={
                  <>
                    {door.attention && (
                      <>
                        {DOT}
                        <span className="sr-only">{SYSTEM_ATTENTION_WORDS}</span>
                      </>
                    )}
                    {CHEVRON}
                  </>
                }
                onClick={() => onOpen(door.key)} />
            );
          })}
        </ListGroup>
      </section>
    </div>
  );
}

/** The way back to System, above the title of one of its pages. */
export function SystemBack({ onBack }: { onBack: () => void }) {
  return <div className="-ml-4 -mt-2 flex"><Button look="quiet" icon={ChevronLeft} onClick={onBack}>{SYSTEM_BACK_LABEL}</Button></div>;
}

export function SystemSectionView({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-6">{children}</div>;
}
