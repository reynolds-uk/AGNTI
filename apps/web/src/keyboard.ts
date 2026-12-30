// An iPhone's keyboard lies over the page and leaves the page its size, so what stands at the foot, such as the question box or the
// buttons of a sheet, would be under it. styles.css lifts those by the numbers set here. In other browsers the page itself gets
// shorter (interactive-widget in index.html), nothing is covered, and nothing is set.

export interface Seen {
  /** The height of the page's window, and of the part of it that can be seen. */
  page: number;
  height: number;
  /** How far down that part has moved. */
  top: number;
  scale: number;
}

export interface Keyboard {
  /** From the foot of the page's window up to the keyboard. It goes to nothing when the page is pushed all the way up. */
  foot: number;
  tall: number;
  free: number;
}

/** Less than any keyboard, and more than the bars a browser hides while the page moves. */
const LEAST = 120;

export function keyboardOver({ page, height, top, scale }: Seen): Keyboard | null {
  const tall = page - height;
  // Enlarged with two fingers, the numbers say how much of the page fits, and not what is covered.
  if (scale > 1.01 || !(tall >= LEAST)) return null;
  return { foot: Math.max(0, Math.round(tall - Math.max(0, top))), tall: Math.round(tall), free: Math.round(height) };
}

/** Safari on an iPhone or iPad, and every browser there. */
export function onIphone(): boolean {
  return typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("-webkit-touch-callout", "none");
}

/** Sets what the keyboard covers on the page, and says whether there is one. */
export function watchKeyboard(told: (open: boolean) => void): () => void {
  const seen = window.visualViewport;
  if (!seen) return () => {};
  const root = document.documentElement;
  let frame = 0;
  let free = 0;
  const look = () => {
    frame = 0;
    const over = keyboardOver({ page: window.innerHeight, height: seen.height, top: seen.offsetTop, scale: seen.scale });
    root.toggleAttribute("data-keyboard", over !== null);
    for (const [name, value] of [["--keyboard", over?.foot], ["--keyboard-tall", over?.tall], ["--keyboard-free", over?.free]] as const) {
      if (value === undefined) root.style.removeProperty(name);
      else root.style.setProperty(name, `${value}px`);
    }
    // The sheet has just become shorter, and the box that is typed in must not be left below its edge.
    const at = document.activeElement;
    if (over !== null && over.free !== free && at?.closest(".sheet")) at.scrollIntoView({ block: "nearest" });
    free = over?.free ?? 0;
    told(over !== null);
  };
  const on = () => { if (frame === 0) frame = requestAnimationFrame(look); };
  seen.addEventListener("resize", on);
  seen.addEventListener("scroll", on);
  return () => {
    cancelAnimationFrame(frame);
    seen.removeEventListener("resize", on);
    seen.removeEventListener("scroll", on);
  };
}
