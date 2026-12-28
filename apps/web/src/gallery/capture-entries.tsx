// The Add a note sheet in every state, drawn from the real component with made-up data.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { CaptureSheet } from "../capture.tsx";
import { CAPTURE_SAVE_LABEL } from "../capture-model.ts";
import { drafts, states } from "./capture-data.ts";

type CaptureState = (typeof states)[number];

const AUTO_SAVE = new Set([
  "Saving",
  "Saved with Undo",
  "Saved to your record",
  "Long project name",
  "Refused",
]);

function isOnline(state: CaptureState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

/** Keep the browser's online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

/** Press Save once after the sheet mounts, for the states that show the result of saving. */
function AutoSave({ state, children }: { state: CaptureState; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const submit = AUTO_SAVE.has(state.state);

  useEffect(() => {
    if (!submit) return;
    const container = ref.current;
    if (!container) return;
    let frame = 0;
    let clicked = false;
    let tries = 0;
    const tick = () => {
      if (clicked) return;
      tries += 1;
      const button = Array.from(container.querySelectorAll("button"))
        .find((item) => (item.textContent ?? "").trim().startsWith(CAPTURE_SAVE_LABEL));
      if (button) {
        clicked = true;
        button.click();
        return;
      }
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [submit, state.state]);

  return <div ref={ref}>{children}</div>;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <AutoSave state={state}>
        <CaptureSheet
          open
          onClose={() => {}}
          initialDraft={drafts[state.state] ?? drafts.Empty}
        />
      </AutoSave>
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
