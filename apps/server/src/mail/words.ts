// The letters a stranger put in a mail, made fit to be shown and to be handed to an AI. Nothing here takes longer than one pass.

/** Marks that turn the direction of writing, that take no room, or that steer a screen. A joiner stays, because letters and faces need it. */
const UNSEEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff9-\ufffb\u{e0000}-\u{e0fff}]/gu;
export const seen = (text: string): string => text.toWellFormed().replace(/\r\n?|[\u0085\u2028\u2029]/g, "\n").replace(UNSEEN, "");

/** Cut at so many letters, never through the middle of one. */
export function cutAt(text: string, most: number): string {
  if (text.length <= most) return text;
  const code = text.charCodeAt(most - 1);
  return text.slice(0, code >= 0xd800 && code < 0xdc00 ? most - 1 : most);
}
export const oneLine = (text: string, most: number): string => cutAt(seen(text).replace(/\s+/g, " ").trim(), most);

/** Lines without the spaces at their ends, and never two empty ones together. */
export function tidy(text: string): string {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    const l = line.trimEnd();
    if (l !== "" || (out.length > 0 && out.at(-1) !== "")) out.push(l);
  }
  while (out.at(-1) === "") out.pop();
  return out.join("\n");
}

const cp1252 = new TextDecoder("windows-1252");
function strict(bytes: Uint8Array): string | null { try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return null; } }

/** Bytes as letters. A mail can name a set of letters that it does not use, or that nobody knows. */
export function letters(bytes: Uint8Array, charset: string | null): string {
  const name = (charset ?? "").trim().toLowerCase();
  // These are what a program writes that did not think about it. When the bytes are good UTF-8, that is what they are.
  if (name === "" || /^(?:us-)?ascii$|^ansi_x3|^utf-?8$|^unknown|^x-unknown|^iso-8859-1$|^windows-1252$/.test(name)) return strict(bytes) ?? (/^utf/.test(name) ? new TextDecoder("utf-8").decode(bytes) : cp1252.decode(bytes));
  try { return new TextDecoder(name).decode(bytes); } catch { return strict(bytes) ?? cp1252.decode(bytes); }
}
