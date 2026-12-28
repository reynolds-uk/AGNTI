// Sharing a note to AGNTI in every state, drawn from the real screen and sign-in.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { ShareNote } from "../share-note.tsx";
import { SignIn } from "../screens/SignIn.tsx";
import { FRAME_OFFLINE_WHY } from "../frame-model.ts";
import { shareState } from "../share-model.ts";
import { states } from "./share-data.ts";
import type { ShareGalleryState } from "./share-data.ts";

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

function DrivenShare({ state }: { state: ShareGalleryState }) {
  const online = isOnline(state);
  return (
    <>
      <AutoKeep state={state}>
        <ShareNote
          state={shareState(state.words)}
          online={online}
          offlineWhy={online ? null : FRAME_OFFLINE_WHY}
          onDontKeep={() => undefined}
          onOpenItem={() => undefined}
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
