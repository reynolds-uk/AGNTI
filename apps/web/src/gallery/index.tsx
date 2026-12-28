// The gallery: one surface at a time or all its states side by side, with made-up data and no server.
import { useEffect, useLayoutEffect, useState } from "react";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button, ListGroup, ListRow, SectionHeader, Segmented, cx, fieldBase } from "../ui.tsx";
import { applyChoice } from "../theme.ts";
import { replaceAddress } from "../address.ts";
import { isTypingTarget } from "../keys.ts";
import { usePanelRoom } from "../panel-room.ts";
import { installFakeFetch } from "./fake-fetch.ts";
import {
  FRAME_ASSET_SELECTOR,
  collectFrameAssets,
  galleryFrameAddress,
  galleryFrameDocument,
  galleryFrameName,
} from "./frame-doc-model.ts";
import type { Reply } from "./fake-fetch.ts";
import {
  GALLERY_BACK_LABEL,
  GALLERY_NOT_FOUND_TITLE,
  galleryHref,
  galleryPlace,
  readGalleryAddress,
} from "./address-model.ts";
import type { GalleryAddress, GalleryTheme, GalleryView, GalleryWidth } from "./address-model.ts";
import { Overview } from "./overview.tsx";
import type { OverviewTile } from "./overview-model.ts";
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
  lead?: boolean;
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

const WIDTHS = [
  { value: "phone" as const, label: "Phone" },
  { value: "desk" as const, label: "Desk" },
];

const THEMES = [
  { value: "light" as const, label: "Light" },
  { value: "dark" as const, label: "Dark" },
];

const VIEWS = [
  { value: "overview" as const, label: "Overview" },
  { value: "one" as const, label: "One state" },
  { value: "all" as const, label: "All states" },
];

const PICKER_CLASS = cx(
  fieldBase,
  "h-tap min-w-0 active:bg-surface-selected",
);

function documentTheme(): GalleryTheme {
  return typeof document !== "undefined" && document.documentElement.getAttribute("data-theme") === "dark"
    ? "dark"
    : "light";
}

function readWindowAddress(): GalleryAddress {
  const defaults = { view: "overview", theme: documentTheme(), width: "phone" } as const;
  if (typeof window === "undefined") return readGalleryAddress("", defaults);
  // Inside one of the gallery's own frames the state comes from the frame's name: the frame has no address.
  return galleryFrameAddress(window.name, window.location.protocol, defaults)
    ?? readGalleryAddress(window.location.search, defaults);
}

