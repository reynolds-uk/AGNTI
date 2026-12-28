// The **Waiting to be applied** group under the factory summary: one sentence
// of totals and a list of changes whose rows open the review sheet.
import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { WAITING_ROW_LIMIT, waitingFromReply } from "./factory-waiting-model.ts";
import type { FactoryWaitingMark } from "./factory-waiting-model.ts";
import type { FactoryReply } from "./factory-model.ts";
import { Button, ListGroup, SectionHeader, Tag } from "./ui.tsx";

export function FactoryWaiting({ reply, marks = null, onOpen, focusTask = null, onFocused }: {
  reply: FactoryReply | null;
  marks?: readonly FactoryWaitingMark[] | null;
  onOpen?: (task: string) => void;
  focusTask?: string | null;
  onFocused?: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const view = waitingFromReply(reply, marks);

  useEffect(() => {
    if (focusTask === null) return;
    const row = rowRefs.current.get(focusTask);
    if (row && row.isConnected) row.focus();
    onFocused?.();
  }, [focusTask, onFocused]);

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
              <button
                ref={(element) => {
                  if (element) rowRefs.current.set(row.task, element);
                  else rowRefs.current.delete(row.task);
                }}
                type="button"
                onClick={() => onOpen?.(row.task)}
                className="flex min-h-tap w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-md text-text">{row.task}</span>
                  <span className="block text-sm text-text-secondary">{row.when} · {row.counts}</span>
                </span>
                {row.badge !== null && <Tag>{row.badge}</Tag>}
                {row.closed && row.badge !== "Needs a reader" && <Tag>Needs a reader</Tag>}
                <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
              </button>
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
