// The first page of System: every part that runs, as it stands this minute, and every one that could, each with the button that turns
// it on. What is only for a day when something is wrong, and what AGNTI is built on, is folded away under it.
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { openAddress } from "./address.ts";
import { beginWork } from "./begin.ts";
import { Button, SectionHeader, cx } from "./ui.tsx";
import { BUILT_ON_TITLE, CODE_HREF, OFF_TITLE, ON_TITLE, SECOND_LINE, SECOND_TITLE, TROUBLE_TITLE, partsApart, runningApart } from "./system-parts-model.ts";
import type { RunningRow, SystemPartRow } from "./system-parts-model.ts";

const TONE_DOT: Record<SystemPartRow["tone"], string> = { good: "bg-ok-dot", attention: "bg-attention", off: "bg-text-tertiary", unknown: "bg-text-disabled" };

const go = (href: string): void => { if (href === CODE_HREF) beginWork("code"); else openAddress(href); };

function Row({ row }: { row: RunningRow }) {
  const words = (
    <>
      <span aria-hidden className={cx("mt-2 size-2 shrink-0 rounded-pill", TONE_DOT[row.tone])} />
      <span className="min-w-0 flex-1">
        <span className="block break-words text-md font-medium text-text">{row.title}<span className="sr-only">. {row.words}</span></span>
        <span className="block break-words text-sm text-text-secondary">{row.line}</span>
      </span>
    </>
  );
  const { href } = row;
  if (href === null) return <li className="list-row flex items-start gap-3 px-4 py-3">{words}</li>;
  if (row.next === null) return (
    <li className="list-row">
      <button type="button" onClick={() => go(href)} className="flex min-h-tap w-full items-start gap-3 px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
        {words}<ChevronRight aria-hidden className="mt-1 size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
      </button>
    </li>
  );
  return (
    <li className="list-row flex items-center gap-3 px-4 py-3">
      <div className="flex min-w-0 flex-1 items-start gap-3">{words}</div>
      <Button look="secondary" onClick={() => go(href)}>{row.next}<span className="sr-only">: {row.title}</span></Button>
    </li>
  );
}

function Group({ title, rows }: { title: string; rows: readonly RunningRow[] }) {
  return rows.length === 0 ? null : <section aria-label={title} className="flex min-w-0 flex-col"><SectionHeader title={title} /><ul className="list-group min-w-0">{rows.map((r) => <Row key={r.key} row={r} />)}</ul></section>;
}

function Built({ parts }: { parts: readonly SystemPartRow[] }) {
  return (
    <dl className="flex max-w-reading flex-col gap-5 pb-2">
      {parts.map((p) => <div key={p.key}><dt className="text-md font-medium text-text">{p.role}</dt><dd className="mt-0.5 break-words text-sm text-text-secondary">{p.builtOn}</dd><dd className="mt-1 break-words text-sm text-text-secondary"><span className="font-medium text-text">AGNTI adds: </span>{p.adds}</dd></div>)}
    </dl>
  );
}

export function Fold({ title, children, open = false }: { title: string; children: ReactNode; /** Opened by the address, for what is inside it. */ open?: boolean }) {
  const [shown, setShown] = useState(open);
  useEffect(() => { if (open) setShown(true); }, [open]);
  return (
    <details className="group" open={shown} onToggle={(e) => setShown(e.currentTarget.open)}>
      <summary className="flex min-h-tap cursor-pointer list-none items-center gap-2 rounded-control text-md font-medium text-text [&::-webkit-details-marker]:hidden">
        {title}<ChevronDown aria-hidden className="size-4 shrink-0 text-text-tertiary transition-transform duration-fast ease-out group-open:rotate-180" strokeWidth={1.75} />
      </summary>
      {children}
    </details>
  );
}

export function SystemParts({ parts, running, help }: { parts: readonly SystemPartRow[]; running: readonly RunningRow[]; /** For a day when something is wrong. */ help: ReactNode }) {
  const { here, second } = partsApart(parts), { trouble, on, off } = runningApart(running);
  return (
    <div className="flex flex-col gap-10">
      <Group title={TROUBLE_TITLE} rows={trouble} />
      <Group title={OFF_TITLE} rows={off} />
      <Group title={ON_TITLE} rows={on} />
      <div className="flex flex-col">
        <Fold title="When something is wrong">{help}</Fold>
        {here.length > 0 && <Fold title={BUILT_ON_TITLE}><Built parts={here} /></Fold>}
        {second.length > 0 && <Fold title={SECOND_TITLE}><p className="mb-5 max-w-reading break-words text-md text-text-secondary">{SECOND_LINE}</p><Built parts={second} /></Fold>}
      </div>
    </div>
  );
}
