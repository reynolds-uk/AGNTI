// The sources panel beside Chat on a desk: one row for each source the answers used.
// Design: each row has its number, its words, and its kind, name and date, wraps to two lines, and opens its item.
import type { RefObject } from "react";
import { ChevronRight, X } from "lucide-react";
import { ListGroup, ListRow, IconButton } from "./ui.tsx";
import { openItem } from "./item-reader.tsx";
import {
  CHAT_SOURCES_CLOSE_LABEL,
  CHAT_SOURCES_TITLE,
} from "./chat-sources-model.ts";
import type { ChatSourceRow } from "./chat-sources-model.ts";

export function ChatSources({ rows, selectedId, onSelect, onClose, panelRef }: {
  rows: readonly ChatSourceRow[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  onClose: () => void;
  panelRef?: RefObject<HTMLElement | null>;
}) {
  return (
    <aside ref={panelRef} tabIndex={-1} aria-label={CHAT_SOURCES_TITLE}
      className="sticky top-top-bar flex max-h-[calc(100dvh-var(--spacing-top-bar))] w-detail-pane shrink-0 flex-col self-start border-l border-border bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
      <div className="flex h-top-bar shrink-0 items-center justify-between gap-2 pl-4 pr-1">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-lg truncate">{CHAT_SOURCES_TITLE}</h2>
          <span className="font-mono tabular text-sm text-text-tertiary">{rows.length}</span>
        </div>
        <IconButton icon={X} label={CHAT_SOURCES_CLOSE_LABEL} onClick={onClose} />
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        <ListGroup label={CHAT_SOURCES_TITLE}>
          {rows.map((row) => (
            <ListRow key={row.id}
              selected={row.id === selectedId}
              leading={<span className="font-mono tabular text-sm text-text-secondary">{row.n}</span>}
              title={<span className="line-clamp-2 whitespace-normal break-words">{row.words || row.name}</span>}
              line={[row.kindLabel, row.name, row.date].filter(Boolean).join(" · ")}
              trailing={<ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />}
              onClick={() => { onSelect(row.id); openItem(row.id); }} />
          ))}
        </ListGroup>
      </div>
    </aside>
  );
}
