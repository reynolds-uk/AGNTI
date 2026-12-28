// When something breaks: both states drawn from the real screen guard and the real unknown-address page.
import type { ReactNode } from "react";
import { FramePreview } from "../frame-preview.tsx";
import { NotFoundScreen } from "../frame-parts.tsx";
import { NOT_FOUND_TITLE } from "../route-model.ts";
import { ScreenGuard } from "../screen-guard.tsx";
import { states } from "./guard-data.ts";

function BrokenScreen(): ReactNode {
  throw new Error("This screen broke on purpose in the gallery.");
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => state.state === "Unknown address"
    ? (
      <FramePreview tab="today" title={NOT_FOUND_TITLE}>
        <NotFoundScreen onToday={() => undefined} />
      </FramePreview>
    )
    : (
      <FramePreview tab="today">
        <ScreenGuard onToday={() => undefined}>
          <BrokenScreen />
        </ScreenGuard>
      </FramePreview>
    ),
}));
