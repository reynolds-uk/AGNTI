// The job detail sheet in every state, drawn from the real component with made-up data.
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { JobDetailSheet } from "../job-detail.tsx";
import type { JobApproval, JobDetailInput } from "../job-detail-model.ts";
import { RESULT_KEEP_LABEL } from "../result-model.ts";
import { states } from "./job-detail-data.ts";

const GALLERY_NOW = new Date("2026-12-20T09:05:00.000Z");

type JobDetailState = (typeof states)[number];

interface DetailJob {
  id: string;
  title: string;
  lane: string;
  status: JobDetailInput["status"];
  model: string | null;
  budgetPence: number;
  spentPence: number;
  lastStep: string | null;
  verdict: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

interface DetailBody {
  job: DetailJob;
  approvals: JobApproval[];
  steps: { at: string; line: string }[];
}

function jobReply(state: JobDetailState): { id: string; reply: JobDetailState["replies"][string] } {
  for (const [key, reply] of Object.entries(state.replies)) {
    const match = /^GET \/api\/jobs\/(.+)$/.exec(key);
    if (match) return { id: match[1], reply };
  }
  throw new Error(`missing job reply for ${state.state}`);
}

const JOBS_BY_ID = new Map<string, DetailJob>();
for (const state of states) {
  for (const reply of Object.values(state.replies)) {
    if ("wait" in reply || "fail" in reply || reply.status >= 400) continue;
    const body = reply.body as DetailBody | null;
    if (body && body.job && typeof body.job.id === "string") {
      JOBS_BY_ID.set(body.job.id, body.job);
    }
  }
}

function jobFor(state: JobDetailState): JobDetailInput & { id: string } {
  const { id, reply } = jobReply(state);
  if (!("wait" in reply) && !("fail" in reply) && reply.status < 400) {
    const body = reply.body as DetailBody | null;
    if (body && body.job) return body.job;
  }
  const known = JOBS_BY_ID.get(id);
  if (known) return known;
  throw new Error(`no job data for ${state.state}`);
}

function onlineFor(state: JobDetailState): boolean {
  return !("fail" in jobReply(state).reply);
}

/** Keep the sheet's browser online flag in step with the state being shown. */
function SyncOnline({ online }: { online: boolean }) {
  useEffect(() => {
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  }, [online]);
  return null;
}

/** Press Keep once after the sheet mounts, for the state that shows the kept result. */
function AutoKeep({ state, children }: { state: JobDetailState; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const submit = state.state === "Kept in the record";
  useEffect(() => {
    if (!submit) return;
    const container = ref.current;
    if (!container) return;
    let frame = 0;
    let clicked = false;
    let tries = 0;
    const tick = () => {
      if (clicked) return;
      tries += 1;
      const button = Array.from(container.querySelectorAll("button"))
        .find((item) => (item.textContent ?? "").trim().startsWith(RESULT_KEEP_LABEL));
      if (button) {
        clicked = true;
        button.click();
        return;
      }
      if (tries < 300) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [submit, state.state]);
  return <div ref={ref}>{children}</div>;
}

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => {
    const job = jobFor(state);
    return (
      <>
        <AutoKeep state={state}>
          <JobDetailSheet
            job={job}
            open
            onClose={() => {}}
            onStop={async () => {}}
            onRedirect={async () => {}}
            onAnswer={async () => {}}
            now={GALLERY_NOW}
          />
        </AutoKeep>
        <SyncOnline online={onlineFor(state)} />
      </>
    );
  },
}));
