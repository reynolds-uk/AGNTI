// The overview sheet: every surface once in its lead state, in a scaled-down frame.
import { useEffect, useRef, useState } from "react";
import { Button, cx } from "../ui.tsx";
import type { GalleryTheme, GalleryWidth } from "./address-model.ts";
import {
  FRAME_ASSET_SELECTOR,
  collectFrameAssets,
  galleryFrameDocument,
  galleryFrameName,
} from "./frame-doc-model.ts";
import {
  OVERVIEW_EMPTY,
  OVERVIEW_PRINT_LABEL,
  OVERVIEW_TITLE,
  overviewFrameHref,
  overviewOpenHref,
  overviewTiles,
} from "./overview-model.ts";
import type { OverviewSurface, OverviewTile } from "./overview-model.ts";

/** One scaled-down frame, loaded only as it scrolls into view. */
function OverviewFrame({ tile, theme, width, load }: {
  tile: OverviewTile;
  theme: GalleryTheme;
  width: GalleryWidth;
  load: boolean;
}) {
  const boxRef = useRef<HTMLSpanElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [seen, setSeen] = useState(false);
  const frameDocument = typeof document === "undefined"
    ? ""
    : galleryFrameDocument(collectFrameAssets(document.querySelectorAll(FRAME_ASSET_SELECTOR)), theme);

  useEffect(() => {
    if (seen) return;
    if (load) {
      setSeen(true);
      return;
    }
    const box = boxRef.current;
    if (!box) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setSeen(true);
        observer.disconnect();
      }
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [seen, load]);

  useEffect(() => {
    if (!seen) return;
    const box = boxRef.current;
    const frame = frameRef.current;
    if (!box || !frame) return;
    const fit = () => {
      const sourceWidth = frame.offsetWidth;
      if (sourceWidth > 0 && box.clientWidth > 0) {
        frame.style.transform = `scale(${box.clientWidth / sourceWidth})`;
      }
    };
    fit();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", fit);
      return () => window.removeEventListener("resize", fit);
    }
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [seen, theme, width]);

  return (
    <span ref={boxRef} className={cx("gallery-overview-shot block", width === "desk" && "gallery-overview-shot-desk")}>
      {seen ? (
        <iframe
          key={`${tile.surface}:${tile.state}:${theme}:${width}`}
          ref={frameRef}
          title={`${tile.surface}: ${tile.state}`}
          name={galleryFrameName(overviewFrameHref(tile, { theme, width }))}
          srcDoc={frameDocument}
          loading="lazy"
          className="gallery-overview-frame"
        />
      ) : (
        <span aria-hidden className="skeleton absolute inset-0 block" />
      )}
    </span>
  );
}

export function Overview({ surfaces, theme, width, onOpen }: {
  surfaces: readonly OverviewSurface[];
  theme: GalleryTheme;
  width: GalleryWidth;
  onOpen: (tile: OverviewTile) => void;
}) {
  const tiles = overviewTiles(surfaces);
  const look = { theme, width };
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    const onPrint = () => setPrinting(true);
    window.addEventListener("beforeprint", onPrint);
    return () => window.removeEventListener("beforeprint", onPrint);
  }, []);

  return (
    <section aria-label={OVERVIEW_TITLE} className="mt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-lg">{OVERVIEW_TITLE}</h2>
          <p className="text-sm text-text-secondary">
            {tiles.length} {tiles.length === 1 ? "surface" : "surfaces"}, each in its lead state.
          </p>
        </div>
        <div className="gallery-overview-actions">
          <Button look="secondary" onClick={() => window.print()}>
            {OVERVIEW_PRINT_LABEL}
          </Button>
        </div>
      </div>
      {tiles.length === 0 ? (
        <p className="mt-4 text-md text-text-secondary">{OVERVIEW_EMPTY}</p>
      ) : (
        <ul className={cx("gallery-overview-grid mt-4", width === "desk" && "gallery-overview-grid-desk")}>
          {tiles.map((tile) => (
            <li key={tile.surface} className="gallery-overview-tile min-w-0">
              <a
                href={overviewOpenHref(tile, look)}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                  event.preventDefault();
                  onOpen(tile);
                }}
                className={cx(
                  "group flex min-h-tap flex-col gap-2 rounded-card border border-border bg-surface p-2 text-left",
                  "transition-colors duration-fast ease-out hover:border-border-strong hover:bg-surface-hover active:bg-surface-selected",
                  "focus-visible:-outline-offset-2",
                )}
              >
                <OverviewFrame tile={tile} theme={theme} width={width} load={printing} />
                <span className="block px-1 pb-1">
                  <span className="block text-md font-medium text-text">{tile.surface}</span>
                  <span className="block text-sm text-text-secondary">{tile.state}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
