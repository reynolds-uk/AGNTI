// Find in your record: a sheet on a phone, a side panel on desk. Opened from the top bar (B9, B20).
import { useReducer } from "react";
import type { FormEvent } from "react";
import { CloudOff, MessageSquare, Search } from "lucide-react";
import { api } from "../api.ts";
import { Sheet } from "../overlays.tsx";
import { Button, Empty, ErrorState, SkeletonCard, Tag, fieldBase, cx, useOnline } from "../ui.tsx";
import {
  initialSearchState,
  searchAnnouncement,
  searchFindReason,
  searchReducer,
  searchStore,
  searchSurface,
} from "../search-model.ts";

export function SearchPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [state, dispatch] = useReducer(searchReducer, null, () => initialSearchState(searchStore.read()));
  const online = useOnline();
  const surface = searchSurface({ online, state });
  const why = searchFindReason(state, online) ?? undefined;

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

  const askInChat = () => {
    onClose();
    window.history.pushState(null, "", "/chat");
    window.dispatchEvent(new PopStateEvent("popstate"));
    window.scrollTo(0, 0);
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
        <Button type="submit" look="secondary" disabled={why !== undefined} why={why} waiting={state.loading}>Find</Button>
      </form>
      <p role="status" className="sr-only">{searchAnnouncement(surface)}</p>
      {surface.kind === "loading" && (
        <div aria-busy="true" className="flex flex-col gap-3">
          <span className="sr-only">{surface.label}</span>
          {Array.from({ length: 3 }, (_, i) => <SkeletonCard key={i} />)}
        </div>
      )}
      {surface.kind === "error" && (
        <ErrorState title={surface.title} reason={surface.reason} onRetry={() => void find()} />
      )}
      {surface.kind === "offline" && (
        <Empty icon={CloudOff} title={surface.title}>{surface.body}</Empty>
      )}
      {surface.kind === "empty" && (
        <Empty icon={Search} title={surface.title}
          action={<Button look="secondary" icon={MessageSquare} onClick={askInChat}>Ask in Chat</Button>}>
          {surface.body}
        </Empty>
      )}
      {(surface.kind === "one" || surface.kind === "many") && (
        <>
          <p className="mb-2 text-sm text-text-secondary">{surface.count}</p>
          <ul className="flex flex-col gap-3" aria-label="Found">
            {surface.results.map((result) => (
              <li key={result.id} aria-label={result.label} className="rounded-card border border-border bg-surface p-4 lg:p-5">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <Tag>{result.kindWords}</Tag>
                  {result.dateWords !== "" && (
                    <span className="text-xs text-text-tertiary">{result.dateWords}</span>
                  )}
                </div>
                <p className="text-md">{result.text}</p>
                <p className="mt-2 break-words text-md text-text-secondary">{result.sourceTitle}</p>
              </li>
            ))}
          </ul>
        </>
      )}
      {open && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
    </Sheet>
  );
}