export function Gallery() {
  const [address, setAddress] = useState<GalleryAddress>(readWindowAddress);
  usePanelRoom();
  const place = galleryPlace(SURFACES, address);
  const resolved = place.kind === "state" ? place.address : address;
  const surface = place.kind === "state"
    ? SURFACES.find((item) => item.name === resolved.surface)
    : undefined;
  const entry = surface?.entries.find((item) => item.state === resolved.state);
  const walk = pickerNeighbours(ITEMS, resolved);
  const frameDocument = typeof document === "undefined"
    ? ""
    : galleryFrameDocument(collectFrameAssets(document.querySelectorAll(FRAME_ASSET_SELECTOR)), resolved.theme);

  useEffect(() => {
    const onPop = () => setAddress(readWindowAddress());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    applyChoice(resolved.theme);
  }, [resolved.theme]);

  const canonicalHref = place.kind === "state"
    ? galleryHref(place.address, typeof window === "undefined" ? undefined : window.location.pathname)
    : null;
  useEffect(() => {
    if (canonicalHref === null || resolved.bare) return;
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== canonicalHref) replaceAddress(canonicalHref);
  }, [canonicalHref, resolved.bare]);

  useLayoutEffect(() => {
    if (!entry) return;
    if (!resolved.bare) return;
    return installFakeFetch(entry.replies);
  }, [entry, resolved.bare, resolved.view]);

  const update = (patch: Partial<GalleryAddress>) => {
    setAddress({ ...resolved, ...patch });
  };

  const choosePlace = (nextSurface: string, nextState: string) => {
    const next = pickerPlace(SURFACES, nextSurface, nextState);
    if (!next) return;
    update({ surface: next.surface, state: next.state });
  };

  const chooseSurface = (name: string) => {
    const next = pickerPlace(SURFACES, name, "");
    if (!next) return;
    update({ surface: next.surface, state: next.state });
  };

  const step = (direction: -1 | 1) => {
    const next = pickerStep(ITEMS, resolved, direction);
    if (!next) return;
    update({ surface: next.surface, state: next.state });
  };

  const chooseView = (next: GalleryView) => {
    update({ view: next, width: next === "all" ? "phone" : resolved.width });
  };

  const openOverviewTile = (tile: OverviewTile) => {
    update({ surface: tile.surface, state: tile.state, view: "all", width: "phone" });
  };

  const chooseWidth = (next: GalleryWidth) => update({ width: next });
  const pickTheme = (next: GalleryTheme) => update({ theme: next });

  useEffect(() => {
    if (place.kind !== "state" || resolved.view !== "one" || resolved.bare) return;
    const onKey = (event: KeyboardEvent) => {
      const direction = pickerKeyStep({
        key: event.key,
        mod: event.metaKey || event.ctrlKey,
        alt: event.altKey,
        shift: event.shiftKey,
        defaultPrevented: event.defaultPrevented,
      }, { desk: true, typing: isTypingTarget(event.target) });
      if (direction === 0) return;
      const next = pickerStep(ITEMS, resolved, direction);
      if (!next) return;
      event.preventDefault();
      update({ surface: next.surface, state: next.state });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    place.kind,
    resolved.surface,
    resolved.state,
    resolved.view,
    resolved.theme,
    resolved.width,
    resolved.bare,
  ]);

  if (place.kind === "not-found") {
    return (
      <div className="min-h-full bg-canvas text-text">
        <main className="mx-auto flex min-h-full w-full max-w-reading flex-col items-start gap-4 px-gutter py-10">
          <h1 className="text-xl">{GALLERY_NOT_FOUND_TITLE}</h1>
          <p className="text-md text-text-secondary">{place.message}</p>
          <a href={place.href}
            className="inline-flex min-h-tap items-center rounded-control text-md font-medium text-link underline underline-offset-2 transition-colors duration-fast ease-out hover:text-text active:text-text-secondary focus-visible:-outline-offset-2">
            {GALLERY_BACK_LABEL}
          </a>
        </main>
      </div>
    );
  }

  if (resolved.bare && entry) {
    return (
      <div className="min-h-full bg-canvas text-text">
        <div className={cx(
          "mx-auto w-full overflow-x-clip bg-canvas p-2",
          resolved.width === "phone" ? "max-w-form" : "max-w-content",
          "[&_main]:min-h-0 [&_main]:py-0",
        )}>
          {entry.render()}
        </div>
      </div>
    );
  }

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
      <header className="sticky top-0 z-10 border-b border-border bg-canvas gallery-chrome">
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
          className="hidden shrink-0 flex-col gap-4 border-r border-border px-4 py-6 lg:flex lg:w-side-bar gallery-chrome">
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
          <div className="gallery-chrome flex flex-wrap items-center gap-4">
            <Segmented label="View" value={resolved.view} onChange={chooseView} options={VIEWS} />
            {resolved.view !== "all" && (
              <Segmented label="Width" value={resolved.width} onChange={chooseWidth} options={WIDTHS} />
            )}
            <Segmented label="Theme" value={resolved.theme} onChange={pickTheme} options={THEMES} />
          </div>

          <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
            {pickerAnnouncement(walk.current)}
          </p>

          {resolved.view === "overview" ? (
            <Overview surfaces={SURFACES} theme={resolved.theme} width={resolved.width}
              onOpen={openOverviewTile} />
          ) : surface && resolved.view === "all" ? (
            <>
              <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg">{surface.name}</h2>
                <p className="text-sm text-text-secondary">
                  {surface.entries.length} {surface.entries.length === 1 ? "state" : "states"}
                </p>
              </div>
              <section aria-label={`${surface.name} states`} className="mt-4 grid gap-6 md:grid-cols-2">
                {surface.entries.map((item) => (
                  <article key={item.state} className="flex min-w-0 max-w-form flex-col gap-2">
                    <div>
                      <h3 className="text-lg">{item.state}</h3>
                      {item.note && <p className="mt-1 text-sm text-text-secondary">{item.note}</p>}
                    </div>
                    <iframe
                      title={`${surface.name}: ${item.state}`}
                      key={`${item.state}:${resolved.theme}`}
                      name={galleryFrameName(
                        galleryHref({ ...resolved, state: item.state, view: "one", width: "phone", bare: true }),
                      )}
                      srcDoc={frameDocument}
                      className="gallery-all-state-frame w-full rounded-card border border-border bg-canvas"
                    />
                  </article>
                ))}
              </section>
            </>
          ) : entry ? (
            <>
              <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-start lg:justify-between">
                <div className="w-full min-w-0 lg:w-auto lg:flex-1">
                  <h2 className="text-lg">{pickerTitle(walk.current)}</h2>
                  {entry.note && <p className="mt-1 text-md text-text-secondary">{entry.note}</p>}
                </div>
                <nav aria-label={PICKER_WALK_LABEL} className="flex w-full shrink-0 items-center justify-between gap-2 lg:w-auto lg:justify-start">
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
              <iframe
                title={`${resolved.surface}: ${resolved.state}`}
                key={`${resolved.surface}:${resolved.state}:${resolved.theme}:${resolved.width}`}
                name={galleryFrameName(
                  galleryHref({ ...resolved, view: "one", bare: true }),
                )}
                srcDoc={frameDocument}
                className={cx(
                  "gallery-state-frame",
                  resolved.width === "phone" ? "gallery-state-frame-phone" : "gallery-state-frame-desk",
                )}
              />
            </>
          ) : (
            <p className="mt-6 text-md text-text-secondary">No surfaces yet.</p>
          )}
        </main>
      </div>
    </div>
  );
}
