// What needs you, laid out by what it asks of you: the brief, then groups for approvals, stuck jobs and promises, then what changed while you were away.
import { useEffect, useRef, useState } from "react";
import { ChevronRight, CloudOff, Sun } from "lucide-react";
import { api } from "../api.ts";
import type { JobRow } from "../work-model.ts";
import { listApprovals } from "../work-api.ts";
import type { Approval as ServerApproval } from "../work-api.ts";
import { getActivity, getBrief, getToday } from "../today-api.ts";
import type { ActivityEvent, Today as TodayData } from "../today-api.ts";
import {
  ACTIVITY_GROUP_TITLE,
  ACTIVITY_SHOW_ALL,
  activityGroup,
  activityRows,
  readLastLooked,
  writeLastLooked,
} from "../activity-model.ts";
import type { ActivityRow } from "../activity-model.ts";
import type { Brief } from "../brief-model.ts";
import { BriefCard } from "../brief.tsx";
import {
  TODAY_BAD_DATA_REASON,
  TODAY_EMPTY_ACTION,
  TODAY_RETRY_LABEL,
  todayAnnouncement,
  todayGroups,
  todayLines,
  todaySurface,
} from "../today-model.ts";
import type { TodayLine } from "../today-model.ts";
import { getPacks } from "../packs-api.ts";
import { FIRST_DAY_TITLE, firstDayRows } from "../first-day-model.ts";
import type { FirstDayRow } from "../first-day-model.ts";
import { PasskeySetupSheet } from "../passkey-setup.tsx";
import { addPasskey } from "../passkey-api.ts";
import { Sheet } from "../overlays.tsx";
import { Page, Button, Empty, ErrorState, ListGroup, ListRow, SectionHeader, SkeletonRows, Tag, cx, useOnline } from "../ui.tsx";
import { longDay } from "../dates.ts";
import { useLive, useLiveUpdated } from "../live.ts";

const PACKS_DOCS = "https://docs.agnti.ai/use/packs/";

function openPath(path: string) {
  window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

function openWork(go: TodayLine["go"]) {
  openPath(go === "approval" ? "/work?filter=needs-you" : "/work");
}

function ActivityRowView({ row, isNew, onOpen }: { row: ActivityRow; isNew?: boolean; onOpen?: () => void }) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-md text-text">{row.title}</span>
        <span className="mt-0.5 block text-sm text-text-secondary">{row.detail}</span>
      </span>
      {isNew && <span className="shrink-0"><Tag>New</Tag></span>}
      {row.opens !== null && (
        <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
      )}
    </>
  );
  const look = "relative flex min-h-tap w-full items-center gap-3 px-4 py-3 text-left";
  return (
    <li className="list-row">
      {onOpen ? (
        <button type="button" onClick={onOpen}
          className={cx(look, "transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2")}>
          {body}
        </button>
      ) : <div className={look}>{body}</div>}
    </li>
  );
}

function TodayRow({ line, isNew, onOpen }: { line: TodayLine; isNew?: boolean; onOpen: () => void }) {
  return (
    <li className="list-row">
      <button type="button" onClick={onOpen}
        className={cx("relative flex min-h-tap w-full items-center gap-3 px-4 py-3 text-left",
          "transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2")}>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-md text-text">{line.title}</span>
          {(line.detail || line.overdue) && (
            <span className="mt-0.5 flex items-center gap-2 text-sm text-text-secondary">
              {line.overdue && (
                <span className="inline-flex h-5 shrink-0 items-center rounded-pill bg-danger-bg px-2 text-xs text-danger">
                  Overdue
                </span>
              )}
              {line.detail && <span>{line.detail}</span>}
            </span>
          )}
        </span>
        {isNew && <span className="shrink-0"><Tag>New</Tag></span>}
        {line.figure && (
          <span className="shrink-0 text-right font-mono tabular text-md text-text">{line.figure}</span>
        )}
        <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
      </button>
    </li>
  );
}

interface TodayLoaded {
  approvals: ServerApproval[];
  jobs: JobRow[];
  today: TodayData;
  activity: ActivityEvent[];
}

