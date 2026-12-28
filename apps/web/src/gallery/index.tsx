// The gallery: every surface in every state, with made-up data and no server.
import { useEffect, useLayoutEffect, useState } from "react";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button, ListGroup, ListRow, SectionHeader, Segmented, cx, fieldBase, useDesk } from "../ui.tsx";
import { applyChoice } from "../theme.ts";
import { isTypingTarget } from "../keys.ts";
import { installFakeFetch } from "./fake-fetch.ts";
import type { Reply } from "./fake-fetch.ts";
import {
  PICKER_NEXT_LABEL,
  PICKER_PREVIOUS_LABEL,
  PICKER_STATE_LABEL,
  PICKER_SURFACE_LABEL,
  PICKER_WALK_LABEL,
  pickerAnnouncement,
  pickerItems,
  pickerKeyStep,
  pickerNeighbours,
  pickerPlace,
  pickerStep,
  pickerTitle,
} from "./picker-model.ts";

interface IndexedEntry {
  surface: string;
  state: string;
  note?: string;
  replies: Record<string, Reply>;
  render: () => ReactNode;
}

interface Surface {
  name: string;
  entries: IndexedEntry[];
}

const modules = import.meta.glob<{ entries?: IndexedEntry[] }>("./*-entries.tsx", { eager: true });

function readEntries(): IndexedEntry[] {
  const all: IndexedEntry[] = [];
  for (const mod of Object.values(modules)) {
    for (const entry of mod.entries ?? []) all.push(entry);
  }
  return all;
}

function bySurface(entries: IndexedEntry[]): Surface[] {
  const surfaces: Surface[] = [];
  for (const entry of entries) {
    let surface = surfaces.find((item) => item.name === entry.surface);
    if (!surface) {
      surface = { name: entry.surface, entries: [] };
      surfaces.push(surface);
    }
    surface.entries.push(entry);
  }
  return surfaces;
}

const SURFACES = bySurface(readEntries());
const ITEMS = pickerItems(SURFACES);
const NO_PLACE = { surface: "", state: "" };

const WIDTHS = [
  { value: "phone" as const, label: "Phone" },
  { value: "desk" as const, label: "Desk" },
];

const THEMES = [
  { value: "light" as const, label: "Light" },
  { value: "dark" as const, label: "Dark" },
];

const PICKER_CLASS = cx(
  fieldBase,
  "h-tap min-w-0 active:bg-surface-selected",
);

