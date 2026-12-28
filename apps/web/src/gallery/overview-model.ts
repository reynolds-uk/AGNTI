// The overview sheet: one lead state for every surface, in a grid.
import { galleryHref } from "./address-model.ts";
import type { GalleryTheme, GalleryWidth } from "./address-model.ts";

export interface OverviewEntry {
  state: string;
  note?: string;
  lead?: boolean;
}

export interface OverviewSurface {
  name: string;
  entries: readonly OverviewEntry[];
}

export interface OverviewTile {
  surface: string;
  state: string;
  note?: string;
}

export interface OverviewLook {
  theme: GalleryTheme;
  width: GalleryWidth;
}

export const OVERVIEW_TITLE = "Overview";
export const OVERVIEW_PRINT_LABEL = "Print";
export const OVERVIEW_EMPTY = "No surfaces yet.";

/** The one state marked as a surface's lead, or null when none or more than one is marked. */
export function overviewLead(entries: readonly OverviewEntry[]): OverviewEntry | null {
  const leads = entries.filter((entry) => entry.lead === true);
  return leads.length === 1 ? leads[0] : null;
}

/** Lead-mark mistakes, in plain lines for a test or a review. */
export function overviewProblems(surfaces: readonly OverviewSurface[]): string[] {
  const problems: string[] = [];
  for (const surface of surfaces) {
    const count = surface.entries.filter((entry) => entry.lead === true).length;
    if (count === 0) problems.push(`${surface.name} has no lead state.`);
    else if (count > 1) problems.push(`${surface.name} has ${count} lead states.`);
  }
  return problems;
}

/** One tile per surface: its lead state, or its first state if the mark is missing or repeated. */
export function overviewTiles(surfaces: readonly OverviewSurface[]): OverviewTile[] {
  const tiles: OverviewTile[] = [];
  for (const surface of surfaces) {
    const entry = overviewLead(surface.entries) ?? surface.entries[0];
    if (!entry) continue;
    const tile: OverviewTile = { surface: surface.name, state: entry.state };
    if (entry.note !== undefined) tile.note = entry.note;
    tiles.push(tile);
  }
  return tiles;
}

/** The bare one-state frame address for a tile, keeping the sheet's theme and width. */
export function overviewFrameHref(tile: OverviewTile, look: OverviewLook): string {
  return galleryHref({
    surface: tile.surface,
    state: tile.state,
    view: "one",
    theme: look.theme,
    width: look.width,
    bare: true,
  });
}

/** The address a tile opens: every state of that surface. */
export function overviewOpenHref(tile: OverviewTile, look: OverviewLook): string {
  return galleryHref({
    surface: tile.surface,
    state: tile.state,
    view: "all",
    theme: look.theme,
    width: "phone",
    bare: false,
  });
}
