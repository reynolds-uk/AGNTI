// The words of the Conversations sheet.
import type { ChatLine } from "./chats-api.ts";
import { countWords } from "./count-words.ts";
import { clock, shortDay } from "./dates.ts";

export const CHATS_TITLE = "Conversations";
export const CHATS_FIND = "Find a conversation";
export const CHATS_LOADING = "Loading your conversations";
export const CHATS_ERROR_TITLE = "Couldn't load your conversations";
export const CHATS_EMPTY_TITLE = "No conversations yet";
export const CHATS_EMPTY_BODY = "Ask something in Chat and it is kept here, on every device you sign in on.";
export const CHATS_NONE_FOUND = "No conversation holds those words.";
export const CHATS_BACK = "All conversations";
export const CHATS_MORE = "Show older ones";
export const CHATS_DELETE = "Delete conversation";
export const CHATS_DELETE_TITLE = "Delete this conversation?";
export const NAME_LIMIT = 120;
export const CHAT_WRITING = "Being answered";
export const CHAT_ANSWERED = "New answer";

export const deleteWords = (chat: ChatLine): string =>
  `“${chat.title}” goes from every device and cannot be brought back. Notes you kept in it stay in your record. A backup made before now still holds it.`;

export function nameProblem(name: string): string | null {
  if (name === "") return "Give it a name";
  return [...name].length > NAME_LIMIT ? `Keep the name to ${NAME_LIMIT} characters` : null;
}

/** Under a conversation's name: where the words were found, or when it was last used and how long it is. */
export function chatLineWords(chat: ChatLine, now = new Date()): string {
  if (chat.found !== null) return chat.found;
  if (chat.writing === true) return CHAT_WRITING;
  const at = new Date(chat.lastAt);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  // The day itself stands over the group.
  const near = [now, yesterday].some((d) => at.toDateString() === d.toDateString());
  return [near ? clock(at) : shortDay(at, now), countWords(chat.turns, "question", "questions")].filter((w) => w !== "").join(" · ");
}
