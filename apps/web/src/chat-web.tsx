// The web in Chat: the switch in the box, the line over it, and the pages under an answer.
import { useState } from "react";
import type { MouseEvent } from "react";
import { Globe, LoaderCircle } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { LOOKING_LINE, NO_PAGES_LINE, pagesIn, STILL_LOOKING_LINE, forThisLabel, WEB_LABEL, WEB_OFF_LABEL, webLine } from "./chat-web-model.ts";
import type { WebLook } from "./chat-web-model.ts";
import { READING_CODE_LINE, STILL_READING_CODE_LINE } from "./chat-code-model.ts";
import { capitalFirst } from "./capital-first.ts";
import { Button, cx } from "./ui.tsx";

/** A press here leaves the box in focus, so that the keyboard of a phone stays open. */
const keepFocus = (e: MouseEvent): void => e.preventDefault();

export function WebSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return <Switch on={on} onChange={onChange} icon={Globe} label={WEB_LABEL} says="Look on the web" />;
}

/** One of the places the next questions can be looked up in. */
export function Switch({ on, onChange, icon: Icon, label, says }: { on: boolean; onChange: (on: boolean) => void; icon: LucideIcon; label: string; says: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={says} onClick={() => onChange(!on)} onMouseDown={keepFocus}
      className="btn group inline-flex min-h-tap min-w-tap shrink-0 items-center rounded-control focus-visible:-outline-offset-2">
      <span className={cx("inline-flex h-9 items-center gap-1.5 rounded-control px-2.5 text-sm font-medium transition-colors duration-fast ease-out",
        on ? "bg-action text-action-text group-hover:bg-action-hover group-active:bg-action-pressed"
          : "text-text-secondary group-hover:bg-surface-hover group-hover:text-text group-active:bg-surface-selected")}>
        <Icon aria-hidden className="size-4 shrink-0" strokeWidth={on ? 2 : 1.75} />
        {label}
      </span>
    </button>
  );
}

/** What happens to the next question, said before it is sent. */
export function WebLine({ look, inProject, onUse, onOff }: { look: WebLook; inProject: boolean; onUse: (id: string) => void; onOff: () => void }) {
  return (
    <div onMouseDown={keepFocus} className={cx("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pb-1 text-sm", inProject ? "-mt-2" : "px-3 pt-1")}>
      <p role="status" className="min-w-0 break-words text-text-secondary">{webLine(look, inProject)}</p>
      {look.kind === "offer" && look.others.map((a) => <Button key={a.id} look="secondary" onClick={() => onUse(a.id)}>{forThisLabel(a.name)}</Button>)}
      {look.kind === "nobody" && <Button look="secondary" onClick={onOff}>{WEB_OFF_LABEL}</Button>}
    </div>
  );
}

export function LookingLine({ started, code = false }: { started: boolean; code?: boolean }) {
  return (
    <p className="flex items-start gap-2 text-md text-text-secondary">
      <LoaderCircle aria-hidden className="mt-1 size-4 shrink-0 motion-safe:animate-spin" strokeWidth={2} />
      <span className="min-w-0">{code ? (started ? STILL_READING_CODE_LINE : READING_CODE_LINE) : started ? STILL_LOOKING_LINE : LOOKING_LINE}</span>
    </p>
  );
}

const FIRST = 5;

/** The pages an answer gave, each with its site in plain sight. AGNTI has not opened them. */
export function WebPages({ text, by }: { text: string; by: string }) {
  const [all, setAll] = useState(false);
  const pages = pagesIn(text);
  if (pages.length === 0) return <p className="mt-4 text-sm text-text-secondary">{NO_PAGES_LINE}</p>;
  // One more than the list holds takes no more room than the button would.
  const shown = all || pages.length <= FIRST + 1 ? pages : pages.slice(0, FIRST);
  return (
    <div className="mt-6 border-t border-border-strong pt-3">
      <p className="text-sm text-text-secondary">{pages.length === 1 ? "The page" : "The pages"} {by} gave</p>
      <ul aria-label="Pages" className="list-group mt-1">
        {shown.map((p) => (
          <li key={p.href} className="list-row">
            <a href={p.href} title={p.href} target="_blank" rel="noopener noreferrer"
              className="flex min-h-tap w-full min-w-0 flex-col justify-center px-4 py-2.5 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
              {p.name !== p.site && <span className="line-clamp-2 break-words text-md">{capitalFirst(p.name)}</span>}
              <bdi dir="ltr" className="block w-full truncate text-sm text-text-tertiary"><span className="font-medium text-text-secondary">{p.site}</span>{p.rest}</bdi>
            </a>
          </li>
        ))}
      </ul>
      {shown.length < pages.length && <div className="-ml-3 mt-1"><Button look="quiet" onClick={() => setAll(true)}>{`Show all ${pages.length}`}</Button></div>}
    </div>
  );
}
