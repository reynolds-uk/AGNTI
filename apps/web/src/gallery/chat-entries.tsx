// The Chat screen in every state, drawn from the real component with made-up data.
import { useEffect, useLayoutEffect, useState } from "react";
import type { ReactNode } from "react";
import { Chat } from "../screens/Chat.tsx";
import { chatStore } from "../chat-store.ts";
import { conversations, states } from "./chat-data.ts";

type ChatState = (typeof states)[number];

const CONVERSATION_ID = "gallery-chat";

function isOnline(state: ChatState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

/** Keep the browser's online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

/** Chat's desk gallery shows the sources panel for the states that have sources, whatever this device chose. */
function ChatScreen({ state }: { state: ChatState }) {
  const keepSources = state.state === "Answer with three sources" || state.state === "A long thread";
  return keepSources ? <Chat showSources /> : <Chat />;
}

/** Puts the made-up conversation in the store before the real Chat screen opens. */
function PreparedChat({ state }: { state: ChatState }) {
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    chatStore.set((snap) => ({
      ...snap,
      conversationId: CONVERSATION_ID,
      said: conversations[state.state] ?? [],
      offWords: null,
    }));
    setReady(true);
  }, [state]);

  if (!ready) return null;
  return (
    <>
      <ChatScreen state={state} />
      <SyncOnline online={isOnline(state)} />
    </>
  );
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => <PreparedChat state={state} />,
}));
