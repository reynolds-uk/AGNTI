// The address /search?q=words opens Search over Today, for a bookmark or a browser's own search box.
import { replaceAddress } from "./address.ts";

let taken: string | null | undefined;

/** What an address asks Search for: "" for Search with nothing in it, null when it is another page. */
export function searchLink(pathname: string, search: string): string | null {
  return pathname.replace(/\/+$/, "") === "/search" ? (new URLSearchParams(search).get("q") ?? "").trim().slice(0, 300) : null;
}

/** Read once as the app opens. The address becomes Today's, which Search lies over. */
export function takeSearchLink(): string | null {
  if (taken === undefined) {
    taken = typeof window === "undefined" ? null : searchLink(window.location.pathname, window.location.search);
    if (taken !== null) replaceAddress("/today");
  }
  return taken;
}
