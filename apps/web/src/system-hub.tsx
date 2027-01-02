// The ways round System: on a desk its pages stand beside the one that is open, and on a phone at the top of the first.
import type { ReactNode } from "react";
import { BrainCircuit, ChevronLeft, Cpu, House, Mail, NotebookText, SlidersHorizontal } from "lucide-react";
import { Button, cx } from "./ui.tsx";
import { SYSTEM_ATTENTION_WORDS, SYSTEM_BACK_LABEL, SYSTEM_PAGES, SYSTEM_SECTION_TITLES } from "./system-hub-model.ts";
import type { SystemDoorKey, SystemSection } from "./system-hub-model.ts";

const DOT = <span aria-hidden className="size-2 shrink-0 rounded-pill bg-attention" />;
const PAGE_ICON: Record<SystemDoorKey, typeof House> = { ais: BrainCircuit, accounts: Mail, notes: NotebookText, settings: SlidersHorizontal, workers: Cpu };

/** The pages, as large buttons on a phone. */
export function SystemPages({ workers, attention, onOpen }: { workers: boolean; attention: ReadonlySet<SystemSection>; onOpen: (section: SystemSection) => void }) {
  return (
    <nav aria-label="Parts of System" className="grid grid-cols-2 gap-2 lg:hidden">
      {[...SYSTEM_PAGES, ...(workers ? ["workers" as const] : [])].map((key) => {
        const Icon = PAGE_ICON[key];
        return (
          <button key={key} type="button" onClick={() => onOpen(key)}
            className="btn flex min-h-20 flex-col items-start justify-between gap-3 rounded-card border border-border bg-surface p-3 text-left text-md font-medium text-text transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected min-h-tap">
            <span className="flex w-full items-center justify-between"><Icon aria-hidden className="size-5 text-text-secondary" strokeWidth={1.75} />{attention.has(key) && DOT}</span>
            <span className="break-words">{SYSTEM_SECTION_TITLES[key]}{attention.has(key) && <span className="sr-only">. {SYSTEM_ATTENTION_WORDS}</span>}</span>
          </button>
        );
      })}
    </nav>
  );
}

/** On a desk every part of System stays one press away, beside the part that is open. */
export function SystemNav({ section, attention, workers, onOpen }: { section: SystemSection; attention: ReadonlySet<SystemSection>; workers: boolean; onOpen: (section: SystemSection) => void }) {
  const rows = [{ key: "overview" as SystemSection, title: "Overview", Icon: House }, ...[...SYSTEM_PAGES, ...(workers ? ["workers" as const] : [])].map((key) => ({ key: key as SystemSection, title: SYSTEM_SECTION_TITLES[key], Icon: PAGE_ICON[key] }))];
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
  return <div className="flex min-w-0 flex-col gap-10">{children}</div>;
}
