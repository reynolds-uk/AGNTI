// A sentence sent by a machine may start in lower case; on screen it starts with a capital letter.

/** The words with their first letter as a capital. A first word that is a name, such as a command, is left alone. */
export function capitalFirst(value: string): string {
  const text = typeof value === "string" ? value : "";
  return /^\p{Ll}+(?=[\s.,:;!?]|$)/u.test(text) ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : text;
}