export function Gallery() {
  const [place, setPlace] = useState(() => pickerPlace(SURFACES, "", "") ?? NO_PLACE);
  const [width, setWidth] = useState<"phone" | "desk">("phone");
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
  const desk = useDesk();

  const resolved = pickerPlace(SURFACES, place.surface, place.state) ?? NO_PLACE;
  const surface = SURFACES.find((item) => item.name === resolved.surface);
  const entry = surface?.entries.find((item) => item.state === resolved.state);
  const walk = pickerNeighbours(ITEMS, resolved);

  useLayoutEffect(() => {
    if (!entry) return;
    return installFakeFetch(entry.replies);
  }, [entry]);

  const choosePlace = (nextSurface: string, nextState: string) => {
    setPlace(pickerPlace(SURFACES, nextSurface, nextState) ?? resolved);
  };

  const chooseSurface = (name: string) => {
    setPlace(pickerPlace(SURFACES, name, "") ?? resolved);
  };

  const step = (direction: -1 | 1) => {
    const next = pickerStep(ITEMS, resolved, direction);
    if (next) setPlace(next);
  };

  useEffect(() => {
    if (!desk) return;
    const onKey = (event: KeyboardEvent) => {
      const direction = pickerKeyStep({
        key: event.key,
        mod: event.metaKey || event.ctrlKey,
        alt: event.altKey,
        shift: event.shiftKey,
        defaultPrevented: event.defaultPrevented,
      }, { desk, typing: isTypingTarget(event.target) });
      if (direction === 0) return;
      const next = pickerStep(ITEMS, resolved, direction);
      if (!next) return;
      event.preventDefault();
      setPlace(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [desk, resolved.surface, resolved.state]);

  const pickTheme = (next: "light" | "dark") => {
    applyChoice(next);
    setTheme(next);
  };

  const surfaceRows = (
    <ListGroup label="Surfaces">
      {SURFACES.map((item) => (
        <ListRow key={item.name} title={item.name} selected={item.name === resolved.surface}
          onClick={() => chooseSurface(item.name)} />
      ))}
    </ListGroup>
  );

  const stateRows = surface ? (
    <ListGroup label="States">
      {surface.entries.map((item) => (
        <ListRow key={item.state} title={item.state} line={item.note}
          selected={item.state === resolved.state}
          onClick={() => choosePlace(surface.name, item.state)} />
      ))}
    </ListGroup>
  ) : null;

  return (
    <div className="min-h-full bg-canvas text-text">
      <header className="sticky top-0 z-10 border-b border-border bg-canvas">
        <div className="flex min-h-top-bar items-center px-gutter py-2">
          <div className="min-w-0">
            <h1 className="text-lg">Gallery</h1>
            <p className="text-sm text-text-secondary">Everything here is made up.</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 border-t border-border px-gutter py-2 lg:hidden">
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-sm font-medium text-text">{PICKER_SURFACE_LABEL}</span>
            <select value={resolved.surface} disabled={SURFACES.length === 0}
              onChange={(event) => chooseSurface(event.target.value)}
              className={PICKER_CLASS}>
              {SURFACES.map((item) => (
                <option key={item.name} value={item.name}>{item.name}</option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1">
            <span className="text-sm font-medium text-text">{PICKER_STATE_LABEL}</span>
            <select value={resolved.state} disabled={!surface}
              onChange={(event) => choosePlace(resolved.surface, event.target.value)}
              className={PICKER_CLASS}>
              {(surface?.entries ?? []).map((item) => (
                <option key={item.state} value={item.state}>{item.state}</option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <div className="lg:flex">
        <aside aria-label="Surfaces and states"
          className="hidden shrink-0 flex-col gap-4 border-r border-border px-4 py-6 lg:flex lg:w-side-bar">
          <div>
            <SectionHeader title="Surfaces" />
            {surfaceRows}
          </div>
          <div>
            <SectionHeader title="States" />
            {stateRows}
          </div>
        </aside>

        <main className="min-w-0 flex-1 px-gutter pb-8 pt-4 lg:px-8 lg:pt-6">
          <div className="flex flex-wrap items-center gap-4">
            <Segmented label="Width" value={width} onChange={setWidth} options={WIDTHS} />
            <Segmented label="Theme" value={theme} onChange={pickTheme} options={THEMES} />
          </div>

          {entry ? (
            <>
              <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg">{pickerTitle(walk.current)}</h2>
                  {entry.note && <p className="mt-1 text-md text-text-secondary">{entry.note}</p>}
                </div>
                <nav aria-label={PICKER_WALK_LABEL} className="flex shrink-0 items-center gap-2">
                  <Button look="secondary" icon={ChevronLeft} onClick={() => step(-1)}>
                    {PICKER_PREVIOUS_LABEL}
                  </Button>
                  <span className="font-mono tabular text-sm text-text-secondary">
                    {walk.position} of {walk.total}
                  </span>
                  <Button look="secondary" icon={ChevronRight} onClick={() => step(1)}>
                    {PICKER_NEXT_LABEL}
                  </Button>
                </nav>
              </div>
              <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
                {pickerAnnouncement(walk.current)}
              </p>
              <div key={`${resolved.surface}:${resolved.state}`}
                className={cx(
                  "mx-auto mt-4 w-full overflow-hidden rounded-card border border-border bg-canvas p-2",
                  width === "phone" ? "max-w-form" : "max-w-content",
                  "[&_main]:min-h-0 [&_main]:py-0",
                )}>
                {entry.render()}
              </div>
            </>
          ) : (
            <p className="mt-6 text-md text-text-secondary">No surfaces yet.</p>
          )}
        </main>
      </div>
    </div>
  );
}
