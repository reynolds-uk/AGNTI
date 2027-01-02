// The small pieces the AIs screen, its sheets and Chat share: an AI's mark, its state, one choice in a list, and what was tried.
import { Fragment, useState } from "react";
import type { ReactNode } from "react";
import { Check, ChevronRight, CircleAlert, Cpu, ExternalLink } from "lucide-react";
import type { Ai, AiTried } from "./ais-api.ts";
import { aiState, markLetters, triedWords } from "./ais-model.ts";
import type { AiTone } from "./ais-model.ts";
import { clock, recentDay } from "./dates.ts";
import { systemSectionHref } from "./system-hub-model.ts";
import { useCopyButton } from "./copy.ts";
import { Button, Ring, cx } from "./ui.tsx";

/** A link in words. `out` opens the company's own page in another tab. */
export function TextLink({ href, out, children }: { href: string; out?: boolean; children: ReactNode }) {
  return (
    <a href={href} target={out ? "_blank" : undefined} rel={out ? "noreferrer" : undefined}
      className="inline-flex min-h-tap items-center gap-2 self-start text-md font-medium text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2 lg:min-h-9 lg:text-sm">
      {children}{out && <ExternalLink aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />}
    </a>
  );
}

/** Words that send somebody to Your AIs, with the way there in them. */
export function AisWords({ words }: { words: string }) {
  const [before, ...after] = words.split("Your AIs");
  return (
    <>{before}{after.map((w, i) => (
      <Fragment key={i}><a href={systemSectionHref("ais")} className="-my-3 inline-flex min-h-tap items-center rounded-control font-medium underline underline-offset-2">Your AIs</a>{w}</Fragment>
    ))}</>
  );
}

/** Two letters of its name, in a square. The local AI has a sign of its own: it is the one that stays home. */
export function AiMark({ ai }: { ai: Pick<Ai, "kind" | "name"> }) {
  return (
    <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-control border border-border bg-canvas text-sm font-semibold text-text">
      {ai.kind === "local" ? <Cpu className="size-4" strokeWidth={1.75} /> : markLetters(ai.name)}
    </span>
  );
}

const DOT: Record<AiTone, string> = { good: "bg-ok-dot", attention: "bg-attention", off: "bg-text-disabled" };

export function AiStateWords({ ai, answers }: { ai: Ai; answers: boolean }) {
  const { words, tone } = aiState(ai);
  // The one thing here that is live, so it is the one thing in blue. At its limit it answers nobody.
  if (answers && !(ai.resting !== undefined && tone === "attention")) return <span className="inline-flex h-5 items-center whitespace-nowrap rounded-pill bg-accent-bg px-2 text-xs text-accent">Answers Chat</span>;
  return (
    <span className="flex items-center gap-2 whitespace-nowrap text-sm text-text-secondary">
      <span aria-hidden className={cx("size-2 shrink-0 rounded-pill", DOT[tone])} />{words}
    </span>
  );
}

/** One choice in a list where one is chosen. The whole row is the button. */
export function ChoiceRow({ on, waiting, disabled, title, line, mark, onPick }: {
  on: boolean; waiting?: boolean; disabled?: boolean; title: string; line?: ReactNode; mark?: ReactNode; onPick: () => void;
}) {
  return (
    <button type="button" role="radio" aria-checked={on} aria-busy={waiting || undefined} disabled={disabled} onClick={waiting ? undefined : onPick}
      className="flex min-h-tap w-full items-center gap-3 border-t border-border px-4 py-2 text-left transition-colors duration-fast ease-out first:border-t-0 enabled:hover:bg-surface-hover enabled:active:bg-surface-selected disabled:cursor-not-allowed focus-visible:-outline-offset-2">
      {mark}
      <span className="min-w-0 flex-1">
        <span className={cx("block break-words text-md", disabled ? "text-text-disabled" : "text-text")}>{title}</span>
        {line && <span className={cx("block break-words text-sm", disabled ? "text-text-disabled" : "text-text-secondary")}>{line}</span>}
      </span>
      <span className="flex size-5 shrink-0 items-center justify-center">
        {waiting ? <Ring /> : on && <Check aria-hidden className="size-5 text-accent" strokeWidth={2} />}
      </span>
    </button>
  );
}

