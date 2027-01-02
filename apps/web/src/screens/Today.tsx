// What needs you, laid out by what it asks of you: the brief, then groups for approvals, stuck jobs and promises, then what changed while you were away.
import { useEffect, useRef, useState } from "react";
import { CloudOff } from "lucide-react";
import { needsYou, todayStatement, toRead, weekAhead } from "../today-needs-model.ts";
import { WorkOnToday } from "../today-work.tsx";
import { todayWork } from "../work-list-model.ts";
import { useWork } from "../work-live.ts";
import { api } from "../api.ts";
import { openAddress, pushAddress } from "../address.ts";
import { FirstDaySection, useFirstDay } from "../first-day.tsx";
import type { StartGo } from "../start-rows.tsx";
import type { JobRow } from "../work-model.ts";
import { listApprovals } from "../work-api.ts";
import type { Approval as ServerApproval } from "../work-api.ts";
import { getActivity, getBrief, getToday, getTodayFactory } from "../today-api.ts";
import type { ActivityEvent, Today as TodayData, TodayFactoryLoaded } from "../today-api.ts";
import { DaySection } from "../calendar-day.tsx";
import { WaitingSection, useWaiting } from "../mail-waiting.tsx";
import { FEW } from "../mail-model.ts";
import { parseDays } from "../calendar-model.ts";
import type { DaysView } from "../calendar-model.ts";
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
  TODAY_RETRY_LABEL,
  morePromisesWords,
  promisesLeftOutWords,
  todayAnnouncement,
  todayGroups,
  todayLines,
  todaySurface,
} from "../today-model.ts";
import type { TodayLine } from "../today-model.ts";
import { calendarDayKey } from "../promise-actions-model.ts";
import { itemAddress } from "../item-reader-model.ts";
import type { FirstDayAbilities, FirstDayFacts } from "../first-day-model.ts";
import { Page, Button, Empty, ErrorState, ListGroup, SectionHeader, SkeletonRows, useDesk, useMedia, useOnline } from "../ui.tsx";
import { BESIDE_QUERY } from "../desk-model.ts";
import { ActivityRowView, AskBar, CachedBriefCard, FactoryRowView, NeedBlock, PromiseGroupHeader, ReadSection, TodayRow, WeekStrip } from "./today-rows.tsx";
import { ActivitySheet, LaterSheet, PromiseActionsSheet } from "./today-sheets.tsx";
import { PromiseNoticeBar, usePromiseActions } from "./Today-parts.tsx";
import { longDay } from "../dates.ts";
import { dayThere } from "../day-there.ts";
import { useLive } from "../live.ts";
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
  /** Today and tomorrow out of the calendars. Null while they were never read: Today does without them. */
  calendar: DaysView | null;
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
    calendar: parseDays(record.calendar),
    brief: (brief ?? null) as Brief | null,
  };
}

