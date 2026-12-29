// The address of an AI reached with a key. A key is only ever sent to an https address, or to this computer.

const LOCAL = new Set(["127.0.0.1", "localhost", "[::1]"]);
export const MAX_ADDRESS = 300;

export type Address = { ok: true; root: string; thisComputer: boolean } | { ok: false; error: string };

/** Reads what the owner typed: everything up to `/chat/completions`, with `/v1` put in when only a site is named. */
export function readAddress(raw: unknown): Address {
  if (typeof raw !== "string" || raw.trim() === "") return { ok: false, error: "Type the address the company gives for its AI." };
  const text = raw.trim();
  if (text.length > MAX_ADDRESS) return { ok: false, error: "That address is too long." };
  let url: URL;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`); } catch { return { ok: false, error: "That is not a web address." }; }
  if (url.username !== "" || url.password !== "") return { ok: false, error: "Leave the name and password out of the address. The key has its own box." };
  if (url.search !== "" || url.hash !== "") return { ok: false, error: "Leave out everything after the ? in the address." };
  const thisComputer = LOCAL.has(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && thisComputer)) {
    return { ok: false, error: "The address must start with https://, so that your key and your words are not sent in the open." };
  }
  const path = url.pathname.replace(/\/+$/, "").replace(/\/(chat\/completions|models)$/, "").replace(/\/+$/, "");
  return { ok: true, root: `${url.origin}${path === "" ? "/v1" : path}`, thisComputer };
}

/** True when the AI at this address is on this computer, so nothing sent to it goes over a network. */
export function isHere(root: string): boolean {
  try { return LOCAL.has(new URL(root).hostname); } catch { return false; }
}

/** The site's name alone, for the screen. */
export function siteOf(root: string): string {
  try { return new URL(root).host; } catch { return ""; }
}