export function Choices({ label, children }: { label: string; children: ReactNode }) {
  return <div role="radiogroup" aria-label={label} className="overflow-hidden rounded-card border border-border">{children}</div>;
}

export function TriedLine({ tried }: { tried: AiTried }) {
  const at = new Date(tried.at);
  const when = Number.isNaN(at.getTime()) ? "" : `${recentDay(at).replace(/^./, (c) => c.toUpperCase())}, ${clock(at)}`;
  return (
    <p className={cx("flex items-start gap-2 text-md lg:text-sm", tried.ok ? "text-text-secondary" : "text-danger")}>
      <span className="flex h-6 shrink-0 items-center lg:h-5">
        {tried.ok ? <Check aria-hidden className="size-4 text-ok" strokeWidth={2} /> : <CircleAlert aria-hidden className="size-4" strokeWidth={1.75} />}
      </span>
      <span className="min-w-0 break-words">{triedWords(tried)}{when !== "" && <span className="text-text-tertiary"> {when}</span>}</span>
    </p>
  );
}

export function Wrong({ words }: { words: string }) {
  return (
    <p role="alert" className="flex items-start gap-2 text-md text-danger lg:text-sm">
      <span className="flex h-6 shrink-0 items-center lg:h-5"><CircleAlert aria-hidden className="size-4" strokeWidth={1.75} /></span>
      <span className="min-w-0 break-words">{words}</span>
    </p>
  );
}

export function CopyRow({ text, label }: { text: string; label: string }) {
  const { label: button, announcement, copy } = useCopyButton();
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-card border border-border bg-canvas py-1 pl-4 pr-1">
      <code aria-label={label} className="min-w-0 flex-1 break-words font-mono text-sm text-text">{text}</code>
      <Button look="quiet" onClick={() => void copy(text)}>{button}</Button>
      <span role="status" className="sr-only">{announcement}</span>
    </div>
  );
}

/** What only some want to read or do, behind a line that says what it is. */
export function More({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group text-md text-text-secondary lg:text-sm">
      <summary className="flex min-h-tap cursor-pointer list-none items-center gap-1 rounded-control text-text transition-colors duration-fast ease-out hover:text-text-secondary [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-4 shrink-0 transition-transform duration-fast ease-out group-open:rotate-90" strokeWidth={1.75} />{title}
      </summary>
      <div className="pb-2 pl-5">{children}</div>
    </details>
  );
}

/** A part of a sheet, with its name over it. */
export function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h3 className="text-sm font-medium text-text">{title}</h3>
      {children}
    </section>
  );
}

/** Runs one thing at a time, and keeps what went wrong. */
export function useWork() {
  const [doing, setDoing] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const run = async (name: string, work: () => Promise<void>): Promise<boolean> => {
    setDoing(name);
    setWrong(null);
    try { await work(); return true; } catch (e) { setWrong(e instanceof Error && e.message !== "" ? e.message : "That did not work. Try again."); return false; } finally { setDoing(null); }
  };
  return { doing, wrong, setWrong, run };
}

/** The owner says that something was seen to, which AGNTI can't see for itself. */
export function DoneThis({ words, on, onChange }: { words: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-tap cursor-pointer items-start gap-3 text-md text-text">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-5 shrink-0 accent-accent" />
      <span className="min-w-0 break-words">I have done this: {words}</span>
    </label>
  );
}

/** One step of a few. The number says how far along it is. */
export function Step({ n, title, children }: { n: number; title: string; children?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-pill border border-border-strong text-xs font-medium text-text">{n}</span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
        <p className="text-md text-text"><span className="sr-only">{n}. </span>{title}</p>
        {children}
      </div>
    </li>
  );
}

/** The company's page as the step that has to be taken now. */
export function PageButton({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer"
      className="inline-flex min-h-tap max-w-full items-center justify-center gap-2 rounded-pill border border-border-control bg-surface px-5 text-md font-medium text-text transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected lg:px-4 lg:text-sm">
      <span className="min-w-0 truncate">{children}</span><ExternalLink aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
    </a>
  );
}
