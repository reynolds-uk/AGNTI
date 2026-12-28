// The gallery address: what is shown, read from and written to the query words.
export type GalleryView = "overview" | "one" | "all";
export type GalleryTheme = "light" | "dark";
export type GalleryWidth = "phone" | "desk";

export interface GalleryAddress {
  surface: string;
  state: string;
  view: GalleryView;
  theme: GalleryTheme;
  width: GalleryWidth;
  bare: boolean;
}

export interface GalleryAddressDefaults {
  view?: GalleryView;
  theme?: GalleryTheme;
  width?: GalleryWidth;
}

export interface GalleryEntryView {
  state: string;
  note?: string;
}

export interface GallerySurfaceView {
  name: string;
  entries: readonly GalleryEntryView[];
}

export type GalleryPlace =
  | {
    kind: "state";
    address: GalleryAddress;
    surface: GallerySurfaceView;
    entry: GalleryEntryView;
  }
  | {
    kind: "not-found";
    address: GalleryAddress;
    message: string;
    href: string;
  };

export const GALLERY_PATH = "/gallery";
export const GALLERY_NOT_FOUND_TITLE = "Not found";
export const GALLERY_BACK_LABEL = "Back to the gallery";
export const GALLERY_EMPTY_MESSAGE = "No surfaces yet.";

function readTheme(value: string | null, fallback: GalleryTheme | undefined): GalleryTheme {
  if (value === "dark" || value === "light") return value;
  return fallback === "dark" ? "dark" : "light";
}

function readView(value: string | null, fallback: GalleryView | undefined): GalleryView {
  if (value === "all" || value === "one" || value === "overview") return value;
  return fallback === "all" || fallback === "overview" ? fallback : "one";
}

function readWidth(value: string | null, fallback: GalleryWidth | undefined): GalleryWidth {
  if (value === "desk" || value === "phone") return value;
  return fallback === "desk" ? "desk" : "phone";
}

function word(value: string | null): string {
  return typeof value === "string" ? value.trim() : "";
}

function canonicalAddress(address: GalleryAddress): GalleryAddress {
  const bare = address.bare === true;
  const view = bare
    ? "one"
    : address.view === "all"
      ? "all"
      : address.view === "overview"
        ? "overview"
        : "one";
  const width = view === "all" ? "phone" : address.width === "desk" ? "desk" : "phone";
  const theme = address.theme === "dark" ? "dark" : "light";
  return { surface: address.surface, state: address.state, view, theme, width, bare };
}

/** Read the address words from a query string, filling any missing word from the defaults. */
export function readGalleryAddress(search: string, defaults: GalleryAddressDefaults = {}): GalleryAddress {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(typeof search === "string" ? search : "");
  } catch {
    params = new URLSearchParams("");
  }
  return {
    surface: word(params.get("surface")),
    state: word(params.get("state")),
    view: readView(params.get("view"), defaults.view),
    theme: readTheme(params.get("theme"), defaults.theme),
    width: readWidth(params.get("width"), defaults.width),
    bare: params.get("bare") === "1",
  };
}

/** Write every address word in the query string, in one stable order. */
export function writeGalleryAddress(address: GalleryAddress): string {
  const shown = canonicalAddress(address);
  const params = new URLSearchParams();
  params.set("surface", shown.surface);
  params.set("state", shown.state);
  params.set("view", shown.view);
  params.set("theme", shown.theme);
  params.set("width", shown.width);
  if (shown.bare) params.set("bare", "1");
  return params.toString();
}

/** The full gallery address for a set of words. */
export function galleryHref(address: GalleryAddress, path: string = GALLERY_PATH): string {
  const base = typeof path === "string" && path !== "" ? path.split("?")[0] || GALLERY_PATH : GALLERY_PATH;
  return `${base}?${writeGalleryAddress(address)}`;
}

/** Resolve address words against the surfaces: a chosen state, or a plain not found. */
export function galleryPlace(surfaces: readonly GallerySurfaceView[], raw: GalleryAddress): GalleryPlace {
  const address = canonicalAddress(raw);
  const wantedSurface = address.surface;
  const surface = wantedSurface === ""
    ? surfaces[0]
    : surfaces.find((item) => item.name === wantedSurface);
  if (!surface) {
    return {
      kind: "not-found",
      address,
      message: surfaces.length === 0
        ? GALLERY_EMPTY_MESSAGE
        : `There is no surface called “${wantedSurface}”.`,
      href: GALLERY_PATH,
    };
  }
  const wantedState = address.state;
  const entry = wantedState === ""
    ? surface.entries[0]
    : surface.entries.find((item) => item.state === wantedState);
  if (!entry) {
    return {
      kind: "not-found",
      address: { ...address, surface: surface.name },
      message: wantedState === ""
        ? `There are no states on ${surface.name} yet.`
        : `There is no state called “${wantedState}” on ${surface.name}.`,
      href: GALLERY_PATH,
    };
  }
  return {
    kind: "state",
    address: { ...address, surface: surface.name, state: entry.state },
    surface,
    entry,
  };
}

/** Read a query string and resolve it against the surfaces. */
export function resolveGalleryAddress(
  surfaces: readonly GallerySurfaceView[],
  search: string,
  defaults: GalleryAddressDefaults = {},
): GalleryPlace {
  return galleryPlace(surfaces, readGalleryAddress(search, defaults));
}
