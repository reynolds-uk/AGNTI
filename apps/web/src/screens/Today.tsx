// What needs you, what finished, what moved (DS1 B20): the brief, then waiting approvals and real jobs.
import { useEffect, useState } from "react";
import { ChevronRight, Sun } from "lucide-react";
import { api } from "../api.ts";
import type { JobRow } from "../work-model.ts";
import { listApprovals } from "../work-api.ts";
import type { Approval as ServerApproval } from "../work-api.ts";
import { getBrief, getToday } from "../today-api.ts";
import type { Today as TodayData } from "../today-api.ts";
import type { Brief } from "../brief-model.ts";
import { BriefCard } from "../brief.tsx";
import { todayLines } from "../today-model.ts";
import type { TodayLine } from "../today-model.ts";
import { getPacks } from "../packs-api.ts";
import { FIRST_DAY_TITLE, firstDayRows } from "../first-day-model.ts";
import type { FirstDayRow } from "../first-day-model.ts";
import { PasskeySetupSheet } from "../passkey-setup.tsx";
import { addPasskey } from "../passkey-api.ts";
import { Page, Empty, ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows, useShowSkeleton } from "../ui.tsx";
import { longDay } from "../dates.ts";

const PACKS_DOCS = "https://docs.agnti.ai/use/packs/";

function openPath(path: string) {
  window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

function openWork(go: TodayLine["go"]) {
  openPath(go === "approval" ? "/work?filter=needs-you" : "/work");
}

export function Today() {
  const [brief, setBrief] = useState<Brief | null>(null);
  const [briefLoading, setBriefLoading] = useState(true);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [approvals, setApprovals] = useState<ServerApproval[] | null>(null);
  const [jobs, setJobs] = useState<JobRow[] | null>(null);
  const [today, setToday] = useState<TodayData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [packCount, setPackCount] = useState<number | null>(null);
  const [passkeySetup, setPasskeySetup] = useState(false);
  const loading = (approvals === null || jobs === null || today === null) && !loadError;
  const skeleton = useShowSkeleton(loading);

  const loadBrief = () => {
    setBriefError(null);
    setBriefLoading(true);
    return getBrief()
      .then((data) => setBrief(data))
      .catch((e) => setBriefError((e as Error).message))
      .finally(() => setBriefLoading(false));
  };

  const load = () => {
    setLoadError(null);
    return Promise.all([listApprovals(), api.jobs("running"), api.jobs("needs-you"), api.jobs("finished"), getToday()])
      .then(([waiting, running, needsYou, finished, summary]) => {
        setApprovals(waiting);
        setJobs([...running.jobs, ...needsYou.jobs, ...finished.jobs]);
        setToday(summary);
      })
      .catch((e) => setLoadError((e as Error).message));
  };
  useEffect(() => { void loadBrief(); }, []);
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    let live = true;
    void getPacks()
      .then((packs) => { if (live) setPackCount(packs.length); })
      .catch(() => { /* Unknown stays unknown, so the row is left out. */ });
    return () => { live = false; };
  }, []);

  // The server reports loaded packs at /api/packs. It does not yet report how many notes the
  // record holds or whether a passkey is set up, so those facts stay unknown and their rows
  // are left out rather than guessed.
  const startHereRows = firstDayRows({
    hasPacks: packCount === null ? undefined : packCount > 0,
  });

  const openFirstDay = (go: FirstDayRow["go"]) => {
    if (go === "chat") openPath("/chat");
    else if (go === "packs") window.open(PACKS_DOCS, "_blank", "noopener,noreferrer");
    else setPasskeySetup(true);
  };

  const lines = approvals !== null && jobs !== null && today !== null
    ? todayLines({
      approvals,
      jobs,
      stuck: today.stuck,
      commitments: today.commitments.map((commitment) => ({
        ...commitment,
        due: commitment.due ?? null,
      })),
    }, new Date())
    : [];

  return (
    <Page title="Today" line={longDay(new Date())} wide>
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_var(--container-form)] lg:items-start lg:gap-8">
      <div className="empty:hidden lg:order-2">
        <BriefCard brief={brief} now={new Date()} loading={briefLoading} error={briefError}
          onRetry={() => void loadBrief()} />
      </div>
      <div className="min-w-0 lg:order-1">
      {skeleton && <SkeletonRows label="Loading Today" />}
      {loadError && <ErrorState title="Couldn't load Today" reason={loadError} onRetry={() => void load()} />}
      {!loadError && approvals !== null && jobs !== null && today !== null && lines.length === 0 && (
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
      {!loadError && startHereRows.length > 0 && (
        <section aria-label={FIRST_DAY_TITLE} className="mt-8">
          <SectionHeader title={FIRST_DAY_TITLE} />
          <ListGroup label={FIRST_DAY_TITLE}>
            {startHereRows.map((row) => (
              <ListRow key={row.key} title={row.title}
                onClick={() => openFirstDay(row.go)}
                trailing={<ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />} />
            ))}
          </ListGroup>
        </section>
      )}
      </div>
      </div>
      <PasskeySetupSheet open={passkeySetup} onClose={() => setPasskeySetup(false)}
        onAdd={async (name) => { await addPasskey(name); }} />
    </Page>
  );
}
