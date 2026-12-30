// How a page finds out that AGNTI was updated under it. No React here.

const SCRIPT = /<script\b[^>]*\bsrc="(\/assets\/[^"]+\.js)"/i;
/** The script a page begins with, which has another name in every version. */
export const scriptIn = (html: string): string | null => SCRIPT.exec(html)?.[1] ?? null;

/** Whether what the server gives now is another version than the one that runs here. A page that cannot be read says nothing. */
export function isNewer(mine: string | null, html: string): string | null {
  const there = scriptIn(html);
  return mine === null || there === null || there === mine ? null : there;
}
