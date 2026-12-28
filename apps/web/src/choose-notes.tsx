// Choose notes: find notes in the record and tick the ones a job may read. A sheet on a phone, a side panel on a desk.
// Design: a tick counts at once, so Done, Close and Esc all mean the same and no choice is ever lost.
// Design: the count sits beside Done, in reach of a thumb and always in view.
// Design: on a phone the sheet keeps one height, so the search field stays put and clear of the keyboard as results come.
// Design: with nothing typed the sheet shows what is chosen, ticked, so a choice can be undone without a search.
import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, Ref } from "react";
import { Check, Search } from "lucide-react";
import { api } from "./api.ts";
import {
  CHOOSE_BLANK_WHY,
  CHOOSE_CHOSEN_LABEL,
  CHOOSE_DONE_LABEL,
  CHOOSE_FIELD_LABEL,
  CHOOSE_FIND_LABEL,
  CHOOSE_FULL_LINE,
  CHOOSE_MORE_LINE,
  CHOOSE_OFFLINE_WHY,
  CHOOSE_PLACEHOLDER,
  CHOOSE_TITLE,
  chooseAnnouncement,
  chooseRowLabel,
  chooseSurface,
  chosenWords,
} from "./choose-notes-model.ts";
import type { ChooseRow } from "./choose-notes-model.ts";
import { MAX_NOTES } from "./job-notes-model.ts";
import type { ChosenNote } from "./job-notes-model.ts";
import { Sheet } from "./overlays.tsx";
import { initialSearchState, searchReducer } from "./search-model.ts";
import type { SearchAction, SearchState } from "./search-model.ts";
import {
  Button,
  ErrorState,
  ListGroup,
  ListRow,
  SectionHeader,
  SkeletonRows,
  cx,
  fieldBase,
  useOnline,
} from "./ui.tsx";
import { useShownLoading } from "./use-shown-loading.ts";

function NoteRow({ row, fullId, firstRef, onToggle }: {
  row: ChooseRow;
  /** The line that says ten is the most, while it is on the sheet. */
  fullId?: string;
  firstRef?: Ref<HTMLButtonElement>;
  onToggle: () => void;
}) {
  return (
    <li className="list-row">
      <button ref={firstRef} type="button" role="checkbox" aria-checked={row.chosen}
        aria-label={chooseRowLabel(row)} aria-disabled={row.off || undefined}
        aria-describedby={row.off && row.note.problem === null ? fullId : undefined}
        onClick={() => { if (!row.off) onToggle(); }}
        className="flex min-h-tap w-full items-start gap-3 px-4 py-3 text-left transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2 aria-disabled:cursor-not-allowed aria-disabled:hover:bg-surface aria-disabled:active:bg-surface">
        <span aria-hidden className={cx("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-inner border",
          row.chosen ? "border-action bg-action text-action-text" : row.off ? "border-border" : "border-border-control")}>
          {row.chosen && <Check className="size-4" strokeWidth={2} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cx("line-clamp-2 break-words text-md", row.off ? "text-text-secondary" : "text-text")}>
            {row.parts.map((part, index) => part.match
              ? <mark key={index} className="rounded-inner bg-accent-bg text-text">{part.text}</mark>
              : <span key={index}>{part.text}</span>)}
          </span>
          {row.line !== "" && <span className="line-clamp-2 break-words text-sm text-text-secondary">{row.line}</span>}
          {row.note.problem !== null && <span className="block break-words text-sm text-danger">{row.note.problem}</span>}
        </span>
      </button>
    </li>
  );
}

