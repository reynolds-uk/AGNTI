// The gallery: every surface in every state, with made-up data and no server.
import { useLayoutEffect, useState } from "react";
import type { ReactNode } from "react";
import { Button, ListGroup, ListRow, SectionHeader, Segmented, cx } from "../ui.tsx";
import { Sheet } from "../overlays.tsx";
import { applyChoice } from "../theme.ts";
import { installFakeFetch } from "./fake-fetch.ts";
import type { Reply } from "./fake-fetch.ts";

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

const WIDTHS = [
  { value: "phone" as const, label: "Phone" },
  { value: "desk" as const, label: "Desk" },
];

const THEMES = [
  { value: "light" as const, label: "Light" },
  { value: "dark" as const, label: "Dark" },
];

export function Gallery() {
  const [surfaceName, setSurfaceName] = useState(() => SURFACES[0]?.name ?? "");
  const [stateName, setStateName] = useState(() => SURFACES[0]?.entries[0]?.state ?? "");
  const [width, setWidth] = useState<"phone" | "desk">("phone");
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
  const [menuOpen, setMenuOpen] = useState(false);

  const surface = SURFACES.find((item) => item.name === surfaceName) ?? SURFACES[0];
  const entry = surface?.entries.find((item) => item.state === stateName) ?? surface?.entries[0];

  useLayoutEffect(() => {
    if (!entry) return;
    return installFakeFetch(entry.replies);
  }, [entry]);

  const chooseSurface = (name: string) => {
    setSurfaceName(name);
    const next = SURFACES.find((item) => item.name === name);
    setStateName(next?.entries[0]?.state ?? "");
  };

  const chooseState = (nextSurface: string, nextState: string) => {
    setSurfaceName(nextSurface);
    setStateName(nextState);
    setMenuOpen(false);
  };

  const pickTheme = (next: "light" | "dark") => {
    applyChoice(next);
    setTheme(next);
  };

  const surfaceRows = (
    <ListGroup label="Surfaces">
      {SURFACES.map((item) => (
        <ListRow key={item.name} title={item.name} selected={item.name === surface?.name}
          onClick={() => chooseSurface(item.name)} />
      ))}
    </ListGroup>
  );

  const stateRows = surface ? (
    <ListGroup label="States">
      {surface.entries.map((item) => (
        <ListRow key={item.state} title={item.state} line={item.note}
          selected={item.state === entry?.state}
          onClick={() => chooseState(surface.name, item.state)} />
      ))}
    </ListGroup>
  ) : null;

  return (
    <div className="min-h-full bg-canvas text-text">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-canvas px-gutter py-2">
        <p className="min-w-0 flex-1 text-sm font-medium text-text">Gallery. Everything here is made up.</p>
        <div className="lg:hidden">
          <Button look="secondary" onClick={() => setMenuOpen(true)}>Surfaces</Button>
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

        <main className="min-w-0 flex-1 px-gutter py-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-4">
            <Segmented label="Width" value={width} onChange={setWidth} options={WIDTHS} />
            <Segmented label="Theme" value={theme} onChange={pickTheme} options={THEMES} />
          </div>

          {entry ? (
            <>
              <div className="mt-6 flex flex-col gap-1">
                <h2 className="text-lg">{entry.surface}: {entry.state}</h2>
                {entry.note && <p className="text-md text-text-secondary">{entry.note}</p>}
              </div>
              <div key={`${entry.surface}:${entry.state}`}
                className={cx("mx-auto mt-4 w-full rounded-card border border-border bg-canvas p-gutter",
                  width === "phone" ? "max-w-form" : "max-w-content")}>
                {entry.render()}
              </div>
            </>
          ) : (
            <p className="mt-6 text-md text-text-secondary">No surfaces yet.</p>
          )}
        </main>
      </div>

      <Sheet open={menuOpen} title="Surfaces and states" onClose={() => setMenuOpen(false)}>
        <div className="flex flex-col gap-4">
          <div>
            <SectionHeader title="Surfaces" />
            {surfaceRows}
          </div>
          <div>
            <SectionHeader title="States" />
            {stateRows}
          </div>
        </div>
      </Sheet>
    </div>
  );
}
