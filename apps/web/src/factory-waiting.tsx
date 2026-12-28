// The **Waiting to be applied** group under the factory summary: one sentence
// of totals and a list of changes whose rows open to show their paths.
import { useState } from "react";
import { WAITING_ROW_LIMIT, waitingFromReply } from "./factory-waiting-model.ts";
import type { FactoryReply } from "./factory-model.ts";
import { Button, ListGroup, SectionHeader, Tag } from "./ui.tsx";

export function FactoryWaiting({ reply }: { reply: FactoryReply | null }) {
  const [showAll, setShowAll] = useState(false);
  const view = waitingFromReply(reply);
  if (view === null || (view.total === 0 && view.rows.length === 0)) return null;
  const rows = showAll ? view.rows : view.rows.slice(0, WAITING_ROW_LIMIT);
  return (
    <section className="flex flex-col">
      <SectionHeader title="Waiting to be applied" count={view.total} />
      <p className="mb-3 text-sm text-text-secondary">{view.words}</p>
      {rows.length > 0 && (
        <ListGroup label="Waiting to be applied">
          {rows.map((row, index) => (
            <li key={`${row.task}:${row.when}:${index}`} className="list-row">
              <details>
                <summary className="flex min-h-tap w-full cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-md text-text">{row.task}</span>
                    <span className="block text-sm text-text-secondary">{row.when} · {row.counts}</span>
                  </span>
                  {row.closed && <Tag>Needs a reader</Tag>}
                </summary>
                <div className="border-t border-border px-4 py-3">
                  {row.paths.length > 0 ? (
                    <ul aria-label="Paths" className="flex flex-col gap-1">
                      {row.paths.map((path) => (
                        <li key={path} className="break-all font-mono text-sm text-text-secondary">{path}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-text-secondary">No paths listed.</p>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ListGroup>
      )}
      {view.rows.length > WAITING_ROW_LIMIT && !showAll && (
        <div className="mt-2 flex justify-center">
          <Button look="quiet" onClick={() => setShowAll(true)}>Show all</Button>
        </div>
      )}
    </section>
  );
}
