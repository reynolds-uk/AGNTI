// The System hub: what needs a look, then the doors to the detail, and the frame a detail page sits in.
import type { ReactNode } from "react";
import { Activity, Bot, Boxes, BrainCircuit, CalendarDays, ChevronLeft, ChevronRight, Cpu, House, ListChecks, Mail, SlidersHorizontal } from "lucide-react";
import { Button, ListGroup, ListRow, SectionHeader, cx } from "./ui.tsx";
import {
  SYSTEM_ATTENTION_WORDS,
  SYSTEM_BACK_LABEL,
  SYSTEM_DOORS_TITLE,
  SYSTEM_NEEDS_TITLE,
  SYSTEM_SECTION_TITLES,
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

const NAV_ORDER: readonly SystemHubDoorKey[] = ["ais", "calendars", "mail", "settings", "health", "workers", "parts", "apps", "setup"];

/** On a desk every part of System stays one press away, beside the part that is open. */
export function SystemNav({ section, attention, hidden, onOpen }: {
  section: SystemSection; attention: ReadonlySet<SystemSection>; hidden: ReadonlySet<SystemSection>; onOpen: (section: SystemSection) => void;
}) {
  const rows = [{ key: "overview" as const, title: "Overview", Icon: House }, ...NAV_ORDER.filter((key) => !hidden.has(key)).map((key) => ({ key, title: SYSTEM_SECTION_TITLES[key], Icon: DOOR_ICON[key] }))];
  return (
    <nav aria-label="Parts of System" className="sticky top-top-bar w-56 shrink-0 self-start pl-6 pt-3">
      <ul className="flex flex-col gap-0.5">
        {rows.map(({ key, title, Icon }) => (
          <li key={key}>
            <button type="button" onClick={() => onOpen(key)} aria-current={section === key ? "page" : undefined}
              className={cx("btn flex min-h-tap w-full pointer-fine:min-h-9 items-center gap-2.5 rounded-control px-3 py-1.5 text-left text-sm transition-colors duration-fast ease-out",
                section === key ? "bg-surface-selected font-medium text-text" : "text-text-secondary hover:bg-surface-hover hover:text-text active:bg-surface-selected")}>
              <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
              <span className="min-w-0 flex-1 break-words">{title}</span>
              {attention.has(key) && <>{DOT}<span className="sr-only">{SYSTEM_ATTENTION_WORDS}</span></>}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The way back to System, above the title of one of its pages. */
export function SystemBack({ onBack }: { onBack: () => void }) {
  return <div className="-ml-4 -mt-2 flex"><Button look="quiet" icon={ChevronLeft} onClick={onBack}>{SYSTEM_BACK_LABEL}</Button></div>;
}

export function SystemSectionView({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-6">{children}</div>;
}
