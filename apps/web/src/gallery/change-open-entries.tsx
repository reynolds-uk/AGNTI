// Opening a change in every state, drawn from the real review sheet with made-up changes.
import type { ReactNode } from "react";
import { ChangeOpenSheet } from "../change-open.tsx";
import { states } from "./change-open-data.ts";

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <ChangeOpenSheet
      open
      task={state.task}
      onClose={() => {}}
    />
  ),
}));
