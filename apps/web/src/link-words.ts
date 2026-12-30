// What is said beside a link in an answer. Kept apart from the drawing so the rule can be tested on its own.

/**
 * What stands in brackets after a link's words, or "" when the words already say it. The whole address, always: an address can
 * carry words out in it, of a note or of something pasted into the question, and nobody but the reader can tell.
 */
export function addressShown(words: string, href: string, site = false): string {
  if (site) return siteShown(words, href);
  const plain = (address: string): string => address.replace(/^(?:https?:\/\/|mailto:)/i, "").replace(/\/$/, "");
  return plain(words) === plain(href) ? "" : /^mailto:/i.test(href) ? plain(href) : href;
}

/** The site an address leads to, or null when it is not a page. */
export function siteOf(href: string): string | null {
  try {
    const url = new URL(href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.host.replace(/^www\./, "") : null;
  } catch { return null; }
}

/** An address that holds another one can send the reader on, so the site it starts at does not say where it ends. */
const passesOn = (href: string): boolean => /https?(?::|%3a)|%2f%2f|\/\//i.test(href.replace(/^https?:\/\//i, ""));

/**
 * In an answer from the web the name of the site is enough: the AI was shown no note and no file there, so an address can carry
 * none out, and a long one would bury the words.
 */
function siteShown(words: string, href: string): string {
  const site = siteOf(href);
  if (site === null || passesOn(href)) return addressShown(words, href);
  // Only the very name of the site says it: "example.com.au" holds "example.com", and is another place.
  return words.trim().toLowerCase().replace(/^www\./, "") === site || addressShown(words, href) === "" ? "" : site;
}
