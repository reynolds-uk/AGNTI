// The Work screen in every state, drawn from the real component with made-up data.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Work } from "../screens/Work.tsx";
import { NOW, filters, states } from "./work-data.ts";

type WorkState = (typeof states)[number];

const FILTER_LABELS: Record<string, string> = {
  running: "Running",
  "needs-you": "Needs you",
  finished: "Finished",
};

function isOnline(state: WorkState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

/** Keep the browser's online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

/** Press the state's filter once Work has loaded its counts, for a state the opening filter does not show. */
function PreparedWork({ state, children }: { state: WorkState; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const target = filters[state.state];

  useEffect(() => {
    if (!target) return;
    const container = ref.current;
    if (!container) return;
    const label = FILTER_LABELS[target];
    let frame = 0;
    let tries = 0;
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      const button = Array.from(container.querySelectorAll<HTMLButtonElement>('button[role="radio"]'))
        .find((item) => {
          const words = (item.textContent ?? "").replace(/\s+/g, " ").trim();
          return words === label || new RegExp(`^${label}\\s+\\d+$`).test(words);
        });
      if (button && new RegExp(`^${label}\\s+\\d+$`).test((button.textContent ?? "").replace(/\s+/g, " ").trim())) {
        if (button.getAttribute("aria-checked") !== "true") button.click();
        if (button.getAttribute("aria-checked") === "true") return;
      }
      tries += 1;
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [target, state.state]);

  return <div ref={ref}>{children}</div>;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <PreparedWork state={state}>
        <Work now={NOW} />
      </PreparedWork>
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
