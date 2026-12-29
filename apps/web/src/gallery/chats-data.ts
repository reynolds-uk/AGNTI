// The Conversations sheet in every state, with made-up conversations.
import type { ChatLine } from "../chats-api.ts";
import type { GalleryState } from "./fake-fetch.ts";

const at = (days: number, hour: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, 12, 0, 0);
  return d.toISOString();
};
const chat = (id: string, title: string, lastAt: string, turns: number, found: string | null = null): ChatLine => ({ id, title, lastAt, turns, found });

export const CHATS: ChatLine[] = [
  chat("gallery-chat", "What did we decide about the roof quote?", at(0, 8), 3),
  chat("b", "Which wood lasts longest outside", at(0, 7), 12),
  chat("c", "Letter to the council about the footpath", at(1, 19), 1),
  chat("d", "A week of suppers for four that nobody will complain about, with one fish day", at(4, 18), 7),
  chat("e", "How do heat pumps work in the cold?", at(45, 9), 4),
];
const FOUND = [chat("d", "A week of suppers for four", at(4, 18), 7, "…so Friday is the fish day: smoked haddock with leeks, and a potato top that can be made the night before…")];

export interface ChatsState extends GalleryState { press?: string[]; type?: string }
const list = (chats: ChatLine[], more = false) => ({ status: 200, body: { chats, more } });
const SURFACE = "Conversations";

export const states: ChatsState[] = [
  { surface: SURFACE, state: "Many", note: "Kept conversations under the day they were last used in; the one on the screen is marked.", replies: { "GET /api/chats": list(CHATS, true) } },
  { surface: SURFACE, state: "One", replies: { "GET /api/chats": list(CHATS.slice(0, 1)) } },
  { surface: SURFACE, state: "Found", note: "A search shows the words around what was found.", type: "fish", replies: { "GET /api/chats": list(CHATS), "GET /api/chats?q=fish": list(FOUND) } },
  { surface: SURFACE, state: "Nothing found", type: "zebra", replies: { "GET /api/chats": list(CHATS), "GET /api/chats?q=zebra": list([]) } },
  { surface: SURFACE, state: "Empty", replies: { "GET /api/chats": list([]) } },
  { surface: SURFACE, state: "Loading", replies: { "GET /api/chats": { wait: true } } },
  { surface: SURFACE, state: "Error", replies: { "GET /api/chats": { status: 500, body: { error: "Something went wrong on the Record machine. Try again." } } } },
  { surface: SURFACE, state: "Naming one", press: ["Name or delete"], replies: { "GET /api/chats": list(CHATS) } },
  { surface: SURFACE, state: "Asking before deleting", press: ["Name or delete", "Delete conversation"], replies: { "GET /api/chats": list(CHATS) } },
];
