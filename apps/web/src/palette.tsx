// The command palette: one box that goes to a screen or sheet and searches the record.
// Design: the search field is the one clear thing first, with a plain label and a 44 px Close control.
// Design: the list is a listbox with the active option selected, scrolled into view, and announced.
// Design: rows keep rest, hover, pressed and focus states, and long fallback words wrap to two lines.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { Search, X } from "lucide-react";
import { IconButton, cx, fieldBase } from "./ui.tsx";
import { useFactory } from "./factory.tsx";
import { factoryEntryLine } from "./factory-model.ts";
import type { FactoryChoice } from "./factories-model.ts";
import {
  changePaletteQuery,
  clampPaletteActive,
  initialPaletteState,
  paletteAnnouncement,
  paletteKey,
  paletteNeedsSettings,
  paletteNeedsYouLoader,
  paletteProjectsLoader,
  paletteRows,
} from "./palette-model.ts";
import type {
  PaletteAction,
  PaletteNeedsYouJob,
  PaletteProject,
  PaletteRow,
  PaletteState,
} from "./palette-model.ts";
import { paletteFactoriesLoader } from "./palette-settings-model.ts";
import { useBackCloses } from "./sheet-back.ts";
import { usePaletteSettings } from "./system-hooks.ts";

const paletteFactories = paletteFactoriesLoader();
const paletteProjects = paletteProjectsLoader();
const paletteNeedsYou = paletteNeedsYouLoader();

/** Loads the factory list once when the palette opens and keeps it while the app is open. */
function usePaletteFactories(active: boolean): readonly FactoryChoice[] {
  const [factories, setFactories] = useState<readonly FactoryChoice[]>([]);
  useEffect(() => {
    if (!active) return;
    let live = true;
    void paletteFactories.load().then((next) => {
      if (live) setFactories(next);
    });
    return () => {
      live = false;
    };
  }, [active]);
  return factories;
}

/** Loads the project list once when the palette opens and keeps it while the app is open. */
function usePaletteProjects(active: boolean): readonly PaletteProject[] {
  const [projects, setProjects] = useState<readonly PaletteProject[]>([]);
  useEffect(() => {
    if (!active) return;
    let live = true;
    void paletteProjects.load().then((next) => {
      if (live) setProjects(next);
    });
    return () => {
      live = false;
    };
  }, [active]);
  return projects;
}

/** Loads the jobs that need an answer once when the palette opens and keeps them while the app is open. */
function usePaletteNeedsYou(active: boolean): readonly PaletteNeedsYouJob[] {
  const [jobs, setJobs] = useState<readonly PaletteNeedsYouJob[]>([]);
  useEffect(() => {
    if (!active) return;
    let live = true;
    void paletteNeedsYou.load().then((next) => {
      if (live) setJobs(next);
    });
    return () => {
      live = false;
    };
  }, [active]);
  return jobs;
}

function paletteStart(initialQuery?: string): PaletteState {
  if (initialQuery === undefined) return initialPaletteState();
  return changePaletteQuery(initialPaletteState(), initialQuery);
}

