// What is said when AGNTI refuses or fails, the same for every call the app makes: plain words and a way on, never a number.

/** Said when the call never got an answer. `isOfflineFailure` knows it by its first words. */
export const NOT_REACHED = "Can't reach AGNTI. Check you're on your private network and try again.";

/** The server's own short refusals that a person can meet by doing nothing wrong, mostly after a change on another device. */
const PLAIN = new Map<string, string>([
  ["something went wrong", "Something went wrong in AGNTI. Try again in a moment."],
  ["sign in first", "You're signed out. Sign in again to continue."],
  ["no such project", "That project is not here any more. Choose another one."],
  ["no such record", "That is not in your notes any more."],
  ["no such note", "That note is not here any more."],
  ["no such conversation", "That conversation was deleted."],
  ["no such change", "That change is not here any more. Go back to Work."],
  ["no such job", "That job is not here any more. Go back to Work."],
  ["no such approval", "That is not waiting for your answer any more. Look at Work."],
  ["no such schedule", "That schedule is not here any more."],
  ["no such ai", "That AI is not here any more. Choose another under Your AIs."],
  ["not from this app", "That came from another page than AGNTI's own, so nothing was done. Open AGNTI again and try once more."],
  ["too many tries; wait a minute", "Too many tries. Wait a minute, then try again."],
  ["not found", "That is not here any more. Go back and look again."],
  ["this item has already been replaced", "This was corrected already, perhaps on another device. Close it and open the newer one."],
  ["this item is no longer current", "This was corrected already, perhaps on another device. Close it and open the newer one."],
  ["a correction cannot be undone; correct it again", "A correction cannot be taken back. Correct it again instead."],
  ["nothing was changed", "Nothing was changed, so there is nothing to save."],
  ["this item was taken back", "This was taken back already, perhaps on another device."],
  ["this promise is no longer current", "This promise was changed already, perhaps on another device. Open it again to see how it stands."],
  ["this promise is already done", "This promise is marked done already."],
  ["this was already answered", "This was answered already, perhaps on another device."],
  ["already finished", "It has finished already."],
  ["too late to undo; supersede it instead", "It is too late to take it back. Open it to change it instead."],
  ["the record cannot be read", "Your notes cannot be read just now. Try again in a moment."],
  ["another ai was chosen", "Another AI was chosen, perhaps on another device. Look at who answers, then ask again."],
]);

/** A correction of a note that was corrected meanwhile. The newer one is then looked up. */
export const REPLACED_ALREADY = PLAIN.get("this item has already been replaced")!;

export function plainReason(words: string): string {
  return PLAIN.get(words.trim().toLowerCase()) ?? words;
}

/** For a refusal without words of its own, such as one from something that stands between the device and AGNTI. */
export function statusReason(status: number): string {
  switch (status) {
    case 401: return "You're signed out. Sign in again to continue.";
    case 404: return PLAIN.get("not found")!;
    case 413: return "That was too large to send. Make it smaller and try again.";
    case 429: return "Too many tries. Wait a minute, then try again.";
    case 502: case 503: case 504: return "AGNTI is not answering just now. Its computer may be starting. Try again in a minute.";
    default: return PLAIN.get("something went wrong")!;
  }
}

/** The browser's own words for a lost line ("Failed to fetch", "Load failed") are no use to anybody. A call that was given up stays as it is. */
export function lostLine(cause: unknown): unknown {
  return typeof cause === "object" && cause !== null && (cause as { name?: unknown }).name === "AbortError" ? cause : new Error(NOT_REACHED);
}

/** A call without a limit of its own is given up after a while, so that nothing waits for ever on a line that went quiet. An AI that is tried may take minutes, and an answer as long as it is written. */
export function withLimit(input: unknown, init?: RequestInit): RequestInit | undefined {
  if (init?.signal || init?.keepalive || (input === "/api/chat" && init?.method === "POST") || typeof AbortSignal.timeout !== "function") return init;
  return { ...init, signal: AbortSignal.timeout(typeof input === "string" && input.startsWith("/api/ais") ? 190_000 : 20_000) };
}
