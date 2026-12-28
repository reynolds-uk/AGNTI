// The Today screen in every state, drawn from the real component with made-up data.
import { useEffect } from "react";
import type { ReactNode } from "react";
import { Today } from "../screens/Today.tsx";
import { states } from "./today-data.ts";

type TodayState = (typeof states)[number];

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

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => (
    <>
      <Today />
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
