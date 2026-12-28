// The keyboard shortcuts sheet: it draws the one list in keys.ts, so it cannot list a shortcut that does not work.
import { Sheet } from "./overlays.tsx";
import { ListGroup, ListRow } from "./ui.tsx";
import { SHORTCUTS, shortcutKeys } from "./keys.ts";

export function ShortcutsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} title="Keyboard shortcuts" onClose={onClose}>
      <ListGroup label="Keyboard shortcuts">
        {SHORTCUTS.map((shortcut) => (
          <ListRow key={shortcut.id} title={shortcut.description}
            trailing={<kbd className="inline-flex h-5 items-center whitespace-nowrap rounded-inner border border-border px-1 font-mono text-xs text-text-tertiary">{shortcutKeys(shortcut)}</kbd>} />
        ))}
      </ListGroup>
    </Sheet>
  );
}
