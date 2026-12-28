// A schedule's sheet in every state, drawn from the real component with made-up schedules.
import type { ReactNode } from "react";
import { ScheduleSheet } from "../schedule-sheet.tsx";
import { states } from "./schedule-sheet-data.ts";

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <ScheduleSheet
      schedule={state.schedule}
      online={state.online}
      busy={state.busy}
      actionError={state.actionError}
      lastRun={state.lastRun}
      now={state.now}
      onClose={() => {}}
      onTogglePause={() => {}}
      onEnd={() => {}}
    />
  ),
}));
