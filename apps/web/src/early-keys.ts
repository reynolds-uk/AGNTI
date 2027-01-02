// What is typed between the press that opens the find box and the moment it stands there. Without this a fast typist's first letters
// would go to the page, where some letters are shortcuts, and "who can help" would open Add a note.
let opening = false;
let typed = "";

export function boxOpening(on: boolean): void { opening = on; typed = ""; }
/** Holds a key while the box is on its way. True when it was taken. */
export function holdKey(key: string): boolean {
  if (!opening) return false;
  if (key === "Backspace") typed = [...typed].slice(0, -1).join("");
  else if ([...key].length === 1) typed += key;
  else return false;
  return true;
}
/** What was held, once: from here on the box has the keys itself. */
export function takeKeys(): string { const t = typed; opening = false; typed = ""; return t; }
