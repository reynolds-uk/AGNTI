// The Bring in notes sheet in every state, drawn from the real component with made-up files.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { BringInSheet } from "../bring-in.tsx";
import type { PickedFile } from "../bring-in-model.ts";
import { states } from "./bring-in-data.ts";

type BringInState = (typeof states)[number];

const WORDS = new TextEncoder().encode("- A made-up note\n");

function picked(state: BringInState): PickedFile[] | undefined {
  return state.files?.map((file) => ({ ...file, arrayBuffer: async () => WORDS.slice().buffer }));
}

function isOnline(state: BringInState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

/** Keep the browser's online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

/** Turns Confidential on and presses Bring in, for the states that show what follows. */
function Pressed({ state, children }: { state: BringInState; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = ref.current;
    if (!state.press || !container) return;
    let frame = 0;
    let tries = 0;
    let marked = state.confidential !== true;
    const tick = () => {
      tries += 1;
      const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("button"));
      const go = buttons.find((button) => /^Bring in \d/.test((button.textContent ?? "").trim()));
      if (go && marked) { go.click(); return; }
      if (go) {
        buttons.find((button) => (button.textContent ?? "").trim() === "On")?.click();
        marked = true;
      }
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [state]);
  return <div ref={ref}>{children}</div>;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <Pressed state={state}>
        <BringInSheet open onClose={() => {}} projectId={state.projectId ?? null} files={picked(state)} />
      </Pressed>
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
