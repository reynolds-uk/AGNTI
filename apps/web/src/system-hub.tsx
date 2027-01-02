// The ways round System: on a desk its pages stand beside the one that is open, and on a phone at the top of the first.
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button, ListGroup, ListRow, cx } from "./ui.tsx";
import { SYSTEM_ATTENTION_WORDS, SYSTEM_BACK_LABEL, SYSTEM_PAGES, SYSTEM_SECTION_TITLES } from "./system-hub-model.ts";
import type { SystemSection } from "./system-hub-model.ts";

const DOT = <span aria-hidden className="size-2 shrink-0 rounded-pill bg-attention" />;
/** The pages, as a list on a phone. */
export function SystemPages({ workers, attention, onOpen }: { workers: boolean; attention: ReadonlySet<SystemSection>; onOpen: (section: SystemSection) => void }) {
  return (
    <nav aria-label="Parts of System" className="lg:hidden">
      <ListGroup>
        {[...SYSTEM_PAGES, ...(workers ? ["workers" as const] : [])].map((key) => (
          <ListRow key={key} title={<>{SYSTEM_SECTION_TITLES[key]}{attention.has(key) && <span className="sr-only">. {SYSTEM_ATTENTION_WORDS}</span>}</>}
            trailing={<>{attention.has(key) && DOT}<ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} /></>} onClick={() => onOpen(key)} />
        ))}
      </ListGroup>
    </nav>
  );
}

/** On a desk every part of System stays one press away, beside the part that is open. */
export function SystemNav({ section, attention, workers, onOpen }: { section: SystemSection; attention: ReadonlySet<SystemSection>; workers: boolean; onOpen: (section: SystemSection) => void }) {
  const rows = [{ key: "overview" as SystemSection, title: "Overview" }, ...[...SYSTEM_PAGES, ...(workers ? ["workers" as const] : [])].map((key) => ({ key: key as SystemSection, title: SYSTEM_SECTION_TITLES[key] }))];
  return (
    <nav aria-label="Parts of System" className="sticky top-top-bar w-56 shrink-0 self-start pl-6 pt-3">
      <ul className="flex flex-col gap-0.5">
        {rows.map(({ key, title }) => (
          <li key={key}>
            <button type="button" onClick={() => onOpen(key)} aria-current={section === key ? "page" : undefined}
              className={cx("btn flex min-h-tap w-full pointer-fine:min-h-9 items-center gap-2.5 rounded-control px-3 py-1.5 text-left text-sm transition-colors duration-fast ease-out",
                section === key ? "bg-surface-selected font-medium text-text" : "text-text-secondary hover:bg-surface-hover hover:text-text active:bg-surface-selected")}>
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
  return <div className="flex min-w-0 flex-col gap-10">{children}</div>;
}
