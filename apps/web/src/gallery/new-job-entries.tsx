// The New job sheet in every state, drawn from the real component with made-up data.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { NewJobSheet } from "../new-job.tsx";
import { startJob } from "../work-api.ts";
import { againStates, presses, starts, states } from "./new-job-data.ts";
import type { GalleryPress } from "./new-job-data.ts";

type NewJobState = (typeof states)[number];

function isOnline(state: NewJobState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

/** Keep the browser's online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

function buttonFor(sheet: HTMLElement, press: GalleryPress): HTMLButtonElement | undefined {
  return Array.from(sheet.querySelectorAll("button")).find((button) => press === "say-public"
    ? button.getAttribute("role") === "radio" && button.textContent === "On"
    : button.hasAttribute("data-take-out"));
}

/** Presses the state's buttons once the sheet is drawn: the only way to a picture with the switch on. */
function Pressed({ list, children }: { list: readonly GalleryPress[]; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    let at = 0;
    let tries = 0;
    const tick = () => {
      const press = list[at];
      if (press === undefined || tries >= 300) return;
      tries += 1;
      const button = ref.current ? buttonFor(ref.current, press) : undefined;
      if (button) {
        button.click();
        at += 1;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [list]);
  return <div ref={ref}>{children}</div>;
}

const NO_PRESSES: readonly GalleryPress[] = [];

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <Pressed list={presses[state.state] ?? NO_PRESSES}>
        <NewJobSheet open onClose={() => {}} onStart={async (body) => { await startJob(body); }}
          initial={starts[state.state]} again={againStates.has(state.state)} />
      </Pressed>
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
