// What is said beside a link in an answer. Kept apart from the drawing so the rule can be tested on its own.

/**
 * What stands in brackets after a link's words, or "" when the words already say it. The whole address, always: an address can
 * carry words out in it, of a note or of something pasted into the question, and nobody but the reader can tell.
 */
export function addressShown(words: string, href: string): string {
  const plain = (address: string): string => address.replace(/^(?:https?:\/\/|mailto:)/i, "").replace(/\/$/, "");
  return plain(words) === plain(href) ? "" : /^mailto:/i.test(href) ? plain(href) : href;
}
