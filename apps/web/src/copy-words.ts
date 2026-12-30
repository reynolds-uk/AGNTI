// One place for copying text and showing whether it worked, without React.
export type CopyState = "idle" | "copied" | "failed";

/** How long a button says Copied or Could not copy before returning to rest. */
export const COPY_DONE_MS = 2000;
export const COPY_FAIL_MS = 4000;

export const COPY_LABEL = "Copy";
export const COPIED_LABEL = "Copied";
export const COPY_FAILED_LABEL = "Could not copy";

/** Copies text that is still being fetched. Safari takes the promise of it in the press, and refuses the words themselves after it. */
async function copyLater(text: Promise<string>): Promise<void> {
  if (typeof ClipboardItem !== "function" || typeof navigator.clipboard.write !== "function") {
    await navigator.clipboard.writeText(await text);
    return;
  }
  const words = text.then((t) => new Blob([t], { type: "text/plain" }));
  // A failed read is told by the write. Not every browser waits for it there.
  words.catch(() => {});
  await navigator.clipboard.write([new ClipboardItem({ "text/plain": words })]);
  await words;
}

/** Copies text and answers whether it worked. Never throws. */
export async function copyText(text: string | Promise<string>): Promise<boolean> {
  if (!(text instanceof Promise) && (typeof text !== "string" || text === "")) return false;
  try {
    if (typeof navigator === "undefined" || typeof navigator.clipboard?.writeText !== "function") {
      return false;
    }
    await (typeof text === "string" ? navigator.clipboard.writeText(text) : copyLater(text));
    return true;
  } catch {
    return false;
  }
}

export function copyLabel(state: CopyState, rest: string = COPY_LABEL): string {
  if (state === "copied") return COPIED_LABEL;
  if (state === "failed") return COPY_FAILED_LABEL;
  return rest;
}

export function copyAnnouncement(state: CopyState): string {
  if (state === "copied") return `${COPIED_LABEL}.`;
  if (state === "failed") return `${COPY_FAILED_LABEL}.`;
  return "";
}
