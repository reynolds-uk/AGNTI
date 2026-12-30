// Puts a file that was fetched into the owner's hands.
// A browser saves it from a link. An app on an iPhone's Home Screen has no downloads, and such a link may only show the file
// there or do nothing, so it is given to the phone's own sheet, which has Save to Files.

/** What is needed from the browser. A test gives its own. */
export interface Place {
  /** Only an iPhone or an iPad has this, and it is true in an app on the Home Screen. */
  standalone?: boolean;
  canShare?: (data: { files: File[] }) => boolean;
  share?: (data: { files: File[] }) => Promise<void>;
}

/** `press`: the phone wants a press of its own for its sheet, because the one that began this is too long ago. */
export type Saved = "saved" | "shared" | "closed" | "press";

/** A phone may read the file only after its owner has answered a question about it. */
const KEEP_MS = 10 * 60_000;

function byLink(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), KEEP_MS);
}

export async function saveFile(blob: Blob, name: string, place: Place = navigator as Place, link: (file: File) => void = byLink): Promise<Saved> {
  const file = new File([blob], name, { type: "application/zip" });
  if (place.standalone === true && place.share !== undefined && place.canShare?.({ files: [file] }) === true) {
    try {
      await place.share({ files: [file] });
      return "shared";
    } catch (e) {
      const why = typeof e === "object" && e !== null ? (e as { name?: unknown }).name : undefined;
      if (why === "NotAllowedError") return "press";
      if (why === "AbortError") return "closed";
      // The sheet could not be opened at all: the link is the last way.
    }
  }
  link(file);
  return "saved";
}
