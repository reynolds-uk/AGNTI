// What needs you, laid out by what it asks of you: the brief, then groups for approvals, stuck jobs and promises, then what changed while you were away.
import { Fragment, useEffect, useRef, useState } from "react";
import { CloudOff, Sun } from "lucide-react";
import { api } from "../api.ts";
import { openAddress, pushAddress } from "../address.ts";
import { FirstDaySection, useFirstDay } from "../first-day.tsx";
import type { StartGo } from "../start-rows.tsx";
import type { JobRow } from "../work-model.ts";
import { listApprovals } from "../work-api.ts";
import type { Approval as ServerApproval } from "../work-api.ts";
import { getActivity, getBrief, getToday, getTodayFactory } from "../today-api.ts";
import type { ActivityEvent, Today as TodayData, TodayFactoryLoaded } from "../today-api.ts";
import { rememberChosenFactory } from "../factories-model.ts";
import { setActiveFactory } from "../factory-api.ts";
import { FACTORY_PATH } from "../route-model.ts";
import { TODAY_FACTORY_GROUP, todayFactoryRow } from "../today-factory-model.ts";
import {
  ACTIVITY_SHOW_ALL,
  activityGroup,
  activityRows,
  readLastLooked,
  writeLastLooked,
} from "../activity-model.ts";
import type { Brief } from "../brief-model.ts";
import { BriefCard } from "../brief.tsx";
import { keepLastGood, readLastGood } from "../last-good.ts";
import { isOfflineFailure, staleWords } from "../last-good-model.ts";
import type { LastGoodEntry } from "../last-good-model.ts";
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
import { calendarDayKey } from "../promise-actions-model.ts";
import { itemAddress } from "../item-reader-model.ts";
import type { FirstDayAbilities, FirstDayFacts } from "../first-day-model.ts";
import { Page, Button, Empty, ErrorState, ListGroup, SectionHeader, SkeletonRows, useOnline } from "../ui.tsx";
import { ActivityRowView, CachedBriefCard, FactoryRowView, PromiseGroupHeader, TodayRow } from "./today-rows.tsx";
import { ActivitySheet, LaterSheet, PromiseActionsSheet } from "./today-sheets.tsx";
import { PromiseNoticeBar, usePromiseActions } from "./Today-parts.tsx";
import { longDay } from "../dates.ts";
import { useLive, useLiveUpdated } from "../live.ts";
import { useShownLoading } from "../use-shown-loading.ts";

const openPath = openAddress;

function openItem(id: number) {
  if (typeof window === "undefined" || !Number.isSafeInteger(id) || id < 1) return;
  const next = itemAddress(window.location.pathname, window.location.search, id);
  const current = `${window.location.pathname}${window.location.search}`;
  if (next !== current) {
    pushAddress(`${next}${window.location.hash}`);
  }
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function openLine(line: TodayLine) {
  openPath(line.address ?? "/work");
}

interface TodayLoaded {
  approvals: ServerApproval[];
  jobs: JobRow[];
  today: TodayData;
  activity: ActivityEvent[];
}

interface TodayKept extends TodayLoaded {
  brief: Brief | null;
}

function keptToday(value: unknown): TodayKept | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.approvals) || !Array.isArray(record.jobs) || !Array.isArray(record.activity)) {
    return null;
  }
  const today = record.today;
  if (typeof today !== "object" || today === null || Array.isArray(today)) return null;
  const summary = today as Partial<TodayData>;
  if (!Array.isArray(summary.stuck) || !Array.isArray(summary.commitments)) return null;
  const brief = record.brief;
  if (brief !== null && brief !== undefined
    && (typeof brief !== "object" || Array.isArray(brief))) {
    return null;
  }
  return {
    approvals: record.approvals as ServerApproval[],
    jobs: record.jobs as JobRow[],
    today: today as TodayData,
    activity: record.activity as ActivityEvent[],
    brief: (brief ?? null) as Brief | null,
  };
}

function todayLinesFor(
  data: TodayLoaded,
  now: Date,
  hidden: ReadonlySet<number> = new Set(),
  dueOverrides: Readonly<Record<number, string>> = {},
) {
  return todayLines({
    approvals: data.approvals,
    jobs: data.jobs,
    stuck: data.today.stuck,
    commitments: data.today.commitments
      .filter((commitment) => !hidden.has(commitment.id))
      .map((commitment) => ({
        ...commitment,
        due: dueOverrides[commitment.id] ?? commitment.due ?? null,
      })),
  }, now);
}

