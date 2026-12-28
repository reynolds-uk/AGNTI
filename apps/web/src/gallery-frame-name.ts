// How the app knows it is running inside one of the gallery's own frames. Kept outside the gallery
// folder so the app can ask without loading the gallery.

export const GALLERY_FRAME_PREFIX = "agnti-gallery-frame:";
const FRAME_PROTOCOL = "about:";

/** True only inside a frame this app wrote: the name is ours and the document has no address of its own. */
export function isGalleryFrame(name: unknown, protocol: unknown): boolean {
  return typeof name === "string" && name.startsWith(GALLERY_FRAME_PREFIX) && protocol === FRAME_PROTOCOL;
}

/** The path the app starts on: the gallery inside one of its own frames, the real path anywhere else. */
export function galleryFrameStartPath(name: unknown, protocol: unknown, pathname: string): string {
  return isGalleryFrame(name, protocol) ? "/gallery" : pathname;
}
