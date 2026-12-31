// The AIs screen, drawn from the real component with made-up data.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { AisScreen } from "../ais.tsx";
import { AIS_TITLE } from "../ais-model.ts";
import { SystemSectionView } from "../system-hub.tsx";
import { Page } from "../ui.tsx";
import { states } from "./ais-data.ts";

/** Presses each named button in turn, once it is on the page. */
function Pressed({ labels, children }: { labels: readonly string[]; children: ReactNode }) {
  const left = useRef([...labels]);
  useEffect(() => {
    let frame = 0;
    let tries = 0;
    let steady = 0;
    const tick = (): void => {
      const label = left.current[0];
      if (label === undefined || tries++ > 300) return;
      const found = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => (b.textContent ?? "").trim().startsWith(label));
      // A sheet settles for a moment after it is drawn, as it would before a thumb reached it.
      steady = found ? steady + 1 : 0;
      if (found && steady > 10) { left.current.shift(); steady = 0; found.click(); }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <>{children}</>;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <Page title={AIS_TITLE}>
      <Pressed labels={state.press ?? []}>
        <SystemSectionView><AisScreen first={state.first ?? null} firstPlans={state.plans ?? null} /></SystemSectionView>
      </Pressed>
    </Page>
  ),
}));
