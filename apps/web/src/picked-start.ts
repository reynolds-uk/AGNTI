// From a mail or an event to Chat: the question stands ready in the box, for the owner to add to and send. Nothing is sent here.
import { openAddress } from "./address.ts";
import { readChatBox, writeChatBox } from "./chat-box.ts";
import { chatStore } from "./chat-store.ts";
import type { ChatProject, ChatSnapshot } from "./chat-store.ts";
import type { Picked, PickedInBox } from "./picked-model.ts";
import type { ChatBox } from "./chat-box.ts";

/** The box with the question in it. What was typed there stays before it, unless AGNTI put it there and nobody changed it. */
export function boxWith(box: ChatBox, picked: Picked, words: string): ChatBox & { picked: PickedInBox } {
  const typed = box.picked && box.text.trim() === box.picked.words ? "" : box.text.trimEnd();
  return { text: typed.trim() === "" || typed === words ? words : `${typed}\n\n${words}`, kind: null, picked: { kind: picked.kind, id: picked.id, words } };
}
/** Whether something in the conversation is on this device alone, so that it can't be left. */
export const heldHere = (snap: Pick<ChatSnapshot, "said">): boolean => snap.said.some((s) => s.also === undefined && (s.state === "sending" || s.state === "failed" || (s.asked === true && s.turnId === undefined)));

let fresh = false;
/** Whether Chat was opened with a question just now. Asked once. */
export function takeFresh(): boolean { const was = fresh; fresh = false; return was; }

/** Shows the question where the owner is, on a screen with the room. True when it did. */
let beside: (() => boolean) | null = null;
export function onAskFrom(show: () => boolean): () => void { beside = show; return () => { if (beside === show) beside = null; }; }

/** Opens Chat in a conversation of its own, inside the project when there is one. */
export function askFrom(picked: Picked, words: string, project: ChatProject | null): void {
  writeChatBox(boxWith(readChatBox(), picked, words));
  if (chatStore.get().said.length > 0 && !heldHere(chatStore.get())) chatStore.newConversation();
  chatStore.set(({ web: _, ...snap }) => ({ ...snap, project }));
  fresh = true;
  if (beside?.() !== true) openAddress("/chat");
}
