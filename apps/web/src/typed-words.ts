// Words that were typed and are not kept yet, by the place they were typed in. A sheet closed by mistake, or a session that was
// ended on another device, must not lose them.
// They are in the memory of this page alone: nothing of them is written to the device, and they are gone when the page is closed.
const held = new Map<string, string>();

export function heldWords(place: string): string {
  return held.get(place) ?? "";
}

/** Blank words are let go of. */
export function holdWords(place: string, words: string): void {
  if (words.trim() === "") held.delete(place);
  else held.set(place, words);
}

export function wordsHeld(): boolean {
  return held.size > 0;
}

export function forgetWords(): void {
  held.clear();
}
