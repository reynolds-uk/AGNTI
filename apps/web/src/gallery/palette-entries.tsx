// The command palette in every state, drawn from the real component with made-up words.
import type { ReactNode } from "react";
import { Palette } from "../palette.tsx";
import { states } from "./palette-data.ts";

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <Palette
      open
      onClose={() => {}}
      onRun={() => {}}
      initialQuery={state.query}
    />
  ),
}));