export function Palette({ open, onClose, onRun, initialQuery }: {
  open: boolean;
  onClose: () => void;
  onRun: (action: PaletteAction) => void;
  initialQuery?: string;
}) {
  const [state, setState] = useState<PaletteState>(() => paletteStart(initialQuery));
  const dialogRef = useRef<HTMLDialogElement>(null);
  useBackCloses(open, onClose);
  const openerRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const rawId = useId();
  const labelId = `${rawId}-label`;
  const inputId = `${rawId}-input`;
  const listId = `${rawId}-list`;
  const optionId = (index: number) => `${rawId}-option-${index}`;
  const factory = useFactory(open);
  const factoryReady = factory.error === null && factoryEntryLine(factory.reply) !== null;
  const factories = usePaletteFactories(open);
  const projects = usePaletteProjects(open);
  const needsYou = usePaletteNeedsYou(open);
  const settings = usePaletteSettings(open && paletteNeedsSettings(state.query));
  const baseOptions = useMemo(
    () => ({ factory: factoryReady, factories, settings, needsYou }),
    [factoryReady, factories, settings, needsYou],
  );
  const options = useMemo(() => ({ ...baseOptions, projects }), [baseOptions, projects]);
  const rows = useMemo(() => paletteRows(state.query, options), [state.query, options]);
  const active = clampPaletteActive(state.active, rows.length);
  const activeRow = rows[active] ?? null;

  useEffect(() => {
    if (!open) return;
    setState(paletteStart(initialQuery));
  }, [open, initialQuery]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        dialog.showModal();
      }
      inputRef.current?.focus();
    } else if (dialog.open) {
      dialog.close();
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener && opener.isConnected) opener.focus();
    }
  }, [open]);

  useEffect(() => () => {
    const dialog = dialogRef.current;
    if (dialog?.open) dialog.close();
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener && opener.isConnected) opener.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active, state.query]);

  const run = (action: PaletteAction) => {
    onRun(action);
  };

  const press = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    const result = paletteKey(state, event.key, options);
    if (result.kind === "close") {
      event.preventDefault();
      onClose();
      return;
    }
    if (result.kind === "run") {
      event.preventDefault();
      run(result.action);
      return;
    }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) event.preventDefault();
    if (result.state.active !== state.active) setState(result.state);
  };

  const choose = (row: PaletteRow) => {
    run(row.action);
  };

  return (
    <dialog ref={dialogRef} aria-labelledby={labelId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="dialog palette w-full max-w-none bg-transparent p-0 text-text open:block not-open:hidden">
      <div className="mx-auto w-full max-w-palette px-gutter py-gutter">
        <div className="overflow-hidden rounded-card border border-border bg-surface-raised shadow-sheet">
          <div className="flex items-center justify-between gap-2 pl-4 pr-1 pt-1 lg:hidden">
            <label id={labelId} htmlFor={inputId} className="min-w-0 text-md font-medium text-text">
              Search commands or your record
            </label>
            <IconButton icon={X} label="Close" onClick={onClose} />
          </div>
          <div className="px-4 pb-3 lg:p-0">
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 lg:left-4 -translate-y-1/2 text-text-tertiary" strokeWidth={1.75} />
              <input ref={inputRef} id={inputId} type="search" role="combobox"
                aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
                aria-activedescendant={activeRow ? optionId(active) : undefined}
                autoComplete="off" placeholder="Type what to find, do or ask" value={state.query}
                onChange={(event) => setState((prev) => changePaletteQuery(prev, event.target.value))}
                onKeyDown={press}
                className={cx(fieldBase, "h-tap border-border-control pl-9 lg:h-14 lg:rounded-none lg:border-0 lg:bg-transparent lg:pl-11 lg:text-lg lg:hover:border-transparent lg:focus:border-transparent lg:focus:outline-none focus-visible:caret-accent")} />
            </div>
          </div>
          <p role="status" className="sr-only">{paletteAnnouncement(rows, active)}</p>
          <ul id={listId} role="listbox" aria-label="Commands"
            className="max-h-80 overflow-y-auto lg:max-h-[56dvh] border-t border-border p-1">
            {rows.map((row, index) => {
              const selected = index === active;
              return (
                <li key={row.id} role="none">
                  <button ref={(element) => { optionRefs.current[index] = element; }}
                    id={optionId(index)} type="button" role="option" aria-selected={selected}
                    tabIndex={-1} onClick={() => choose(row)} onMouseEnter={() => setState((prev) => ({ ...prev, active: index }))}
                    className={cx(
                      "flex min-h-tap w-full items-center gap-3 pointer-fine:lg:min-h-10 rounded-control px-3 py-2 text-left",
                      "transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2",
                      selected && "bg-surface-selected",
                    )}>
                    <span className="min-w-0 flex-1 lg:flex lg:items-baseline lg:justify-between lg:gap-6">
                      <span className={cx(
                        "block min-w-0 text-md text-text",
                        row.singleLine === true
                          ? "truncate"
                          : "line-clamp-2 whitespace-normal break-words",
                      )}>{row.label}</span>
                      <span className={cx(
                        "block min-w-0 text-sm text-text-secondary lg:max-w-1/2 lg:shrink-0",
                        row.singleLine === true
                          ? "truncate"
                          : "line-clamp-2 whitespace-normal break-words",
                      )}>{row.detail}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </dialog>
  );
}