function todayLinesFor(data: TodayLoaded) {
  return todayLines({
    approvals: data.approvals,
    jobs: data.jobs,
    stuck: data.today.stuck,
    commitments: data.today.commitments.map((commitment) => ({
      ...commitment,
      due: commitment.due ?? null,
    })),
  }, new Date());
}

function todayKeys(data: TodayLoaded): readonly string[] {
  return [
    ...todayLinesFor(data).map((line) => line.key),
    ...activityRows(data.activity).map((row) => `activity:${row.key}`),
  ];
}

export function Today() {
  const [brief, setBrief] = useState<Brief | null>(null);
  const [briefLoading, setBriefLoading] = useState(true);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [packCount, setPackCount] = useState<number | null>(null);
  const [passkeySetup, setPasskeySetup] = useState(false);
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [activityOpen, setActivityOpen] = useState(false);
  // Read once when Today opens; only leaving Today moves the time on.
  const lastLooked = useRef<string | null>(null);
  if (lastLooked.current === null) lastLooked.current = readLastLooked();
  const hasBrief = useRef(false);
  const activityRef = useRef<ActivityEvent[]>([]);
  const online = useOnline();

  const live = useLive<TodayLoaded>({
    online,
    errorFallback: TODAY_BAD_DATA_REASON,
    keys: todayKeys,
    read: async () => {
      const briefTask = getBrief()
        .then((data) => {
          hasBrief.current = true;
          setBrief(data);
          setBriefError(null);
        })
        .catch((cause) => {
          if (!hasBrief.current) setBriefError((cause as Error).message);
        })
        .finally(() => setBriefLoading(false));
      const packsTask = getPacks()
        .then((packs) => { setPackCount(packs.length); })
        .catch(() => { /* Unknown stays unknown, so the row is left out. */ });
      const mainTask = Promise.all([
        listApprovals(),
        api.jobs("running"),
        api.jobs("needs-you"),
        api.jobs("finished"),
        getToday(),
      ]).then(([waiting, running, needsYou, finished, summary]) => ({
        approvals: waiting,
        jobs: [...running.jobs, ...needsYou.jobs, ...finished.jobs],
        today: summary,
      }));
      const activityTask = getActivity(fetch, lastLooked.current)
        .then((reply) => {
          const events = Array.isArray(reply.events) ? reply.events : [];
          activityRef.current = events;
          setActivity(events);
          return events;
        })
        .catch(() => activityRef.current);
      const [main, activityEvents] = await Promise.all([mainTask, activityTask, briefTask, packsTask]);
      return { ...main, activity: activityEvents };
    },
  });
  const updated = useLiveUpdated(live.lastReadAt);
  const load = () => live.reload();
  useEffect(() => { void load(); }, []);
  useEffect(() => () => writeLastLooked(), []);

  const loadError = live.error;
  const loading = live.loading;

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

  const lines = live.data === null ? null : todayLinesFor(live.data);

  const surface = todaySurface({
    online,
    loading,
    error: loadError,
    lines,
    startHereRows,
    brief,
    briefLoading,
    briefError,
  });

  const groups = surface.kind === "one" || surface.kind === "many"
    ? todayGroups(surface.lines)
    : [];
  const activitySection = surface.kind === "offline" ? null : activityGroup(activity);
  const fresh = new Set<string>(live.newKeys);
  const groupTitles = groups.map((group) => group.title);
  const emptyWelcome = surface.kind === "empty" && surface.startHereRows.length > 0;
  const showStartHere = surface.kind !== "offline" && surface.kind !== "error" && surface.startHereRows.length > 0;

  return (
    <Page title="Today" line={(
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>{longDay(new Date())}</span>
        {updated !== null && <span className="text-text-tertiary">{updated}</span>}
      </span>
    )} wide>
      <p role="status" className="sr-only">{todayAnnouncement(surface)}</p>
      {surface.kind === "offline" ? (
        <Empty icon={CloudOff} title={surface.title}
          action={<Button look="secondary" disabled why={surface.why}>{TODAY_RETRY_LABEL}</Button>}>
          {surface.body}
        </Empty>
      ) : (
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
          {surface.brief.kind !== "none" && (
            <div className="lg:order-2 lg:w-full lg:max-w-form lg:shrink-0">
              {surface.brief.kind === "loading" && <SkeletonRows label={surface.brief.label} />}
              {surface.brief.kind === "error" && (
                <ErrorState title={surface.brief.title} reason={surface.brief.reason}
                  onRetry={() => void load()} />
              )}
              {surface.brief.kind === "ready" && (
                <BriefCard brief={surface.brief.brief} now={new Date()} loading={false} error={null}
                  onRetry={() => void load()} groupTitles={groupTitles} hideEmpty />
              )}
            </div>
          )}
          <div className="min-w-0 flex-1 lg:order-1">
            {surface.kind === "loading" && <SkeletonRows label={surface.label} />}
            {surface.kind === "error" && (
              <ErrorState title={surface.title} reason={surface.reason} onRetry={() => void load()} />
            )}
            {surface.kind === "empty" && !emptyWelcome && (
              <Empty icon={Sun} title={surface.title}
                action={<Button look="secondary" onClick={() => openPath("/work")}>{TODAY_EMPTY_ACTION}</Button>}>
                {surface.body}
              </Empty>
            )}
            {(surface.kind === "one" || surface.kind === "many") && (
              <div className="flex flex-col gap-6">
                {groups.map((group) => (
                  <section key={group.id} aria-label={group.title}>
                    <SectionHeader title={group.title} count={group.lines.length} />
                    <ListGroup label={group.title}>
                      {group.lines.map((line) => (
                        <TodayRow key={line.key} line={line} isNew={fresh.has(line.key)}
                          onOpen={() => openWork(line.go)} />
                      ))}
                    </ListGroup>
                  </section>
                ))}
              </div>
            )}
            {activitySection !== null && (
              <section aria-label={activitySection.title} className="mt-6">
                <SectionHeader title={activitySection.title} />
                <ListGroup label={activitySection.title}>
                  {activitySection.rows.map((row) => (
                    <ActivityRowView key={row.key} row={row}
                      isNew={fresh.has(`activity:${row.key}`)}
                      onOpen={row.opens === null ? undefined : () => openPath(row.opens as string)} />
                  ))}
                </ListGroup>
                {activitySection.more > 0 && (
                  <div className="mt-2 flex justify-end">
                    <Button look="quiet" onClick={() => setActivityOpen(true)}>{ACTIVITY_SHOW_ALL}</Button>
                  </div>
                )}
              </section>
            )}
            {showStartHere && (
              <section aria-label={FIRST_DAY_TITLE} className={emptyWelcome ? undefined : "mt-8"}>
                <SectionHeader title={FIRST_DAY_TITLE} />
                <ListGroup label={FIRST_DAY_TITLE}>
                  {surface.startHereRows.map((row) => (
                    <ListRow key={row.key} title={row.title}
                      onClick={() => openFirstDay(row.go)}
                      trailing={<ChevronRight aria-hidden className="size-4 text-text-tertiary" strokeWidth={1.75} />} />
                  ))}
                </ListGroup>
              </section>
            )}
          </div>
        </div>
      )}
      <PasskeySetupSheet open={passkeySetup} onClose={() => setPasskeySetup(false)}
        onAdd={async (name) => { await addPasskey(name); }} />
      <Sheet open={activityOpen} title={ACTIVITY_GROUP_TITLE} onClose={() => setActivityOpen(false)}>
        <ListGroup label={ACTIVITY_GROUP_TITLE}>
          {activityRows(activity).map((row) => (
            <ActivityRowView key={row.key} row={row}
              isNew={fresh.has(`activity:${row.key}`)}
              onOpen={row.opens === null ? undefined : () => { setActivityOpen(false); openPath(row.opens as string); }} />
          ))}
        </ListGroup>
      </Sheet>
    </Page>
  );
}