export function ChooseNotesSheet({ open, chosen, onAdd, onTakeOut, onClose, initialQuery }: {
  open: boolean;
  chosen: readonly ChosenNote[];
  onAdd: (note: ChosenNote) => void;
  onTakeOut: (id: number) => void;
  onClose: () => void;
  /** Gallery-only: a search that runs as the sheet opens. */
  initialQuery?: string;
}) {
  const [state, setState] = useState<SearchState>(() => initialSearchState());
  const [listed, setListed] = useState<readonly ChosenNote[]>(chosen);
  const act = (action: SearchAction) => setState((current) => searchReducer(current, action));
  const inputRef = useRef<HTMLInputElement>(null);
  const firstRow = useRef<HTMLButtonElement>(null);
  const asked = useRef(0);
  const fullId = useId();
  const online = useOnline();
  const shownLoading = useShownLoading(online && state.loading);
  const surface = chooseSurface({
    online,
    state: shownLoading && state.error === null ? { ...state, loading: true } : state,
    chosen,
    listed,
  });
  const why = !online ? CHOOSE_OFFLINE_WHY : state.query.trim() === "" ? CHOOSE_BLANK_WHY : undefined;
  const full = chosen.length >= MAX_NOTES;

  const find = async (words: string) => {
    const query = words.trim();
    if (!online || state.loading || query === "") return;
    asked.current += 1;
    const mine = asked.current;
    act({ type: "start" });
    try {
      const { hits } = await api.search(query);
      if (mine === asked.current) act({ type: "found", hits });
    } catch (cause) {
      if (mine !== asked.current) return;
      act({ type: "failed", error: cause instanceof Error && cause.message ? cause.message : "The search did not run." });
    }
  };

  // Every opening starts with an empty search, and closing drops whatever was found.
  useEffect(() => {
    if (open) {
      setListed(chosen);
      return;
    }
    asked.current += 1;
    setState(initialSearchState());
    // Only the moment of opening counts: a tick must not take its own row away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const toggle = (row: ChooseRow) => {
    if (row.chosen) {
      onTakeOut(row.note.id);
      return;
    }
    setListed((current) => current.some((note) => note.id === row.note.id) ? current : [...current, row.note]);
    onAdd(row.note);
  };

  useEffect(() => {
    if (!open || initialQuery === undefined) return;
    act({ type: "query", value: initialQuery });
    void find(initialQuery);
    // The gallery's search runs once, as the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialQuery]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // On a touch screen the keyboard goes away, so it does not cover what was found.
    if (state.query.trim() !== "" && window.matchMedia("(pointer: coarse)").matches) inputRef.current?.blur();
    void find(state.query);
  };

  const toFirst = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== "ArrowDown" || event.altKey || event.ctrlKey || event.metaKey || !firstRow.current) return;
    event.preventDefault();
    firstRow.current.focus();
  };

  const rows = (list: ChooseRow[], label: string) => (
    <ListGroup label={label}>
      {list.map((row, index) => (
        <NoteRow key={row.note.id} row={row} fullId={full ? fullId : undefined}
          firstRef={index === 0 ? firstRow : undefined}
          onToggle={() => toggle(row)} />
      ))}
    </ListGroup>
  );

  return (
    <Sheet open={open} title={CHOOSE_TITLE} onClose={onClose}
      footer={(
        <div className="flex w-full items-center justify-between gap-3">
          <p role="status" className="font-mono tabular text-sm text-text-secondary">{chosenWords(chosen.length)}</p>
          <Button onClick={onClose}>{CHOOSE_DONE_LABEL}</Button>
        </div>
      )}>
      <div className="min-h-[60dvh] pt-1 lg:min-h-0">
        <form role="search" onSubmit={submit} onKeyDown={toFirst} className="mb-4 flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-tertiary" strokeWidth={1.75} />
            <input ref={inputRef} type="search" aria-label={CHOOSE_FIELD_LABEL} placeholder={CHOOSE_PLACEHOLDER}
              value={state.query} autoComplete="off" enterKeyHint="search"
              onChange={(event) => act({ type: "query", value: event.target.value })}
              className={cx(fieldBase, "h-tap border-border-control pl-9 lg:h-9")} />
          </div>
          <Button type="submit" look="secondary" disabled={why !== undefined} why={why} waiting={online && state.loading}>
            {CHOOSE_FIND_LABEL}
          </Button>
        </form>
        <p role="status" className="sr-only">{chooseAnnouncement(surface)}</p>
        {full && surface.kind !== "offline" && (
          <p id={fullId} role="status" className="mb-4 break-words text-md text-text">{CHOOSE_FULL_LINE}</p>
        )}
        {surface.kind === "offline" && (
          <ListGroup label={CHOOSE_TITLE}>
            <ListRow title={<span className="line-clamp-2 whitespace-normal break-words">{surface.title}</span>}
              line={<span className="break-words text-md">{surface.body}</span>} />
          </ListGroup>
        )}
        {surface.kind === "loading" && shownLoading && <SkeletonRows rows={3} label={surface.label} />}
        {surface.kind === "error" && (
          <ErrorState title={surface.title} reason={surface.reason} onRetry={() => { void find(state.query); }} />
        )}
        {surface.kind === "empty" && (
          <ListGroup label={CHOOSE_TITLE}>
            <ListRow title={<span className="line-clamp-2 whitespace-normal break-words">{surface.title}</span>}
              line={<span className="break-words text-md">{surface.body}</span>} />
          </ListGroup>
        )}
        {surface.kind === "idle" && (
          <div className="flex flex-col gap-4">
            <p className="break-words text-md text-text-secondary">{surface.line}</p>
            {surface.rows.length > 0 && (
              <section aria-label={CHOOSE_CHOSEN_LABEL}>
                <SectionHeader title={CHOOSE_CHOSEN_LABEL} count={chosen.length} />
                {rows(surface.rows, CHOOSE_CHOSEN_LABEL)}
              </section>
            )}
          </div>
        )}
        {surface.kind === "found" && (
          <section aria-label="Notes found">
            <SectionHeader title="Found" count={surface.rows.length} />
            {rows(surface.rows, "Notes found")}
            {surface.more && <p className="mt-2 break-words text-sm text-text-secondary">{CHOOSE_MORE_LINE}</p>}
          </section>
        )}
      </div>
    </Sheet>
  );
}
