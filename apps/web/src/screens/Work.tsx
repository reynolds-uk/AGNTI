// Jobs handed to agents (DS1 B18, B20): the record's real jobs, split by what they need.
import { useEffect, useState } from "react";
import { Briefcase, CircleCheck, Hand } from "lucide-react";
import { api } from "../api.ts";
import { Page, Empty, ErrorState, Segmented, SkeletonCard, useDesk, useShowSkeleton } from "../ui.tsx";
import { JobCard } from "../work.tsx";
import type { Job } from "../work.tsx";
import { counts, spentToday, visible } from "../work-model.ts";
import type { Filter, JobRow } from "../work-model.ts";
import { money } from "../dates.ts";

const FILTERS = [
  { value: "running" as const, label: "Running" },
  { value: "needs-you" as const, label: "Needs you" },
  { value: "finished" as const, label: "Finished" },
];
const EMPTY = {
  running: { icon: Briefcase, title: "Nothing running", body: "Jobs you hand to agents show here, with their time, their spend so far, and Stop." },
  "needs-you": { icon: Hand, title: "Nothing waits on you", body: "When a job asks to spend more or to send something, it waits here for your yes." },
  finished: { icon: CircleCheck, title: "Nothing finished yet", body: "Finished jobs show here with their verdict and what they cost." },
};

function toJob(j: JobRow): Job {
  const started = new Date(j.startedAt ?? j.createdAt);
  const ended = j.endedAt ? new Date(j.endedAt) : undefined;
  return {
    id: j.id,
    title: j.title,
    lane: j.lane,
    status: j.status,
    startedAt: Number.isNaN(started.getTime()) ? new Date(0) : started,
    endedAt: ended && !Number.isNaN(ended.getTime()) ? ended : undefined,
    spent: j.spentPence,
    budget: j.budgetPence,
    model: j.model ?? "",
    lastStep: j.lastStep ?? undefined,
    verdict: j.verdict ?? undefined,
  };
}

export function Work() {
  const [filter, setFilter] = useState<Filter>("running");
  const [jobs, setJobs] = useState<JobRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loading = jobs === null && !loadError;
  const skeleton = useShowSkeleton(loading);
  const desk = useDesk();

  const load = () => {
    setLoadError(null);
    return Promise.all([api.jobs("running"), api.jobs("needs-you"), api.jobs("finished")])
      .then(([running, needsYou, finished]) => setJobs([...running.jobs, ...needsYou.jobs, ...finished.jobs]))
      .catch((e) => setLoadError((e as Error).message));
  };
  useEffect(() => { void load(); }, []);

  const rows = jobs === null ? null : visible(jobs, filter);
  const total = jobs === null ? null : counts(jobs);
  const options = FILTERS.map((f) => ({
    value: f.value,
    label: total === null ? f.label : `${f.label} ${total[f.value]}`,
  }));
  const e = EMPTY[filter];

  return (
    <Page title="Work">
      <div className="mb-4 lg:max-w-form">
        <Segmented label="Show" value={filter} onChange={setFilter} options={options} />
        {desk && total !== null && (
          <p className="text-sm mt-2 text-text-secondary">
            Spent today <span className="font-mono tabular text-text">{money(spentToday(jobs ?? [], new Date()))}</span>
          </p>
        )}
      </div>
      {skeleton && (
        <div aria-busy="true" className="flex flex-col gap-3">
          <span className="sr-only">Loading jobs</span>
          {Array.from({ length: 3 }, (_, i) => <SkeletonCard key={i} />)}
        </div>
      )}
      {loadError && <ErrorState title="Couldn't load jobs" reason={loadError} onRetry={() => void load()} />}
      {!loadError && rows?.length === 0 && <Empty icon={e.icon} title={e.title}>{e.body}</Empty>}
      {!loadError && rows && rows.length > 0 && (
        <ul className="flex flex-col gap-3" aria-label="Jobs">
          {rows.map((j) => <li key={j.id}><JobCard job={toJob(j)} /></li>)}
        </ul>
      )}
    </Page>
  );
}
