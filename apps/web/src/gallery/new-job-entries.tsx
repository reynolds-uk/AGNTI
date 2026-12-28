// The New job sheet in every state, drawn from the real component with made-up data.
import { useEffect } from "react";
import type { ReactNode } from "react";
import { NewJobSheet } from "../new-job.tsx";
import { startJob } from "../work-api.ts";
import { starts, states } from "./new-job-data.ts";

type NewJobState = (typeof states)[number];

function isOnline(state: NewJobState): boolean {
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
      <NewJobSheet open onClose={() => {}} onStart={async (body) => { await startJob(body); }}
        initial={starts[state.state]} />
      <SyncOnline online={isOnline(state)} />
    </>
  ),
}));
