// Find in your record: a sheet on a phone, a side panel on desk. Opened from the top bar (B9, B20).
// Design: results are grouped by kind under headings that count the rows below them, with the total found above.
// Design: the words that matched the search are marked in result words and source titles.
// Design: result titles and source titles wrap to two lines, and each time says what it measures ("Added today").
// Design: Find is the one primary button; Ask in Chat and Try again are secondary.
// Design: the empty and offline states are one quiet row in a list, not a large card.
// Design: the first result is reachable with one key press (ArrowDown in the form).
// Design: loading shows row skeletons and every control keeps rest, hover, pressed, focus, disabled and waiting states.
import { useEffect, useReducer, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, Ref } from "react";
import { ChevronDown, MessageSquare, Search, X } from "lucide-react";
import { api } from "../api.ts";
import { pushAddress } from "../address.ts";
import { projectPageAddress } from "../project-page-model.ts";
import type { Project } from "../api.ts";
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
  useDesk,
  useOnline,
} from "../ui.tsx";
import {
  SEARCH_PROJECTS_TITLE,
  initialSearchState,
  searchAnnouncement,
  searchFindReason,
  searchReducer,
  searchStore,
  searchSurface,
} from "../search-model.ts";
import type { SearchResult, TextPart } from "../search-model.ts";
import {
  NO_FILTERS,
  RECENT_CLEAR_LABEL,
  RECENT_SEARCH_LABEL,
  applySearchFilters,
  chooseProjectFilter,
  clearProjectFilter,
  filterRow,
  narrowingWords,
  partCount,
  recentSearchStore,
  toggleKindFilter,
} from "../search-filters-model.ts";
import type { SearchFilterSelection } from "../search-filters-model.ts";
import { useShownLoading } from "../use-shown-loading.ts";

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

function FilterChip({ label, count, pressed, onSelect }: {
  label: string;
  /** Null when only a part of the results is here, so that nobody can say how many there are. */
  count: number | null;
  pressed: boolean;
  onSelect: () => void;
}) {
  const off = count === 0 && !pressed;
  return (
    <button type="button" aria-pressed={pressed} disabled={off} onClick={onSelect}
      className={cx(
        "inline-flex min-h-tap min-w-tap max-w-full shrink-0 items-center gap-2 rounded-pill border px-3 text-sm transition-colors duration-fast ease-out focus-visible:-outline-offset-2",
        pressed
          ? "border-border-strong bg-surface-selected text-text"
          : "border-border bg-surface text-text-secondary enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected",
        "disabled:cursor-not-allowed disabled:border-border disabled:text-text-disabled",
      )}>
      <span className="min-w-0 truncate">{label}</span>
      {count !== null && <span className="shrink-0 font-mono tabular text-xs text-text-tertiary">{count}</span>}
    </button>
  );
}

function ResultRow({ result, firstRef, onOpen }: {
  result: SearchResult;
  firstRef?: Ref<HTMLButtonElement>;
  onOpen: (id: number) => void;
}) {
  const hasSource = result.sourceTitle.trim() !== "";
  const hasDate = result.dateLine !== "";
  return (
    <li className="list-row">
      <button ref={firstRef} type="button" aria-label={result.label} onClick={() => onOpen(result.id)}
        className="flex min-h-tap w-full flex-col px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
        <span className="line-clamp-2 whitespace-normal break-words text-md text-text">
          <Marked parts={result.textParts} />
        </span>
        {(hasSource || hasDate) && (
          <span className="mt-0.5 flex flex-wrap items-baseline gap-x-1">
            {hasSource && (
              <span className="line-clamp-2 min-w-0 whitespace-normal break-words text-md text-text-secondary">
                <Marked parts={result.sourceParts} />
              </span>
            )}
            {hasSource && hasDate && (
              <span aria-hidden="true" className="text-xs text-text-tertiary">·</span>
            )}
            {hasDate && (
              <span className="whitespace-nowrap text-xs text-text-tertiary">
                {result.dateLine}
              </span>
            )}
          </span>
        )}
      </button>
    </li>
  );
}

