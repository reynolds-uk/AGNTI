// The question box shrinks and the tab bar comes back when the field is left. A press on a button leaves the field
// first, so the page would move under the finger and the press would land on nothing. What moves waits for the press.

export interface PressEvents {
  addEventListener: (type: string, on: (event: { target: unknown }) => void, capture: boolean) => void;
}

/** Watches presses on `events`. `later` runs what must wait until the press, and its click, have been given. */
export function pressWatch(events: PressEvents, later: (run: () => void) => void) {
  let down = false;
  let waiting: ((waited: boolean) => void)[] = [];
  const start = () => { down = true; };
  const end = () => later(() => {
    down = false;
    const now = waiting;
    waiting = [];
    for (const run of now) run(true);
  });
  for (const type of ["pointerdown", "mousedown"]) events.addEventListener(type, start, true);
  for (const type of ["pointerup", "pointercancel", "mouseup", "dragend"]) events.addEventListener(type, end, true);
  // The field's own blur passes here too, in the middle of the press. Only the window's ends one.
  events.addEventListener("blur", (event) => { if (event.target === events) end(); }, true);
  /** Runs at once when nothing is pressed (told false), else when the press is over (told true). */
  return (run: (waited: boolean) => void): void => {
    if (down) waiting.push(run);
    else run(false);
  };
}

let watch: ReturnType<typeof pressWatch> | null = null;

/** Starts watching. Call it before the first press that matters: when the page is first drawn. */
export function watchPresses(): void {
  if (watch === null && typeof window !== "undefined") watch = pressWatch(window, (run) => { window.setTimeout(run, 0); });
}

export function afterPress(run: (waited: boolean) => void): void {
  watchPresses();
  if (watch === null) run(false);
  else watch(run);
}
