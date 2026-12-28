// The Today screen in every state, drawn from the real component with made-up data.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Today } from "../screens/Today.tsx";
import { PROMISE_DONE_LABEL } from "../promise-actions-model.ts";
import { LOADED_AT, namedFactoryState, states } from "./today-data.ts";

type TodayState = (typeof states)[number] | typeof namedFactoryState;
const allStates: readonly TodayState[] = [...states, namedFactoryState];

function isOnline(state: TodayState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

/** Keep the browser's online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

/** Press Done once after the promise loads, for the state that shows the result of marking one done. */
function AutoDone({ state, children }: { state: TodayState; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const armed = state.state === "Just marked one done";

  useEffect(() => {
    if (!armed) return;
    const container = ref.current;
    if (!container) return;
    let frame = 0;
    let clicked = false;
    let tries = 0;
    const tick = () => {
      if (clicked) return;
      tries += 1;
      const button = Array.from(container.querySelectorAll("button"))
        .find((item) => (item.getAttribute("aria-label") ?? "").startsWith(`${PROMISE_DONE_LABEL}: `));
      if (button) {
        clicked = true;
        button.click();
        return;
      }
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [armed, state.state]);

  return <div ref={ref}>{children}</div>;
}

export const entries = allStates.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <AutoDone state={state}>
        <Today firstDayFacts={state.firstDayFacts ?? null} now={LOADED_AT} />
      </AutoDone>
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
