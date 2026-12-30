// A press beside an open menu closes it. The browser does that itself, but not Safari on an iPhone before 18.3.
// Where the menu is closed already, there is nothing left to do here.

interface Menu { id: string; contains: (at: Element) => boolean; hidePopover: () => void }

/** Closes the menus that were not pressed. The button of a menu closes it by itself: closed here first, it would open again. */
export function closeBeside(at: Element, menus: Iterable<Menu>): void {
  for (const menu of menus) {
    if (!menu.contains(at) && at.closest("[popovertarget]")?.getAttribute("popovertarget") !== menu.id) menu.hidePopover();
  }
}

export function watchMenus(): () => void {
  const on = (e: PointerEvent) => {
    if (e.target instanceof Element) closeBeside(e.target, document.querySelectorAll<HTMLElement>("[popover]:popover-open"));
  };
  document.addEventListener("pointerup", on);
  return () => document.removeEventListener("pointerup", on);
}
