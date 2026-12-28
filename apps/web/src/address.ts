// Changes the address without throwing: a gallery frame has no address of its own and a browser may refuse.
type AddressWindow = {
  history?: {
    pushState?: (data: unknown, unused: string, url?: string | URL | null) => void;
    replaceState?: (data: unknown, unused: string, url?: string | URL | null) => void;
  };
};

export function pushAddress(path: string, win: AddressWindow | undefined = typeof window === "undefined" ? undefined : window): boolean {
  try {
    if (!win?.history?.pushState) return false;
    win.history.pushState(null, "", path);
    return true;
  } catch {
    return false;
  }
}

export function replaceAddress(path: string, win: AddressWindow | undefined = typeof window === "undefined" ? undefined : window): boolean {
  try {
    if (!win?.history?.replaceState) return false;
    win.history.replaceState(null, "", path);
    return true;
  } catch {
    return false;
  }
}

/** Goes to another address in the app: the shell hears it as it hears the back button. */
export function openAddress(path: string): void {
  pushAddress(path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}
