// The things that are seldom done, behind one button: a sheet from the bottom on a phone, a menu by the button on a desk.
// One element, and CSS decides: on a desk it stands by the button that opened it, which the browser knows. The browser closes it on Esc or a press beside it, and gives the focus back to the button.
import { useId, useRef } from "react";
import { Ellipsis } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cx } from "./ui.tsx";

export interface MoreItem { label: string; icon: LucideIcon; onPress: () => void; /** What it is for, in a few words. */ line?: string; /** It takes something away. */ danger?: boolean }

export function MoreMenu({ items, label = "More", button }: { items: readonly MoreItem[]; label?: string;
  /** A button that says what the menu is for, in place of the three dots. */
  button?: { words: string; icon: LucideIcon; /** Among other quiet ones. */ quiet?: boolean } }) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  if (items.length === 0) return null;
  const Icon = button?.icon ?? Ellipsis;
  return (
    <>
      {button === undefined ? (
        <button type="button" aria-label={label} title={label} popoverTarget={id} className="answer-action size-11 shrink-0">
          <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
        </button>
      ) : (
        <button type="button" popoverTarget={id} aria-haspopup="menu"
          className={cx("btn inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-control font-medium transition-colors duration-fast ease-out", button.quiet === true
            ? "min-h-tap gap-1.5 px-2.5 text-sm text-text-secondary hover:bg-surface-hover hover:text-text active:bg-surface-selected pointer-fine:min-h-9"
            : "h-tap min-h-tap gap-2 bg-action px-5 text-md text-action-text hover:bg-action-hover active:bg-action-pressed lg:h-10 lg:min-h-10 lg:px-4 lg:text-sm")}>
          <Icon aria-hidden className={button.quiet === true ? "size-4" : "size-5 lg:size-4"} strokeWidth={1.75} />{button.words}
        </button>
      )}
      <div ref={menu} id={id} popover="auto" role="group" aria-label={label} className="more-menu"
        onBlur={(e) => { if (e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.hidePopover(); }}>
        <span aria-hidden className="mx-auto mb-2 block h-1 w-9 rounded-pill bg-border-strong lg:hidden" />
        {items.map(({ label: words, icon: Icon, onPress, line, danger }) => (
          <button key={words} type="button" onClick={() => { menu.current?.hidePopover(); onPress(); }}
            className={cx("flex min-h-tap w-full gap-3 rounded-control px-3 text-left text-md transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2 lg:min-h-9 lg:text-sm",
              line === undefined ? "items-center" : "items-start py-2", danger ? "text-danger" : "text-text")}>
            <Icon aria-hidden className={cx("size-4 shrink-0", line !== undefined && "mt-1 lg:mt-0.5", danger ? "" : "text-text-secondary")} strokeWidth={1.75} />
            {line === undefined ? words : <span className="flex min-w-0 flex-col"><span className="font-medium">{words}</span><span className="text-sm text-text-secondary">{line}</span></span>}
          </button>
        ))}
      </div>
    </>
  );
}
