// The app frame in every state, drawn from the real frame components with made-up data.
import { useEffect } from "react";
import type { ReactNode } from "react";
import { FramePreview } from "../App.tsx";
import { frameCounts } from "../frame-model.ts";
import type { FrameTabCounts } from "../frame-model.ts";
import { states } from "./frame-data.ts";

type FrameState = (typeof states)[number];

function countsFor(state: FrameState): FrameTabCounts {
  const reply = state.replies["GET /api/today"];
  if (!reply || "fail" in reply || "wait" in reply || reply.status >= 400) return {};
  return frameCounts(reply.body, new Date());
}

function isOnline(state: FrameState): boolean {
  return !Object.values(state.replies).some((reply) => "fail" in reply);
}

/** Keep the browser's online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <FramePreview counts={countsFor(state)} tab="work" />
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
