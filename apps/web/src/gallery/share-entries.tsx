// Sharing a note to AGNTI in every state, drawn from the real screen, sign-in and Chat.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ShareNote } from "../share-note.tsx";
import type { SavedNote } from "../share-note.tsx";
import { SignIn } from "../screens/SignIn.tsx";
import { Chat } from "../screens/Chat.tsx";
import { Toast } from "../overlays.tsx";
import type { ToastMessage } from "../overlays.tsx";
import { chatStore } from "../chat-store.ts";
import { FRAME_OFFLINE_WHY } from "../frame-model.ts";
import { shareState } from "../share-model.ts";
import { states } from "./share-data.ts";
import type { ShareGalleryState } from "./share-data.ts";

const KEPT_TOAST: ToastMessage = {
  id: 1,
  text: "Kept as a note",
  onUndo: async () => undefined,
};

function isOnline(state: ShareGalleryState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

/** Keep the browser's online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

/** Press Keep once after the screen mounts, for the states that show saving, saved or refused. */
function AutoKeep({ state, children }: { state: ShareGalleryState; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const press = state.keep === true;

  useEffect(() => {
    if (!press) return;
    const container = ref.current;
    if (!container) return;
    let frame = 0;
    let clicked = false;
    let tries = 0;
    const tick = () => {
      if (clicked) return;
      tries += 1;
      const button = Array.from(container.querySelectorAll("button"))
        .find((item) => (item.textContent ?? "").trim() === "Keep");
      if (button) {
        clicked = true;
        button.click();
        return;
      }
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [press, state.state]);

  return <div ref={ref}>{children}</div>;
}

/** The screen after a shared note is kept: Chat shows the note and the app shows the toast. */
function SavedView({ saved, text }: { saved: SavedNote; text: string }) {
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const undoUntil = Date.parse(saved.undoUntil);
    chatStore.set((snapshot) => ({
      ...snapshot,
      conversationId: "gallery-share",
      said: [{
        key: 1,
        text,
        kind: "note",
        state: "kept",
        item: saved.item,
        undoUntil: Number.isFinite(undoUntil) ? undoUntil : undefined,
      }],
      offWords: null,
    }));
    setReady(true);
  }, [saved, text]);

  if (!ready) return null;
  return (
    <>
      <Chat />
      <Toast toast={KEPT_TOAST} onGone={() => undefined} />
    </>
  );
}

function DrivenShare({ state }: { state: ShareGalleryState }) {
  const [kept, setKept] = useState<{ saved: SavedNote; text: string } | null>(null);
  const online = isOnline(state);

  if (kept !== null) return <SavedView saved={kept.saved} text={kept.text} />;
  return (
    <>
      <AutoKeep state={state}>
        <ShareNote
          state={shareState(state.words)}
          online={online}
          offlineWhy={online ? null : FRAME_OFFLINE_WHY}
          onKept={(saved, text) => setKept({ saved, text })}
        />
      </AutoKeep>
      <SyncOnline online={online} />
    </>
  );
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => state.signedOut === true
    ? (
      <>
        <SignIn onDone={() => undefined} />
        <SyncOnline online={isOnline(state)} />
      </>
    )
    : <DrivenShare state={state} />,
}));
