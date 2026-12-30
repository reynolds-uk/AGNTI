// How the programs people write mail with mark the older mail they put below an answer, in the class or the id of an element.

/** All that is inside such an element is older. */
const HOLDS = new Set(["gmail_quote", "gmail_attr", "gmail_extra", "yahoo_quoted", "moz-cite-prefix", "protonmail_quote", "zmail_extra"]);
/** All that comes after such an element is older, and it can be empty itself. */
const BEGINS = new Set(["divrplyfwdmsg", "x_divrplyfwdmsg", "appendonsend", "x_appendonsend", "mail-editor-reference-message-container"]);

/** What an element with this class or id says about older mail, or null. */
export function quoteIn(name: string): "holds" | "begins" | null {
  if (name === "") return null;
  const names = name.toLowerCase().split(/\s/, 40);
  return names.some((n) => BEGINS.has(n)) ? "begins" : names.some((n) => HOLDS.has(n)) ? "holds" : null;
}
