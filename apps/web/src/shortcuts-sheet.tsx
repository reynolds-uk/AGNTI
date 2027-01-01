// The keyboard shortcuts sheet: it draws the one list in keys.ts, so it cannot list a shortcut that does not work.
import { Sheet } from "./overlays.tsx";
import { ListGroup, ListRow, SectionHeader } from "./ui.tsx";
import { ALL_SHORTCUTS, shortcutKeys } from "./keys.ts";
import type { ShortcutId } from "./keys.ts";

const GROUPS: readonly { title: string; ids: readonly ShortcutId[] }[] = [
  { title: "On every page", ids: ["search", "beside", "capture", "side", "shortcuts"] },
  { title: "Go to a page", ids: ["today", "chat", "projects", "work"] },
  { title: "In Chat", ids: ["sources"] },
];

export function ShortcutsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} title="Keyboard shortcuts" onClose={onClose}>
      <div className="flex flex-col gap-4">
        {GROUPS.map((group) => (
          <section key={group.title} aria-label={group.title}>
            <SectionHeader title={group.title} />
            <ListGroup label={group.title}>
              {ALL_SHORTCUTS.filter((shortcut) => group.ids.includes(shortcut.id)).map((shortcut) => (
                <ListRow key={shortcut.id}
                  leading={
                    <span className="flex w-36 shrink-0 items-center">
                      <kbd className="inline-flex min-h-9 items-center whitespace-nowrap rounded-inner border border-border bg-surface-selected px-2 font-mono text-md text-text-secondary lg:min-h-8 lg:text-sm">
                        {shortcutKeys(shortcut)}
                      </kbd>
                    </span>
                  }
                  title={<span className="line-clamp-2 whitespace-normal break-words">{shortcut.description}</span>} />
              ))}
            </ListGroup>
          </section>
        ))}
      </div>
      {open && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
    </Sheet>
  );
}
