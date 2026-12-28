// The Chat screen and one answer in every state, drawn from the real components with made-up data.
import { useEffect, useLayoutEffect, useState } from "react";
import type { ReactNode } from "react";
import { Chat } from "../screens/Chat.tsx";
import { Answer } from "../answer.tsx";
import { chatStore } from "../chat-store.ts";
import { conversations, states } from "./chat-data.ts";

type ChatState = (typeof states)[number];

const ANSWER_ONLY = new Set([
  "Answer with three sources",
  "Long answer with list and code",
  "Answer marked unsupported",
  "Model not reachable",
]);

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
      <Chat />
      <SyncOnline online={isOnline(state)} />
    </>
  );
}

/** Draws the real Answer with the made-up turn's props. */
function PreparedAnswer({ state }: { state: ChatState }) {
  const turn = conversations[state.state]?.[0];
  const answer = turn?.answer;
  if (!turn || !answer) return null;
  return (
    <>
      <Answer
        text={answer.text}
        sources={answer.sources}
        used={answer.used}
        writing={answer.writing}
        error={answer.error}
        onStop={() => {}}
        onRetry={() => {}}
        about={turn.text}
      />
      <SyncOnline online={isOnline(state)} />
    </>
  );
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode =>
    ANSWER_ONLY.has(state.state)
      ? <PreparedAnswer state={state} />
      : <PreparedChat state={state} />,
}));
