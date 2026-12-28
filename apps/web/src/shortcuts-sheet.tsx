// The keyboard shortcuts sheet: it draws the one list in keys.ts, so it cannot list a shortcut that does not work.
import { CloudOff, Keyboard } from "lucide-react";
import { Sheet } from "./overlays.tsx";
import { Button, Empty, ErrorState, ListGroup, SkeletonRows, useOnline } from "./ui.tsx";
import {
  SHORTCUTS,
  SHORTCUTS_RETRY_LABEL,
  shortcutsAnnouncement,
  shortcutsSurface,
} from "./keys.ts";
import type { Shortcut } from "./keys.ts";

const noop = () => undefined;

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

  return (
    <Sheet open={open} title="Keyboard shortcuts" onClose={onClose}>
      <p role="status" className="sr-only">{shortcutsAnnouncement(state)}</p>
      {state.kind === "loading" && (
        <SkeletonRows rows={state.rows} label={state.label} />
      )}
      {state.kind === "error" && (
        <ErrorState title={state.title} reason={state.reason} onRetry={onRetry ?? noop} />
      )}
      {state.kind === "offline" && (
        <Empty icon={CloudOff} title={state.title}
          action={
            <Button look="secondary" disabled why={state.why}>
              {SHORTCUTS_RETRY_LABEL}
              <span className="sr-only">{". "}{state.why}</span>
            </Button>
          }>
          {state.body}
        </Empty>
      )}
      {state.kind === "empty" && (
        <Empty icon={Keyboard} title={state.title}
          action={<Button look="secondary" onClick={onClose}>{state.action}</Button>}>
          {state.body}
        </Empty>
      )}
      {(state.kind === "one" || state.kind === "many") && (
        <ListGroup label="Keyboard shortcuts">
          {state.rows.map((row) => (
            <li key={row.id} className="list-row flex min-h-tap items-center gap-3 px-4 py-3">
              <span className="flex w-36 shrink-0 items-center">
                <kbd className="inline-flex min-h-9 items-center whitespace-nowrap rounded-inner border border-border bg-surface-selected px-2 font-mono text-md text-text-secondary lg:min-h-8 lg:text-sm">
                  {row.keys}
                </kbd>
              </span>
              <span className="min-w-0 flex-1 text-md text-text">{row.description}</span>
            </li>
          ))}
        </ListGroup>
      )}
      {open && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
    </Sheet>
  );
}
