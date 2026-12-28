// Find in your record: a sheet on a phone, a side panel on desk. Opened from the top bar (B9, B20).
// Design: results are grouped by kind under headings that count the rows below them, with the total found above.
// Design: the words that matched the search are marked in result words and source titles.
// Design: result titles and source titles wrap to two lines, and each time says what it measures ("Imported today").
// Design: Find is the one primary button; Ask in Chat and Try again are secondary.
// Design: the empty and offline states are one quiet row in a list, not a large card.
// Design: the first result is reachable with one key press (ArrowDown in the form).
// Design: loading shows row skeletons and every control keeps rest, hover, pressed, focus, disabled and waiting states.
import { useReducer, useRef } from "react";
import type { FormEvent, KeyboardEvent, Ref } from "react";
import { MessageSquare, Search } from "lucide-react";
import { api } from "../api.ts";
import { openItem } from "../item-reader.tsx";
import { Sheet } from "../overlays.tsx";
import {
  Button,
  ErrorState,
  ListGroup,
  ListRow,
  SectionHeader,
  SkeletonRows,
  fieldBase,
  cx,
  useOnline,
} from "../ui.tsx";
import {
  initialSearchState,
  searchAnnouncement,
  searchFindReason,
  searchReducer,
  searchStore,
  searchSurface,
} from "../search-model.ts";
import type { SearchResult, TextPart } from "../search-model.ts";

function wrapTitle(text: string) {
  return <span className="line-clamp-2 whitespace-normal break-words">{text}</span>;
}

function bodyWords(text: string) {
  return <span className="text-md">{text}</span>;
}

function Marked({ parts }: { parts: TextPart[] }) {
  return (
    <>
      {parts.map((part, index) => part.match
        ? <mark key={index} className="rounded-inner bg-accent-bg text-text">{part.text}</mark>
        : <span key={index}>{part.text}</span>)}
    </>
  );
}

function ResultRow({ result, firstRef, onOpen }: {
  result: SearchResult;
  firstRef?: Ref<HTMLButtonElement>;
  onOpen: (id: number) => void;
}) {
  return (
    <li className="list-row">
      <button ref={firstRef} type="button" aria-label={result.label} onClick={() => onOpen(result.id)}
        className="flex min-h-14 w-full items-start gap-3 px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
        <span className="min-w-0 flex-1">
          <span className="block line-clamp-2 whitespace-normal break-words text-md text-text">
            <Marked parts={result.textParts} />
          </span>
          {result.sourceTitle !== "" && (
            <span className="mt-0.5 block line-clamp-2 whitespace-normal break-words text-md text-text-secondary">
              <Marked parts={result.sourceParts} />
            </span>
          )}
        </span>
        {result.dateLine !== "" && (
          <span className="shrink-0 whitespace-nowrap text-right text-xs text-text-tertiary">
            {result.dateLine}
          </span>
        )}
      </button>
    </li>
  );
}

export function SearchPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [state, dispatch] = useReducer(searchReducer, null, () => initialSearchState(searchStore.read()));
  const online = useOnline();
  const surface = searchSurface({ online, state });
  const why = searchFindReason(state, online) ?? undefined;
  const firstResult = useRef<HTMLButtonElement>(null);
  const hasResults = surface.kind === "one" || surface.kind === "many";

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

  const openResult = (id: number) => {
    onClose();
    openItem(id);
  };

  const askInChat = () => {
    onClose();
    window.history.pushState(null, "", "/chat");
    window.dispatchEvent(new PopStateEvent("popstate"));
    window.scrollTo(0, 0);
  };

  const jumpToFirst = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== "ArrowDown" || e.altKey || e.ctrlKey || e.metaKey) return;
    if (surface.kind !== "one" && surface.kind !== "many") return;
    e.preventDefault();
    firstResult.current?.focus();
  };

  return (
    <Sheet open={open} title="Find in your record" onClose={onClose}>
      <form onSubmit={find} onKeyDown={jumpToFirst} role="search" className="mb-4 flex gap-2">
        <div className="relative flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-tertiary" strokeWidth={1.75} />
          <input type="search" aria-label="Find in your record" placeholder="What did I decide about…" value={state.query}
            onChange={(e) => dispatch({ type: "query", value: e.target.value })} enterKeyHint="search" autoFocus
            className={cx(fieldBase, "h-tap border-border-control pl-9 lg:h-9")} />
        </div>
        <Button type="submit" look="primary" disabled={why !== undefined} why={why} waiting={state.loading}>Find</Button>
      </form>
      <p role="status" className="sr-only">{searchAnnouncement(surface)}</p>
      {surface.kind === "loading" && (
        <SkeletonRows rows={3} label={surface.label} />
      )}
      {surface.kind === "error" && (
        <ErrorState title={surface.title} reason={surface.reason} onRetry={() => void find()} />
      )}
      {surface.kind === "offline" && (
        <ListGroup label="Search results">
          <ListRow title={wrapTitle(surface.title)} line={bodyWords(surface.body)} />
        </ListGroup>
      )}
      {surface.kind === "empty" && (
        <ListGroup label="Search results">
          <ListRow title={wrapTitle(surface.title)} line={bodyWords(surface.body)}
            trailing={<Button look="secondary" icon={MessageSquare} onClick={askInChat}>Ask in Chat</Button>} />
        </ListGroup>
      )}
      {hasResults && (
        <>
          <p className="mb-4 text-md text-text-secondary">{surface.count}</p>
          <div className="flex flex-col gap-6">
            {surface.groups.map((group, groupIndex) => (
              <section key={group.key} aria-label={group.title}>
                <SectionHeader title={group.title} count={group.count} />
                <ListGroup label={group.title}>
                  {group.results.map((result, index) => (
                    <ResultRow key={result.id} result={result}
                      firstRef={groupIndex === 0 && index === 0 ? firstResult : undefined}
                      onOpen={openResult} />
                  ))}
                </ListGroup>
              </section>
            ))}
          </div>
        </>
      )}
      {open && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
    </Sheet>
  );
}
