// T50-10: the Requests block on System's Status page, read from the server's last hour.
import { useEffect, useState } from "react";
import { cx, SectionHeader } from "./ui.tsx";
import { getSystemRequests } from "./system-api.ts";
import {
  SYSTEM_REQUESTS_TITLE,
  systemRequestsView,
} from "./system-requests-model.ts";
import type { RequestsTone, SystemRequestsView } from "./system-requests-model.ts";

const TONE_DOT: Record<RequestsTone, string> = {
  good: "bg-ok-dot",
  attention: "bg-attention",
  quiet: "bg-text-tertiary",
};

const TONE_WORDS: Record<RequestsTone, string> = {
  good: "Good",
  attention: "Needs attention",
  quiet: "Quiet",
};

/** The Requests block: one calm line, read again whenever the Status page refreshes. */
export function SystemRequests({ refreshKey }: { refreshKey?: number | null }) {
  const [view, setView] = useState<SystemRequestsView | null>(null);

  useEffect(() => {
    let live = true;
    setView(null);
    void getSystemRequests()
      .then((reply) => {
        if (!live) return;
        setView(systemRequestsView(reply));
      })
      .catch(() => {
        if (live) setView(null);
      });
    return () => {
      live = false;
    };
  }, [refreshKey]);

  if (view === null) return null;

  return (
    <section className="flex flex-col">
      <SectionHeader title={SYSTEM_REQUESTS_TITLE} />
      <ul className="overflow-hidden rounded-card border border-border bg-surface">
        <li className="flex items-start gap-3 px-4 py-3">
          <span aria-hidden
            className={cx("mt-2 size-2 shrink-0 rounded-pill", TONE_DOT[view.tone])} />
          <span className="sr-only">{TONE_WORDS[view.tone]}</span>
          <span role="status" className="min-w-0 flex-1">
            <span className="block break-words text-md text-text">{view.line}</span>
            {view.slowest !== null && (
              <span className="block break-words text-sm text-text-tertiary">{view.slowest}</span>
            )}
          </span>
        </li>
      </ul>
    </section>
  );
}
