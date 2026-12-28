// Opening a change in every state, drawn from the real review sheet with made-up changes.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { ChangeOpenSheet } from "../change-open.tsx";
import { REVIEW_MARKS } from "../change-review-model.ts";
import { states } from "./change-open-data.ts";

type ChangeOpenState = (typeof states)[number];

function markLabel(mark: ChangeOpenState["choose"]): string | null {
  if (mark === undefined) return null;
  return REVIEW_MARKS.find((option) => option.id === mark)?.label ?? null;
}

/** Choose one mark after the sheet has read its change, for the states that show keeping a mark. */
function AutoMark({ state, children }: { state: ChangeOpenState; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const label = markLabel(state.choose);

  useEffect(() => {
    if (label === null) return;
    const container = ref.current;
    if (!container) return;
    let frame = 0;
    let clicked = false;
    let tries = 0;
    const tick = () => {
      if (clicked) return;
      tries += 1;
      const button = Array.from(container.querySelectorAll<HTMLElement>('[role="radio"]'))
        .find((item) => (item.textContent ?? "").trim() === label);
      if (button) {
        clicked = true;
        button.click();
        return;
      }
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [label, state.state]);

  return <div ref={ref}>{children}</div>;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <AutoMark state={state}>
      <ChangeOpenSheet
        open
        task={state.task}
        onClose={() => {}}
      />
    </AutoMark>
  ),
}));
