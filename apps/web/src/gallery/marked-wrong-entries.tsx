// The Marked wrong sheet in every state, drawn from the real component with made-up replies.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { MarkedWrong } from "../marked-wrong.tsx";
import { MARKED_WRONG_SETTLE_LABEL, MARKED_WRONG_TITLE } from "../marked-wrong-model.ts";
import { Sheet } from "../overlays.tsx";
import { states } from "./marked-wrong-data.ts";
import type { MarkedWrongGalleryState } from "./marked-wrong-data.ts";

/** Keep the browser's online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

/** Press Settled once after the list loads, for the states that show settling or a refusal. */
function AutoSettle({ state, children }: { state: MarkedWrongGalleryState; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.settle !== true) return;
    const container = ref.current;
    if (!container) return;
    let frame = 0;
    let tries = 0;
    let clicked = false;
    const tick = () => {
      if (clicked) return;
      tries += 1;
      const button = Array.from(container.querySelectorAll("button"))
        .find((item) => (item.textContent ?? "").trim() === MARKED_WRONG_SETTLE_LABEL);
      if (button) {
        clicked = true;
        button.click();
        return;
      }
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [state.settle, state.state]);
  return <div ref={ref}>{children}</div>;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <SyncOnline online={state.state !== "Offline"} />
      <AutoSettle state={state}>
        <Sheet open title={MARKED_WRONG_TITLE} onClose={() => {}}>
          <MarkedWrong />
        </Sheet>
      </AutoSettle>
    </>
  ),
}));