type KnownProject = { id: number; name: string; life?: Project["life"] };

export function SearchPanel({ open, onClose, project = null, ask = null, onOpenProject }: {
  open: boolean;
  onClose: () => void;
  project?: { id: number; name: string } | null;
  /** Words to look for at once, from the command box. */
  ask?: string | null;
  onOpenProject?: (id: number) => void;
}) {
  const [state, dispatch] = useReducer(searchReducer, null, () => initialSearchState(project || ask !== null ? null : searchStore.read()));
  const [filters, setFilters] = useState<SearchFilterSelection>(() =>
    project ? chooseProjectFilter(NO_FILTERS, project.id) : NO_FILTERS);
  const [recent, setRecent] = useState<string[]>(() => recentSearchStore.read());
  const [knownProjects, setKnownProjects] = useState<KnownProject[]>(() =>
    project ? [{ id: project.id, name: project.name }] : []);
  const [projectOpen, setProjectOpen] = useState(false);
  /** The server narrowed what is here. */
  const [narrowed, setNarrowed] = useState(project !== null);
  /** Counts the searches, so that an answer that comes late never takes the place of a newer one. */
  const turn = useRef(0);
  const desk = useDesk();
  const searchInput = useRef<HTMLInputElement>(null);
  const projectMenu = useRef<HTMLDivElement>(null);
  const projectTrigger = useRef<HTMLButtonElement>(null);
  const projectItems = useRef<(HTMLButtonElement | null)[]>([]);
  const scopedProject = useRef<number | null>(project ? project.id : null);
  const openedProject = useRef<number | null>(project ? project.id : null);
  const online = useOnline();
  const loading = online && state.loading;
  const shownLoading = useShownLoading(loading);
  const baseHits = state.hits ?? [];
  const filteredHits = state.hits === null ? null : applySearchFilters(state.hits, filters);
  const displayState = filteredHits === state.hits ? state : { ...state, hits: filteredHits };
  const surface = searchSurface({
    online,
    state: loading || (shownLoading && state.error === null)
      ? { ...displayState, loading: true }
      : displayState,
    total: baseHits.length,
    projects: knownProjects,
    chosenProjects: filters.projects,
  });
  const why = searchFindReason(state, online) ?? undefined;
  const firstResult = useRef<HTMLButtonElement>(null);
  const hasResults = surface.kind === "one" || surface.kind === "many";
  const blank = state.query.trim() === "";
  const showRecent = blank && online && !state.loading;
  const part = narrowed || state.more === true;
  const showFilters = !blank && (baseHits.length > 0 || filters.projects.length > 0 || filters.kinds.length > 0)
    && surface.kind !== "loading" && surface.kind !== "error" && surface.kind !== "offline";
  const row = filterRow(baseHits, knownProjects, filters);
  const projectOptions = part
    ? knownProjects.map(({ id, name }) => ({ id, name, count: null }))
    : row.project.options;
  const projectVisible = row.project.visible || (part && projectOptions.length > 1);
  const searched = state.hits !== null;
  const narrowing = narrowingWords(filters, knownProjects);

  useEffect(() => {
    if (open) setRecent(recentSearchStore.read());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (project) {
      setFilters(chooseProjectFilter(NO_FILTERS, project.id));
      setKnownProjects((current) => current.some((entry) => entry.id === project.id)
        ? current
        : [...current, { id: project.id, name: project.name }]);
      scopedProject.current = project.id;
    } else {
      if (openedProject.current !== null) setFilters(NO_FILTERS);
      scopedProject.current = null;
    }
    openedProject.current = project ? project.id : null;
    setProjectOpen(false);
    searchInput.current?.focus();
  }, [open, project?.id, project?.name]);

  useEffect(() => {
    if (!projectOpen || !desk) return;
    const outside = (e: PointerEvent) => {
      if (!projectMenu.current?.contains(e.target as Node)) setProjectOpen(false);
    };
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setProjectOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [projectOpen, desk]);

  useEffect(() => {
    if (!projectOpen || !desk) return;
    if (projectOptions.length === 0) return;
    const chosenAt = projectOptions.findIndex((option) => option.id === row.project.selectedId);
    projectItems.current[Math.max(0, chosenAt)]?.focus();
    // Focus the chosen project once when the menu opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectOpen, desk]);

  useEffect(() => {
    if (!searched) return;
    let cancelled = false;
    api.projects().then((reply) => {
      if (!cancelled) setKnownProjects(reply.projects);
    }).catch(() => {
      // Project names are a convenience; the chips still show their counts.
    });
    return () => {
      cancelled = true;
    };
  }, [searched]);

  /** `typing`: it was not asked for with a press. What is on the screen stays until the answer is there, and it is no recent search. */
  const runSearch = async (raw: string, narrow = filters, typing = false) => {
    if (!online) return;
    const query = raw.trim();
    if (!query) return;
    setProjectOpen(false);
    if (!typing) {
      dispatch({ type: "query", value: raw });
      dispatch({ type: "start" });
    }
    const mine = ++turn.current;
    const projectId = scopedProject.current;
    try {
      let found = await api.search(query, projectId);
      if (mine !== turn.current) return;
      if (projectId === null) searchStore.save(query, found.hits, found.more);
      // Not all of them came, so the chosen kinds and project are looked for in the whole record.
      const again = found.more === true && (narrow.kinds.length > 0 || narrow.projects.length > 0);
      if (again) found = await api.search(query, narrow.projects[0] ?? null, narrow.kinds);
      if (mine !== turn.current) return;
      setNarrowed(again || projectId !== null);
      dispatch({ type: "found", hits: found.hits, more: found.more, asked: query });
      if (!typing) setRecent(recentSearchStore.add(query));
    } catch (err) {
      if (typing) return;
      if (mine === turn.current) dispatch({ type: "failed", error: (err as Error).message });
    }
  };

  useEffect(() => { if (ask !== null) void runSearch(ask); }, []);
  // It is found while it is typed.
  useEffect(() => {
    const words = state.query.trim();
    if (!open || !online || words.length < 3 || words === state.asked) return;
    const timer = setTimeout(() => { void runSearch(state.query, filters, true); }, 250);
    return () => clearTimeout(timer);
  }, [state.query, open, online]);

  const narrowTo = (next: SearchFilterSelection) => {
    setFilters(next);
    if (part) void runSearch(state.asked ?? state.query, next);
  };

  const find = (e?: FormEvent) => {
    e?.preventDefault();
    void runSearch(state.query);
  };

  const clearRecent = () => {
    recentSearchStore.clear();
    setRecent([]);
  };

  const openResult = (id: number) => {
    if (state.asked) recentSearchStore.add(state.asked);
    onClose();
    openItem(id);
  };

  const openProjectResult = (id: number) => {
    onClose();
    if (onOpenProject) onOpenProject(id);
    else {
      pushAddress(projectPageAddress(id));
      window.dispatchEvent(new PopStateEvent("popstate"));
      window.scrollTo(0, 0);
    }
  };

  const askInChat = () => {
    onClose();
    pushAddress("/chat");
    window.dispatchEvent(new PopStateEvent("popstate"));
    window.scrollTo(0, 0);
  };

  const jumpToFirst = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== "ArrowDown" || e.altKey || e.ctrlKey || e.metaKey) return;
    if (surface.kind !== "one" && surface.kind !== "many") return;
    e.preventDefault();
    firstResult.current?.focus();
  };

  const projectMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = projectItems.current;
    const count = projectOptions.length;
    if (count === 0) return;
    const current = items.findIndex((el) => el === document.activeElement);
    if (e.key === "Escape") {
      e.preventDefault();
      setProjectOpen(false);
      projectTrigger.current?.focus();
      return;
    }
    if (e.key === "Tab") {
      setProjectOpen(false);
      return;
    }
    let next: number;
    if (e.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % count;
    else if (e.key === "ArrowUp") next = current < 0 ? count - 1 : (current - 1 + count) % count;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = count - 1;
    else return;
    e.preventDefault();
    items[next]?.focus();
  };

  const chooseProject = (id: number) => {
    if (scopedProject.current !== null && scopedProject.current !== id) {
      scopedProject.current = null;
    }
    setProjectOpen(false);
    narrowTo(chooseProjectFilter(filters, id));
  };

  const clearProject = () => {
    setProjectOpen(false);
    scopedProject.current = null;
    narrowTo(clearProjectFilter(filters));
  };

  const projectFilter = projectVisible ? (
    <div key="project" role="group" aria-label="Filter by project" className="shrink-0">
      <div className={cx(
        "inline-flex items-stretch rounded-pill border transition-colors duration-fast ease-out",
        row.project.selected
          ? "border-border-strong bg-surface-selected text-text"
          : "border-border bg-surface text-text-secondary",
      )}>
        <button ref={projectTrigger} type="button"
          aria-haspopup={desk ? "menu" : "dialog"} aria-expanded={projectOpen}
          onClick={() => setProjectOpen((open) => !open)}
          className={cx(
            "inline-flex min-h-tap min-w-tap items-center gap-1 rounded-pill px-3 text-sm transition-colors duration-fast ease-out focus-visible:-outline-offset-2 enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected",
            row.project.selected ? "text-text" : "text-text-secondary",
          )}>
          <span className="min-w-0 max-w-48 truncate">{row.project.label}</span>
          <ChevronDown aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
        </button>
        {row.project.selected && (
          <button type="button" aria-label={row.project.clearLabel} onClick={clearProject}
            className="inline-flex min-h-tap min-w-tap items-center justify-center rounded-pill px-2 text-text-secondary transition-colors duration-fast ease-out focus-visible:-outline-offset-2 enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected">
            <X aria-hidden className="size-4" strokeWidth={1.75} />
          </button>
        )}
      </div>
    </div>
  ) : null;
  const filterControls = [
    ...(projectFilter && row.project.selected ? [projectFilter] : []),
    ...row.kinds.map((chip) => (
      <FilterChip key={chip.kind} label={chip.label} count={part ? null : chip.count} pressed={chip.selected}
        onSelect={() => narrowTo(toggleKindFilter(filters, chip.kind))} />
    )),
    ...(projectFilter && !row.project.selected ? [projectFilter] : []),
  ];

  return (
    <>
    <Sheet open={open} title="Find in your record" onClose={onClose}>
      <form onSubmit={find} onKeyDown={jumpToFirst} role="search" className="mb-4 flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-tertiary" strokeWidth={1.75} />
          <input ref={searchInput} type="search" aria-label="Find in your record" placeholder="What did I decide about…" value={state.query}
            onChange={(e) => dispatch({ type: "query", value: e.target.value })} enterKeyHint="search" autoFocus
            className={cx(fieldBase, "h-tap border-border-control pl-9 lg:h-9")} />
        </div>
        <Button type="submit" look="primary" disabled={why !== undefined} why={why} waiting={state.loading && state.query.trim() === state.asked}>Find</Button>
      </form>
      {showFilters && (
        <div ref={projectMenu} className="relative mb-4">
          <div role="group" aria-label="Filter by kind"
            className="search-filter-row -mx-4 flex flex-nowrap items-center gap-2 overflow-x-auto px-4">
            {filterControls}
          </div>
          {desk && projectOpen && projectVisible && (
            <div role="menu" aria-label="Filter by project" onKeyDown={projectMenuKeyDown}
              className="absolute right-4 top-full z-30 mt-2 flex max-h-96 max-w-80 min-w-48 flex-col gap-1 overflow-y-auto rounded-card bg-surface-raised p-1 shadow-menu">
              {projectOptions.map((option, index) => (
                <button key={option.id} type="button" role="menuitemradio"
                  aria-checked={option.id === row.project.selectedId} tabIndex={-1}
                  ref={(el) => { projectItems.current[index] = el; }}
                  onClick={() => { chooseProject(option.id); projectTrigger.current?.focus(); }}
                  onMouseDown={(e) => e.preventDefault()}
                  className={cx(
                    "flex min-h-tap w-full items-center justify-between gap-3 rounded-control px-3 py-2 text-left text-sm transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2",
                    option.id === row.project.selectedId
                      ? "bg-surface-selected text-text"
                      : "text-text-secondary",
                  )}>
                  <span className="min-w-0 truncate">{option.name}</span>
                  <span className="shrink-0 font-mono tabular text-xs text-text-tertiary">{option.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <p role="status" className="sr-only">{showRecent ? "" : searchAnnouncement(surface)}</p>
      {showRecent && recent.length > 0 && (
        <section aria-label={RECENT_SEARCH_LABEL}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-text-secondary">{RECENT_SEARCH_LABEL}</h2>
            <Button look="quiet" onClick={clearRecent}>{RECENT_CLEAR_LABEL}</Button>
          </div>
          <ListGroup label={RECENT_SEARCH_LABEL}>
            {recent.map((query) => (
              <ListRow key={query} title={query} onClick={() => void runSearch(query)} />
            ))}
          </ListGroup>
        </section>
      )}
      {!showRecent && (
        <>
          {surface.kind === "loading" && shownLoading && (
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
              <ListRow title={wrapTitle(surface.title)}
                line={bodyWords(narrowing === "" ? surface.body : `Not in ${narrowing}. Take a filter off, or try other words.`)}
                trailing={<Button look="secondary" icon={MessageSquare} onClick={askInChat}>Ask in Chat</Button>} />
            </ListGroup>
          )}
          {hasResults && (
            <>
              {surface.projects.length > 0 && (
                <section aria-label={SEARCH_PROJECTS_TITLE} className="mb-6">
                  <SectionHeader title={SEARCH_PROJECTS_TITLE} />
                  <ListGroup label={SEARCH_PROJECTS_TITLE}>
                    {surface.projects.map((project) => (
                      <li key={project.id} className="list-row">
                        <button type="button" aria-label={project.label}
                          onClick={() => openProjectResult(project.id)}
                          className="flex min-h-tap w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2">
                          <span className="min-w-0 truncate text-md text-text">{project.name}</span>
                          {project.lifeWords !== "" && (
                            <span className="shrink-0 text-sm text-text-secondary">{project.lifeWords}</span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ListGroup>
                </section>
              )}
              {surface.results.length > 0 && (
                <p className="mb-4 min-w-0 max-w-full break-words text-md text-text-secondary">{part ? partCount(surface.results.length, state.more === true, filters, knownProjects) : row.count}</p>
              )}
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
        </>
      )}
      {open && <div aria-hidden className="sheet-foot -mb-4 lg:hidden" />}
    </Sheet>
    {!desk && (
      <Sheet open={projectOpen && projectVisible} title="Project" onClose={() => setProjectOpen(false)}>
        <ListGroup label="Filter by project">
          {projectOptions.map((option) => (
            <ListRow key={option.id} title={option.name} selected={option.id === row.project.selectedId}
              trailing={<span className="font-mono tabular text-xs text-text-tertiary">{option.count}</span>}
              onClick={() => chooseProject(option.id)} />
          ))}
        </ListGroup>
      </Sheet>
    )}
    </>
  );
}
