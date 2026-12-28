// T46-05: the calm "How this is put together" section on the System screen.
import { ChevronDown } from "lucide-react";
import { SectionHeader, cx } from "./ui.tsx";
import { SYSTEM_PARTS_TITLE } from "./system-parts-model.ts";
import type { SystemPartRow } from "./system-parts-model.ts";

const TONE_DOT: Record<SystemPartRow["tone"], string> = {
  good: "bg-ok-dot",
  attention: "bg-attention",
  off: "bg-text-tertiary",
  unknown: "bg-text-disabled",
};

const TONE_WORDS: Record<SystemPartRow["tone"], string> = {
  good: "Good",
  attention: "Needs attention",
  off: "Off",
  unknown: "Not known",
};

export function SystemParts({ parts }: { parts: readonly SystemPartRow[] }) {
  if (parts.length === 0) return null;
  return (
    <section className="flex flex-col">
      <SectionHeader title={SYSTEM_PARTS_TITLE} />
      <ul className="overflow-hidden rounded-card border border-border bg-surface">
        {parts.map((row) => (
          <li key={row.key} className="border-t border-border first:border-t-0">
            <details>
              <summary className="flex min-h-tap cursor-pointer list-none items-start gap-3 rounded-card px-4 py-3 transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
                <span aria-hidden
                  className={cx("mt-2 size-2 shrink-0 rounded-pill", TONE_DOT[row.tone])} />
                <span className="sr-only">{TONE_WORDS[row.tone]}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="min-w-0 break-words text-md font-medium text-text">{row.role}</span>
                    <span className="shrink-0 text-sm text-text-secondary">{row.stateWords}</span>
                  </span>
                  <span className="block break-words text-sm text-text-secondary">{row.line}</span>
                </span>
                <ChevronDown aria-hidden className="mt-1 size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
              </summary>
              <div className="flex flex-col gap-2 border-t border-border px-4 py-3 text-sm text-text-secondary">
                <p className="break-words">
                  <span className="font-medium text-text">Built on: </span>{row.builtOn}
                </p>
                <p className="break-words">
                  <span className="font-medium text-text">AGNTI adds: </span>{row.adds}
                </p>
              </div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
