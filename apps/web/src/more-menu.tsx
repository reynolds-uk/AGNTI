// The things that are seldom done, behind one button: a sheet from the bottom on a phone, a menu by the button on a desk.
// One element, and CSS decides: on a desk it stands by the button that opened it, which the browser knows. The browser closes it on Esc or a press beside it, and gives the focus back to the button.
import { useId, useRef } from "react";
import { Ellipsis } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export interface MoreItem { label: string; icon: LucideIcon; onPress: () => void }

export function MoreMenu({ items, label = "More" }: { items: readonly MoreItem[]; label?: string }) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  if (items.length === 0) return null;
  return (
    <>
      <button type="button" aria-label={label} title={label} popoverTarget={id} className="answer-action size-11 shrink-0">
        <Ellipsis aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
      </button>
      <div ref={menu} id={id} popover="auto" role="group" aria-label={label} className="more-menu"
        onBlur={(e) => { if (e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.hidePopover(); }}>
        <span aria-hidden className="mx-auto mb-2 block h-1 w-9 rounded-pill bg-border-strong lg:hidden" />
        {items.map(({ label: words, icon: Icon, onPress }) => (
          <button key={words} type="button" onClick={() => { menu.current?.hidePopover(); onPress(); }}
            className="flex min-h-tap w-full items-center gap-3 rounded-control px-3 text-left text-md text-text transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2 lg:min-h-9 lg:text-sm">
            <Icon aria-hidden className="size-4 shrink-0 text-text-secondary" strokeWidth={1.75} />
            {words}
          </button>
        ))}
      </div>
    </>
  );
}
