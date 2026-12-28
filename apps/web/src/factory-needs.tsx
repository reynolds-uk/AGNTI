// The lead sentence and **Needs you** group at the top of the factory sheet.
import { useState } from "react";
import { NEEDS_ROW_LIMIT, needsFromReply } from "./factory-needs-model.ts";
import type { FactoryReply } from "./factory-model.ts";
import { Button, ListGroup, ListRow, SectionHeader } from "./ui.tsx";

function wrapTitle(text: string) {
  return <span className="line-clamp-2 whitespace-normal break-words">{text}</span>;
}

function wrapLine(text: string) {
  return <span className="break-words">{text}</span>;
}

export function FactoryNeeds({ reply }: { reply: FactoryReply | null }) {
  const [showAll, setShowAll] = useState(false);
  const view = needsFromReply(reply);
  if (view === null) return null;
  const rows = showAll ? view.rows : view.rows.slice(0, NEEDS_ROW_LIMIT);
  return (
    <section className="flex flex-col gap-3 pb-3">
      <p className="break-words text-md text-text">{view.lead}</p>
      {rows.length > 0 && (
        <div className="flex flex-col">
          <SectionHeader title="Needs you" count={view.rows.length} />
          <ListGroup label="Needs you">
            {rows.map((row, index) => (
              <ListRow key={`${row.task}:${row.when}:${index}`} title={wrapTitle(row.task)}
                line={wrapLine(`${row.reason} · ${row.when}`)} />
            ))}
          </ListGroup>
          {view.rows.length > NEEDS_ROW_LIMIT && !showAll && (
            <div className="mt-2 flex justify-center">
              <Button look="quiet" onClick={() => setShowAll(true)}>Show all</Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
