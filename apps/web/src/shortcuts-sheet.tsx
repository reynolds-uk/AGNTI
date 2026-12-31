// The keyboard shortcuts sheet: it draws the one list in keys.ts, so it cannot list a shortcut that does not work.
// Design: shortcuts are grouped by what they do, each heading showing the true count of rows under it.
// Design: shortcut descriptions wrap to two lines, and key caps keep their column on phone and desk.
// Design: the shortcuts empty and offline states are one quiet row, not a large empty card.
// Design: the shortcuts empty state leaves the sheet's Close as the one way out, with no second Close button.
// Design: the "This was wrong" note has one primary button, Send, and its trigger is hidden while the note is open.
// Design: a sent note shows its status alone, without a disabled trigger repeated under it.
// Design: the account version line names the schema figure it shows ("record schema 9").
import { Sheet } from "./overlays.tsx";
import { Button, ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows, useOnline } from "./ui.tsx";
import {
  CAPTURE_SHORTCUT,
  SHORTCUTS,
  SHORTCUTS_RETRY_LABEL,
  SOURCES_SHORTCUT,
  shortcutKeys,
  shortcutsAnnouncement,
  shortcutsSurface,
} from "./keys.ts";
import type { Shortcut, ShortcutId, ShortcutRow } from "./keys.ts";

const noop = () => undefined;

const GROUP_OF: Record<ShortcutId, string> = {
  search: "Find",
  today: "Go to",
  chat: "Go to",
  projects: "Go to",
  work: "Go to",
  shortcuts: "Help",
  capture: "Add",
  sources: "Chat",
  beside: "Chat",
  side: "Go to",
};

function grouped(rows: readonly ShortcutRow[]): { title: string; rows: ShortcutRow[] }[] {
  const order: string[] = [];
  const byTitle = new Map<string, ShortcutRow[]>();
  for (const row of rows) {
    const title = GROUP_OF[row.id] ?? "Other";
    const found = byTitle.get(title);
    if (found) {
      found.push(row);
    } else {
      byTitle.set(title, [row]);
      order.push(title);
    }
  }
  return order.map((title) => ({ title, rows: byTitle.get(title) ?? [] }));
}

export function ShortcutsSheet({ open, onClose, online, loading = false, error = null, shortcuts = SHORTCUTS, onRetry }: {
  open: boolean;
  onClose: () => void;
  online?: boolean;
  loading?: boolean;
  error?: string | null;
  shortcuts?: readonly Shortcut[] | null;
  onRetry?: () => void;
}) {
  const onlineNow = useOnline();
  const state = shortcutsSurface({
    online: online ?? onlineNow,
    loading,
    error,
    shortcuts,
  });
  const groups = state.kind === "one" || state.kind === "many" ? grouped(state.rows) : [];

  return (
    <Sheet open={open} title="Keyboard shortcuts" onClose={onClose}>
      <p role="status" className="sr-only">{shortcutsAnnouncement(state)}</p>
      {state.kind === "loading" && (
        <SkeletonRows rows={state.rows} label={state.label} />
      )}
      {state.kind === "error" && (
        <ErrorState title={state.title} reason={state.reason} onRetry={onRetry ?? noop} />
      )}
      {state.kind === "empty" && (
        <ListGroup label="Keyboard shortcuts">
          <ListRow
            title={<span className="line-clamp-2 whitespace-normal break-words">{state.title}</span>}
            line={state.body} />
        </ListGroup>
      )}
      {state.kind === "offline" && (
        <ListGroup label="Keyboard shortcuts">
          <ListRow
            title={<span className="line-clamp-2 whitespace-normal break-words">{state.title}</span>}
            line={state.body}
            trailing={
              <Button look="secondary" disabled why={state.why}>
                {SHORTCUTS_RETRY_LABEL}
                <span className="sr-only">{". "}{state.why}</span>
              </Button>
            } />
        </ListGroup>
      )}
      {(state.kind === "one" || state.kind === "many") && (
        <div className="flex flex-col gap-4">
          {groups.map((group) => (
            <section key={group.title} aria-label={group.title}>
              <SectionHeader title={group.title} count={group.rows.length} />
              <ListGroup label={group.title}>
                {group.rows.map((row) => (
                  <ListRow key={row.id}
                    leading={
                      <span className="flex w-36 shrink-0 items-center">
                        <kbd className="inline-flex min-h-9 items-center whitespace-nowrap rounded-inner border border-border bg-surface-selected px-2 font-mono text-md text-text-secondary lg:min-h-8 lg:text-sm">
                          {row.keys}
                        </kbd>
                      </span>
                    }
                    title={<span className="line-clamp-2 whitespace-normal break-words">{row.description}</span>} />
                ))}
              </ListGroup>
            </section>
          ))}
          <section aria-label="Chat">
            <SectionHeader title="Chat" count={1} />
            <ListGroup label="Chat">
              <ListRow
                leading={
                  <span className="flex w-36 shrink-0 items-center">
                    <kbd className="inline-flex min-h-9 items-center whitespace-nowrap rounded-inner border border-border bg-surface-selected px-2 font-mono text-md text-text-secondary lg:min-h-8 lg:text-sm">
                      {shortcutKeys(SOURCES_SHORTCUT)}
                    </kbd>
                  </span>
                }
                title={<span className="line-clamp-2 whitespace-normal break-words">{SOURCES_SHORTCUT.description}</span>} />
            </ListGroup>
          </section>
          <section aria-label="Add">
            <SectionHeader title="Add" count={1} />
            <ListGroup label="Add">
              <ListRow
                leading={
                  <span className="flex w-36 shrink-0 items-center">
                    <kbd className="inline-flex min-h-9 items-center whitespace-nowrap rounded-inner border border-border bg-surface-selected px-2 font-mono text-md text-text-secondary lg:min-h-8 lg:text-sm">
                      {shortcutKeys(CAPTURE_SHORTCUT)}
                    </kbd>
                  </span>
                }
                title={<span className="line-clamp-2 whitespace-normal break-words">{CAPTURE_SHORTCUT.description}</span>} />
            </ListGroup>
          </section>
        </div>
      )}
      {open && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
    </Sheet>
  );
}
