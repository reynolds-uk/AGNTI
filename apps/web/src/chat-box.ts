// What is typed in Chat's box and not sent yet. It is there again after another screen, and after a phone closed the app to make room.
// Like the conversation it stays on this device, and like the conversation never past a sign-out.
import type { Kind } from "./api.ts";
import type { Said } from "./chat-store.ts";
import { readPickedInBox } from "./picked-model.ts";
import type { PickedInBox } from "./picked-model.ts";
import { heldWords, holdWords } from "./typed-words.ts";

export const CHAT_BOX_KEY = "agnti.chat.box.v1";
const PLACE = "chat";
const KINDS = new Set<unknown>(["fact", "decision", "commitment", "note"]);
type BoxStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface ChatBox { text: string; kind: Kind | null; /** The mail or event the question is asked from. */ picked?: PickedInBox | null }

function deviceStorage(): BoxStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function parse(raw: string | null): ChatBox {
  try {
    const v = JSON.parse(raw ?? "") as { text?: unknown; kind?: unknown; picked?: unknown };
    const picked = readPickedInBox(v.picked);
    if (typeof v.text === "string") return { text: v.text, kind: KINDS.has(v.kind) ? v.kind as Kind : null, ...(picked === null ? {} : { picked }) };
  } catch {
    // Nothing was typed, or not by this version of the app.
  }
  return { text: "", kind: null };
}

export function readChatBox(storage: BoxStorage | null = deviceStorage()): ChatBox {
  const here = parse(heldWords(PLACE));
  if (here.text !== "") return here;
  try {
    return parse(storage?.getItem(CHAT_BOX_KEY) ?? null);
  } catch {
    return here;
  }
}

export function writeChatBox(box: ChatBox, storage: BoxStorage | null = deviceStorage()): void {
  const words = box.text.trim() === "" ? "" : JSON.stringify(box);
  holdWords(PLACE, words);
  try {
    if (words === "") storage?.removeItem(CHAT_BOX_KEY);
    else storage?.setItem(CHAT_BOX_KEY, words);
  } catch {
    // A browser that refuses storage still has the words in the page.
  }
}

/** The session has ended: the device keeps nothing. The page still holds what was in the box, and what was on its way from the conversation. */
export function leaveChatBox(said: readonly Said[], storage: BoxStorage | null = deviceStorage()): void {
  const box = readChatBox(storage);
  const lost = said.filter((s) => s.also === undefined && (s.asked ? s.turnId === undefined : s.state === "sending" || s.state === "failed"));
  const words = [box.text.trim(), ...lost.map((s) => s.text)].filter((t, i, all) => t !== "" && all.indexOf(t) === i).join("\n\n");
  const last = lost.at(-1);
  const kind = box.text.trim() !== "" ? box.kind : last === undefined || last.asked ? null : last.kind;
  writeChatBox({ text: "", kind: null }, storage);
  // A question that was on its way comes back with the mail or the event that it is about.
  const from = lost.findLast((s) => s.picked !== undefined);
  const picked = box.picked ?? (from === undefined ? null : { kind: from.picked!.kind, id: from.picked!.id, words: from.text });
  holdWords(PLACE, words === "" ? "" : JSON.stringify({ text: words, kind, ...(picked === null ? {} : { picked }) }));
}
