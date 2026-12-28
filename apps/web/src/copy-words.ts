// One place for copying text and showing whether it worked, without React.
export type CopyState = "idle" | "copied" | "failed";

/** How long a button says Copied or Could not copy before returning to rest. */
export const COPY_DONE_MS = 2000;
export const COPY_FAIL_MS = 4000;

export const COPY_LABEL = "Copy";
export const COPIED_LABEL = "Copied";
export const COPY_FAILED_LABEL = "Could not copy";

/** Copies text and answers whether it worked. Never throws. */
export async function copyText(text: string): Promise<boolean> {
  if (typeof text !== "string" || text === "") return false;
  try {
    if (typeof navigator === "undefined" || typeof navigator.clipboard?.writeText !== "function") {
      return false;
    }
    await navigator.clipboard.writeText(text);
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
