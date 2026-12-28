import { CloudOff } from "lucide-react";
import { Button, Page, cx } from "./ui.tsx";
import { NOT_FOUND_ACTION_LABEL, NOT_FOUND_BODY, NOT_FOUND_TITLE } from "./route-model.ts";
import type { FrameConnection } from "./frame-model.ts";

/** The page an address the app does not know shows inside the frame. */
export function NotFoundScreen({ onToday }: { onToday: () => void }) {
  return (
    <Page title={NOT_FOUND_TITLE}>
      <div className="rounded-card border border-border bg-surface p-6">
        <p className="break-words text-md text-text-secondary">{NOT_FOUND_BODY}</p>
        <div className="mt-4">
          <Button onClick={onToday}>{NOT_FOUND_ACTION_LABEL}</Button>
        </div>
      </div>
    </Page>
  );
}

/** One calm line for the whole app, in a live region that is always present. */
export function ConnectionLine({ connection }: { connection: FrameConnection }) {
  return (
    <div role="status" aria-live={connection.live} aria-atomic="true">
      {connection.line !== null && (
        <p className={cx(
          "flex items-center gap-2 border-b border-border px-gutter py-2 text-md lg:text-sm",
          connection.tone === "offline" ? "bg-surface-selected text-text-secondary" : "bg-ok-bg text-ok",
        )}>
          {connection.phase === "offline" && <CloudOff aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />}
          <span className="min-w-0 break-words">{connection.line}</span>
        </p>
      )}
    </div>
  );
}
