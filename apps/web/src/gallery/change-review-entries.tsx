// The review screen in every state, drawn from the real component with made-up changes.
import type { ReactNode } from "react";
import { ChangeReview } from "../change-review.tsx";
import { states } from "./change-review-data.ts";

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <ChangeReview
      task={state.task}
      diff={state.diff}
      mark={state.mark ?? null}
      note={state.markNote ?? ""}
      saving={state.saving ?? false}
      problem={state.problem ?? null}
      onMark={() => {}}
    />
  ),
}));
