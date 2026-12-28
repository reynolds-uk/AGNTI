// The job detail sheet in every state, drawn from the real component with made-up data.
import { useEffect } from "react";
import type { ReactNode } from "react";
import { JobDetailSheet } from "../job-detail.tsx";
import type { JobApproval, JobDetailInput } from "../job-detail-model.ts";
import { states } from "./job-detail-data.ts";

const GALLERY_NOW = new Date();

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

export const entries = states.map((state) => ({
  ...state,
  render: (): ReactNode => {
    const job = jobFor(state);
    return (
      <>
        <JobDetailSheet
          job={job}
          open
          onClose={() => {}}
          onStop={async () => {}}
          onRedirect={async () => {}}
          now={GALLERY_NOW}
        />
        <SyncOnline online={onlineFor(state)} />
      </>
    );
  },
}));