function todayKeys(data: TodayLoaded, now: Date): readonly string[] {
  return [
    ...todayLinesFor(data, now).map((line) => line.key),
    ...activityRows(data.activity).map((row) => `activity:${row.key}`),
  ];
}

export function Today({
  firstDayFacts: givenFacts,
  now: givenNow,
  onStart,
  refreshKey = 0,
}: {
  /** For the gallery: what the start knows, or null when it is over. */
  firstDayFacts?: (FirstDayFacts & FirstDayAbilities) | null;
  now?: Date;
  /** Opens the shell's own sheet for one of the first steps. */
  onStart?: (go: StartGo) => void;
  /** Changes when something was kept or brought in, so Today is read again. */
  refreshKey?: number;
} = {}) {
  // A given clock keeps a gallery state on its made-up day; without one, use the real clock.
  const now = givenNow ?? new Date();
  const [brief, setBrief] = useState<Brief | null>(null);
  const [briefLoading, setBriefLoading] = useState(true);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const [activityOpen, setActivityOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set());
  const leaveWrite = useRef<number | null>(null);
  // Read once when Today opens; only leaving Today moves the time on.
  const lastLooked = useRef<string | null>(null);
  if (lastLooked.current === null) lastLooked.current = readLastLooked(now);
  const hasBrief = useRef(false);
  const briefRef = useRef<Brief | null>(null);
  const activityRef = useRef<ActivityEvent[]>([]);
  const [lastGood, setLastGood] = useState<LastGoodEntry | null>(() => readLastGood("today"));
  const [offlineFailure, setOfflineFailure] = useState(false);
  const online = useOnline();
  const factory = useLive<TodayFactoryLoaded>({
    online,
    errorFallback: "The factory status could not be loaded.",
    read: () => getTodayFactory(),
  });

  const live = useLive<TodayLoaded>({
    online,
    errorFallback: TODAY_BAD_DATA_REASON,
    keys: (data) => todayKeys(data, now),
    read: async () => {
      try {
        const briefTask = getBrief()
          .then((data) => {
            hasBrief.current = true;
            briefRef.current = data;
            setBrief(data);
            setBriefError(null);
          })
          .catch((cause) => {
            if (!hasBrief.current) setBriefError((cause as Error).message);
          })
          .finally(() => setBriefLoading(false));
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
        const [main, activityEvents] = await Promise.all([mainTask, activityTask, briefTask]);
        setOfflineFailure(false);
        const kept = keepLastGood("today", {
          approvals: main.approvals,
          jobs: main.jobs,
          today: main.today,
          activity: activityEvents,
          brief: briefRef.current,
        });
        if (kept) setLastGood(kept);
        return { ...main, activity: activityEvents };
      } catch (cause) {
        setOfflineFailure(isOfflineFailure(cause));
        throw cause;
      }
    },
  });
  const loading = live.loading;
  const shownLoading = useShownLoading(loading);
  const cachedToday = lastGood === null ? null : keptToday(lastGood.data);
  const offlineNow = !online || offlineFailure
    || (live.error !== null && isOfflineFailure(live.error));
  const stale = offlineNow && lastGood !== null && cachedToday !== null
    ? { entry: lastGood, data: cachedToday }
    : null;
  const canAct = online && !offlineNow;
  const updated = useLiveUpdated(live.lastReadAt);
  const load = () => live.reload();
  const refreshActionParts = () => {
    getBrief()
      .then((data) => {
        hasBrief.current = true;
        briefRef.current = data;
        setBrief(data);
        setBriefError(null);
      })
      .catch(() => { /* The next full load tries again. */ });
    getActivity(fetch, lastLooked.current)
      .then((reply) => {
        const events = Array.isArray(reply.events) ? reply.events : [];
        activityRef.current = events;
        setActivity(events);
      })
      .catch(() => { /* The last activity stays until the next full load. */ });
  };
  useEffect(() => { void load(); }, [refreshKey]);
  useEffect(() => {
    if (leaveWrite.current !== null) {
      window.clearTimeout(leaveWrite.current);
      leaveWrite.current = null;
    }
    return () => {
      // A short deferral keeps React's development remount from counting as leaving Today.
      leaveWrite.current = window.setTimeout(() => {
        leaveWrite.current = null;
        writeLastLooked(givenNow);
      }, 0);
    };
  }, []);

  const {
    hiddenPromises,
    dueOverrides,
    promiseBusy,
    promiseUndoBusy,
    promiseNotice,
    laterLine,
    laterBusy,
    promiseMenu,
    setPromiseMenu,
    chosenDay,
    setChosenDay,
    laterError,
    setLaterError,
    setLaterLine,
    markDone,
    openLater,
    moveLater,
    undoPromise,
  } = usePromiseActions({
    canAct,
    commitments: live.data?.today.commitments,
    now,
    load,
    refreshActionParts,
  });

  const toggleGroup = (id: string) => {
    setOpenGroups((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const loadError = live.error;
  const effectiveData: TodayLoaded | null = stale !== null
    ? {
      approvals: stale.data.approvals,
      jobs: stale.data.jobs,
      today: stale.data.today,
      activity: stale.data.activity,
    }
    : live.data;
  const effectiveBrief = stale !== null ? stale.data.brief : brief;
  const effectiveBriefLoading = stale !== null ? false : briefLoading;
  const effectiveBriefError = stale !== null ? null : briefError;
  const effectiveActivity = stale !== null ? stale.data.activity : activity;
  const staleLineText = stale !== null ? staleWords(stale.entry.savedAt) : null;

  const start = useFirstDay({ now, refreshKey, given: givenFacts });
  const todayKey = calendarDayKey(now);

  const lines = effectiveData === null
    ? null
    : todayLinesFor(effectiveData, now, hiddenPromises, dueOverrides);

  const surface = todaySurface({
    online: stale !== null ? true : online,
    loading: stale !== null ? false : loading || shownLoading,
    error: stale !== null ? null : loadError,
    lines,
    startHereRows: start.state === "hidden" ? [] : start.rows,
    brief: effectiveBrief,
    briefLoading: stale !== null ? false : effectiveBriefLoading || loading || (shownLoading && loadError === null && online),
    briefError: effectiveBriefError,
  });

  const groups = surface.kind === "one" || surface.kind === "many"
    ? todayGroups(surface.lines)
    : [];
  const activitySection = surface.kind === "offline" ? null : activityGroup(effectiveActivity);
  const fresh = new Set<string>(live.newKeys);
  const groupTitles = groups.map((group) => group.title);
  const showStart = start.state !== "hidden"
    && (surface.kind === "empty" || surface.kind === "one" || surface.kind === "many");
  // On a new record the start has the screen to itself, without an empty brief's column beside it.
  const briefEmpty = surface.kind !== "offline" && surface.brief.kind === "ready"
    && surface.brief.brief.sections.every((section) => section.lines.length === 0);
  const factoryReply = factory.data === null || factory.data.kind === "none"
    ? null
    : factory.data.reply;
  const factoryRow = surface.kind === "one" || surface.kind === "many"
    ? todayFactoryRow(factoryReply)
    : null;
  const openFactoryRow = () => {
    if (factoryRow?.factory !== undefined) {
      rememberChosenFactory(factoryRow.factory);
      setActiveFactory(factoryRow.factory);
    }
    openPath(FACTORY_PATH);
  };
  const factorySection = factoryRow === null ? null : (
    <section aria-label={TODAY_FACTORY_GROUP}>
      <SectionHeader title={TODAY_FACTORY_GROUP} count={1} />
      <ListGroup label={TODAY_FACTORY_GROUP}>
        <FactoryRowView row={factoryRow} onOpen={openFactoryRow} />
      </ListGroup>
    </section>
  );
  const factoryAt = groups.findIndex((group) => group.id === "coming-up" || group.id === "no-date");

  return (
    <Page title="Today" line={(
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>{longDay(now)}</span>
        {updated !== null && <span className="text-text-tertiary">{updated}</span>}
      </span>
    )} wide>
      <p role="status" className="sr-only">{todayAnnouncement(surface)}</p>
      {staleLineText !== null && (
        <p role="status" className="mb-4 break-words text-md lg:text-sm text-text-secondary">{staleLineText}</p>
      )}
      {surface.kind === "offline" ? (
        <Empty icon={CloudOff} title={surface.title}
          action={<Button look="secondary" disabled why={surface.why}>{TODAY_RETRY_LABEL}</Button>}>
          {surface.body}
        </Empty>
      ) : (
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
          {surface.brief.kind !== "none" && !(showStart && briefEmpty) && (
            <div className="lg:order-2 lg:w-full lg:max-w-form lg:shrink-0">
              {surface.brief.kind === "loading" && shownLoading && <SkeletonRows label={surface.brief.label} />}
              {surface.brief.kind === "error" && (
                <ErrorState title={surface.brief.title} reason={surface.brief.reason}
                  onRetry={() => void load()} />
              )}
              {surface.brief.kind === "ready" && (
                stale !== null
                  ? <CachedBriefCard brief={surface.brief.brief} now={now} groupTitles={groupTitles} />
                  : <BriefCard brief={surface.brief.brief} now={now} loading={false} error={null}
                    onRetry={() => void load()} groupTitles={groupTitles} hideEmpty />
              )}
            </div>
          )}
          <div className="min-w-0 flex-1 lg:order-1">
            <PromiseNoticeBar promiseNotice={promiseNotice} promiseUndoBusy={promiseUndoBusy}
              canAct={canAct} undoPromise={undoPromise} />
            {surface.kind === "loading" && shownLoading && <SkeletonRows label={surface.label} />}
            {surface.kind === "error" && (
              <ErrorState title={surface.title} reason={surface.reason} onRetry={() => void load()} />
            )}
            {surface.kind === "empty" && start.state === "hidden" && (
              <Empty icon={Sun} title={surface.title}
                action={<Button look="secondary" onClick={() => openPath("/work")}>{TODAY_EMPTY_ACTION}</Button>}>
                {surface.body}
              </Empty>
            )}
            {(surface.kind === "one" || surface.kind === "many") && (
              <div className="flex flex-col gap-6">
                {groups.map((group, index) => {
                  const open = !group.folded || openGroups.has(group.id);
                  return (
                    <Fragment key={group.id}>
                      {factorySection !== null && index === (factoryAt === -1 ? groups.length : factoryAt) && factorySection}
                      <section aria-label={group.title}>
                        {group.folded ? (
                          <PromiseGroupHeader group={group} open={open} onToggle={() => toggleGroup(group.id)} />
                        ) : (
                          <SectionHeader title={group.title} count={group.lines.length} />
                        )}
                        {open && (
                          <ListGroup label={group.title}>
                            {group.lines.map((line) => (
                              <TodayRow key={line.key} line={line} isNew={fresh.has(line.key)}
                                busy={line.promiseId !== undefined && promiseBusy === line.promiseId}
                                offline={!canAct}
                                onOpen={() => {
                                  if (line.promiseId !== undefined) setPromiseMenu(line);
                                  else openLine(line);
                                }}
                                onDone={() => { void markDone(line); }} />
                            ))}
                          </ListGroup>
                        )}
                      </section>
                    </Fragment>
                  );
                })}
                {factorySection !== null && factoryAt === -1 && factorySection}
              </div>
            )}
            {showStart && (
              <div className={surface.kind === "empty" ? undefined : "mt-8"}><FirstDaySection start={start} onStart={onStart} /></div>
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
          </div>
        </div>
      )}
      <ActivitySheet open={activityOpen} onClose={() => setActivityOpen(false)}
        activity={effectiveActivity} fresh={fresh} onOpen={openPath} />
      <PromiseActionsSheet line={promiseMenu} canAct={canAct} laterBusy={laterBusy}
        onClose={() => setPromiseMenu(null)} onOpenItem={openItem} onLater={openLater} />
      <LaterSheet line={laterLine} canAct={canAct} laterBusy={laterBusy}
        chosenDay={chosenDay} todayKey={todayKey} error={laterError}
        onClose={() => setLaterLine(null)}
        onChosenDay={(value) => { setChosenDay(value); setLaterError(null); }}
        onMove={(choice) => { void moveLater(choice); }} />
    </Page>
  );
}
