// Find in your record: a sheet on a phone, a side panel on desk. Opened from the top bar (B9, B20).
import { useReducer } from "react";
import type { FormEvent } from "react";
import { Search } from "lucide-react";
import { api } from "../api.ts";
import { Sheet } from "../overlays.tsx";
import { Button, Empty, ErrorState, SkeletonRows, Tag, fieldBase, cx, useShowSkeleton, useOnline } from "../ui.tsx";
import { initialSearchState, searchReducer, searchStore, searchView } from "../search-model.ts";

export function SearchPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [state, dispatch] = useReducer(searchReducer, null, () => initialSearchState(searchStore.read()));
  const skeleton = useShowSkeleton(state.loading);
  const online = useOnline();
  const view = searchView(state);

  const find = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!online || state.loading) return;
    const query = state.query.trim();
    if (!query) return;
    dispatch({ type: "start" });
    try {
      const { hits } = await api.search(query);
      dispatch({ type: "found", hits });
      searchStore.save(query, hits);
    } catch (err) {
      dispatch({ type: "failed", error: (err as Error).message });
    }
  };

  return (
    <Sheet open={open} title="Find in your record" onClose={onClose}>
      <form onSubmit={find} role="search" className="mb-4 flex gap-2">
        <div className="relative flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-tertiary" strokeWidth={1.75} />
          <input type="search" aria-label="Find in your record" placeholder="What did I decide about…" value={state.query}
            onChange={(e) => dispatch({ type: "query", value: e.target.value })} enterKeyHint="search" autoFocus
            className={cx(fieldBase, "h-tap border-border-control pl-9 lg:h-9")} />
        </div>
        <Button type="submit" look="secondary" disabled={!online || !state.query.trim()} why={!online ? "You're offline" : undefined} waiting={state.loading}>Find</Button>
      </form>
      {skeleton && <SkeletonRows />}
      {view.kind === "error" && (
        <ErrorState title={view.title} reason={view.reason} onRetry={() => void find()} />
      )}
      {view.kind === "empty" && (
        <Empty icon={Search} title={view.title}>{view.body}</Empty>
      )}
      {view.kind === "found" && (
        <>
          <p role="status" className="mb-2 text-sm text-text-secondary">{view.count}</p>
          <ul className="flex flex-col gap-3" aria-label="Found">
            {view.results.map((result) => (
              <li key={result.id} aria-label={result.label} className="rounded-card border border-border bg-surface p-4">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <Tag>{result.kindWords}</Tag>
                  {result.dateWords !== "" && (
                    <span className="text-xs text-text-tertiary">{result.dateWords}</span>
                  )}
                </div>
                <p className="text-md">{result.text}</p>
                <p className="mt-2 break-words text-sm text-text-secondary">{result.sourceTitle}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </Sheet>
  );
}