/** The days this device keeps for when AGNTI can't be reached. Very full ones are not kept, so that the rest of Today still is. */
const daysToKeep = (view: DaysView | null): DaysView | null => (view === null || JSON.stringify(view).length > 60_000 ? null : view);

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
    zone: data.today.zone,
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
  onAsk,
  refreshKey = 0,
}: {
  /** For the gallery: what the start knows, or null when it is over. */
  firstDayFacts?: (FirstDayFacts & FirstDayAbilities) | null;
  now?: Date;
  /** Opens the shell's own sheet for one of the first steps. */
  onStart?: (go: StartGo) => void;
  /** Opens Chat with its box ready. */
  onAsk?: () => void;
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
  const calendarRef = useRef<DaysView | null>(null);
  const [lastGood, setLastGood] = useState<LastGoodEntry | null>(() => readLastGood("today"));
  const [offlineFailure, setOfflineFailure] = useState(false);
  const online = useOnline();
  const desk = useDesk(), asksBeside = useMedia(BESIDE_QUERY);
  const waiting = useWaiting(FEW);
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
        const calendarTask = api.calendarDays(2).then((days) => (calendarRef.current = days)).catch(() => calendarRef.current);
        const [main, activityEvents, calendar] = await Promise.all([mainTask, activityTask, calendarTask, briefTask]);
        setOfflineFailure(false);
        const kept = keepLastGood("today", {
          approvals: main.approvals,
          jobs: main.jobs,
          today: main.today,
          activity: activityEvents,
          calendar: daysToKeep(calendar),
          brief: briefRef.current,
        });
        if (kept) setLastGood(kept);
        return { ...main, activity: activityEvents, calendar };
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
  // What is due goes by the day where AGNTI runs, which may not be the phone's.
  const day = dayThere(now, (stale?.data ?? live.data)?.today.zone);
  const canAct = online && !offlineNow;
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
        // A clock that was given is a made-up one.
        if (givenNow === undefined) writeLastLooked();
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
    now: day,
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
      calendar: stale.data.calendar,
    }
    : live.data;
  const effectiveBrief = stale !== null ? stale.data.brief : brief;
  const effectiveBriefLoading = stale !== null ? false : briefLoading;
  const effectiveBriefError = stale !== null ? null : briefError;
  const effectiveActivity = stale !== null ? stale.data.activity : activity;
  const staleLineText = stale !== null ? staleWords(stale.entry.savedAt) : null;

  const calendar = effectiveData?.calendar ?? null;
  const hasDay = calendar !== null && calendar.calendars.length > 0;
  const hasMail = waiting.view !== null && waiting.view.mailboxes.length > 0;
  const start = useFirstDay({ now, refreshKey, given: givenFacts, hasCalendar: calendar === null ? undefined : calendar.calendars.length > 0 });
  const todayKey = calendarDayKey(day);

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
  const work = todayWork(useWork().view), atWork = stale === null && (work.rows.length > 0 || work.more !== "");
  const known = surface.kind === "one" || surface.kind === "many" || surface.kind === "empty";
  const yours = atWork ? work.yours : [];
  const fresher = toRead(effectiveActivity, now, new Set(yours.flatMap((i) => (i.opens === null ? [] : [i.opens]))));
  const { now: needs, later } = needsYou(groups);
  const count = needs.reduce((n, group) => n + group.lines.length, 0);
  const ready = fresher.read.length + yours.length;
  const untouched = start.state !== "hidden" && start.untouched && ready === 0;
  const activitySection = surface.kind === "offline" ? null : activityGroup(known ? fresher.rest : effectiveActivity);
  const dated = !desk || effectiveData === null || !known ? [] : effectiveData.today.commitments
    .filter((c) => !hiddenPromises.has(c.id)).map((c) => ({ id: c.id, text: c.text, due: dueOverrides[c.id] ?? c.due ?? null }));
  const week = dated.length === 0 ? [] : weekAhead(dated, day, new Set(needs.flatMap((group) => group.lines.flatMap((l) => (l.promiseId === undefined ? [] : [l.promiseId])))));
  const weekShown = week.some((d) => d.items.length > 0);
  // What stands in the seven days is not listed again under them. The day after them is not among them.
  const lastDay = week.at(-1)?.key ?? "";
  const inWeek = new Set(weekShown ? dated.filter((p) => p.due !== null && p.due <= lastDay).map((p) => p.id) : []);
  const below = later.map((group) => (group.id !== "coming-up" || !weekShown ? group : { ...group, lines: group.lines.filter((l) => l.promiseId === undefined || !inWeek.has(l.promiseId)) }))
    .filter((group) => group.id !== "coming-up" || group.lines.length > 0);
  const more = (stale?.data ?? live.data)?.today.more ?? 0;
  // The list of those without a day says it itself. When there is none, the promises that are left out would go unsaid.
  const leftOut = known && more > 0 && !below.some((group) => group.id === "no-date") ? more : 0;
  const openPromise = (id: number) => {
    const line = lines?.find((l) => l.promiseId === id);
    if (line !== undefined) setPromiseMenu(line);
  };

  return (
    <Page title={longDay(day)} line={known && !untouched ? todayStatement(count, ready) : undefined} wide="full" bottom="composer">
      <p role="status" className="sr-only">{todayAnnouncement(surface)}</p>
      {staleLineText !== null && (
        <p role="status" className="mb-4 break-words text-md text-text-secondary">{staleLineText}</p>
      )}
      <PromiseNoticeBar promiseNotice={promiseNotice} promiseUndoBusy={promiseUndoBusy}
        canAct={canAct} undoPromise={undoPromise} />
      {surface.kind === "offline" ? (
        <Empty icon={CloudOff} title={surface.title}
          action={<Button look="secondary" disabled why={surface.why}>{TODAY_RETRY_LABEL}</Button>}>
          {surface.body}
        </Empty>
      ) : (
        <div className="flex flex-col gap-10 pb-8">
          {surface.kind === "loading" && shownLoading && <SkeletonRows label={surface.label} />}
          {surface.kind === "error" && (
            <ErrorState title={surface.title} reason={surface.reason} onRetry={() => void load()} />
          )}
          {known && count > 0 && (
            <div className="list-group max-w-reading">
              {needs.map((group) => (
                <ul key={group.id} aria-label={group.title} className="contents">
                  {group.lines.map((line) => (
                    <NeedBlock key={line.key} line={line} offline={!canAct}
                      busy={line.promiseId !== undefined && promiseBusy === line.promiseId}
                      onOpen={() => { if (line.promiseId !== undefined) setPromiseMenu(line); else openLine(line); }}
                      onDone={() => { void markDone(line); }} />
                  ))}
                </ul>
              ))}
            </div>
          )}
          {known && (hasDay || fresher.read.length > 0 || hasMail || atWork) && (
            <div className={"columns-that-fit items-start gap-10 lg:gap-x-12"}>
              {hasDay && <DaySection view={calendar} now={givenNow} />}
              <div className={hasDay ? "flex min-w-0 flex-col gap-10 empty:hidden" : "contents"}>
                {fresher.read.length > 0 && <ReadSection items={fresher.read} onOpen={openPath} />}
                <WaitingSection waiting={waiting} />
              </div>
              {atWork && <WorkOnToday now={now} />}
            </div>
          )}
          {weekShown && <WeekStrip days={week} onOpen={openPromise} />}
          {showStart && <div className="max-w-reading"><FirstDaySection start={start} onStart={onStart} /></div>}
          <div className="columns-that-fit gap-10 lg:gap-x-12">
            {below.map((group) => {
              const open = !group.folded || openGroups.has(group.id);
              return (
                <section key={group.id} aria-label={group.title} className="min-w-0">
                  {group.folded ? (
                    <PromiseGroupHeader group={group} more={more} open={open} onToggle={() => toggleGroup(group.id)} />
                  ) : (
                    <SectionHeader title={group.title} />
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
                  {open && group.folded === true && more > 0 && <p className="mt-3 text-sm text-text-secondary">{morePromisesWords(group.lines.length, more)}</p>}
                </section>
              );
            })}
            {factorySection}
            {activitySection !== null && (
              <section aria-label={activitySection.title} className="min-w-0">
                <SectionHeader title={activitySection.title} />
                <ListGroup label={activitySection.title}>
                  {activitySection.rows.map((row) => (
                    <ActivityRowView key={row.key} row={row}
                      isNew={fresh.has(`activity:${row.key}`)}
                      onOpen={row.opens === null ? undefined : () => openPath(row.opens as string)} />
                  ))}
                </ListGroup>
                {activitySection.more > 0 && (
                  <div className="-ml-5 mt-1 lg:-ml-4">
                    <Button look="quiet" onClick={() => setActivityOpen(true)}>{ACTIVITY_SHOW_ALL}</Button>
                  </div>
                )}
              </section>
            )}
            {surface.brief.kind !== "none" && !(showStart && briefEmpty) && (
              <div className="min-w-0">
                {surface.brief.kind === "error" && (
                  <ErrorState title={surface.brief.title} reason={surface.brief.reason}
                    onRetry={() => void load()} />
                )}
                {surface.brief.kind === "ready" && (
                  stale !== null
                    ? <CachedBriefCard brief={surface.brief.brief} now={now} groupTitles={groupTitles} />
                    : <BriefCard brief={surface.brief.brief} now={now} loading={false} error={null}
                      onRetry={() => void load()} groupTitles={groupTitles} hideEmpty plain={known} />
                )}
              </div>
            )}
          </div>
          {leftOut > 0 && <p className="max-w-reading text-sm text-text-secondary">{promisesLeftOutWords(leftOut)}</p>}
        </div>
      )}
      {onAsk !== undefined && !asksBeside && <AskBar onAsk={onAsk} />}
      <ActivitySheet open={activityOpen} onClose={() => setActivityOpen(false)}
        activity={effectiveActivity} fresh={fresh} onOpen={openPath} />
      <PromiseActionsSheet line={promiseMenu} canAct={canAct} laterBusy={laterBusy}
        onClose={() => setPromiseMenu(null)} onDone={(line) => { void markDone(line); }} onOpenItem={openItem} onLater={openLater} />
      <LaterSheet line={laterLine} canAct={canAct} laterBusy={laterBusy}
        chosenDay={chosenDay} todayKey={todayKey} error={laterError}
        onClose={() => setLaterLine(null)}
        onChosenDay={(value) => { setChosenDay(value); setLaterError(null); }}
        onMove={(choice) => { void moveLater(choice); }} />
    </Page>
  );
}
