// What needs you, what finished, what moved (DS1 B20): waiting approvals and real jobs from the record.
import { useEffect, useState } from "react";
import { ChevronRight, Sun } from "lucide-react";
import { api } from "../api.ts";
import type { JobRow } from "../work-model.ts";
import { listApprovals } from "../work-api.ts";
import type { Approval as ServerApproval } from "../work-api.ts";
import { todayLines } from "../today-model.ts";
import type { TodayLine } from "../today-model.ts";
import { Page, Empty, ErrorState, ListGroup, ListRow, SkeletonRows, useShowSkeleton } from "../ui.tsx";
import { longDay } from "../dates.ts";

function openWork(go: TodayLine["go"]) {
  const path = go === "approval" ? "/work?filter=needs-you" : "/work";
  window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

export function Today() {
  const [approvals, setApprovals] = useState<ServerApproval[] | null>(null);
  const [jobs, setJobs] = useState<JobRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loading = (approvals === null || jobs === null) && !loadError;
  const skeleton = useShowSkeleton(loading);

  const load = () => {
    setLoadError(null);
    return Promise.all([listApprovals(), api.jobs("running"), api.jobs("needs-you"), api.jobs("finished")])
      .then(([waiting, running, needsYou, finished]) => {
        setApprovals(waiting);
        setJobs([...running.jobs, ...needsYou.jobs, ...finished.jobs]);
      })
      .catch((e) => setLoadError((e as Error).message));
  };
  useEffect(() => { void load(); }, []);

  const lines = approvals !== null && jobs !== null
    ? todayLines({ approvals, jobs }, new Date())
    : [];

  return (
    <Page title="Today" line={longDay(new Date())}>
      {skeleton && <SkeletonRows label="Loading Today" />}
      {loadError && <ErrorState title="Couldn't load Today" reason={loadError} onRetry={() => void load()} />}
      {!loadError && approvals !== null && jobs !== null && lines.length === 0 && (
        <Empty icon={Sun} title="Nothing needs you">
          When work finishes, waits for your yes, or a promise falls due, it shows here first.
        </Empty>
      )}
      {!loadError && lines.length > 0 && (
        <ListGroup label="What needs you">
          {lines.map((line) => (
            <ListRow key={line.key} title={line.words}
              onClick={() => openWork(line.go)}
              trailing={<ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />} />
          ))}
        </ListGroup>
      )}
    </Page>
  );
}
