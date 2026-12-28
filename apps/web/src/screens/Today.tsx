// What needs you, laid out by what it asks of you: the brief, then groups for approvals, stuck jobs and promises, then what changed while you were away.
import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, CloudOff, Sun } from "lucide-react";
import { api } from "../api.ts";
import { pushAddress } from "../address.ts";
import type { JobRow } from "../work-model.ts";
import { listApprovals } from "../work-api.ts";
import type { Approval as ServerApproval } from "../work-api.ts";
import { getActivity, getBrief, getToday, markPromiseDone, movePromiseDue } from "../today-api.ts";
import type { ActivityEvent, PromiseActionReply, Today as TodayData } from "../today-api.ts";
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
import { BRIEF_STALE_NOTE, briefView } from "../brief-model.ts";
import { BriefCard } from "../brief.tsx";
import { keepLastGood, readLastGood } from "../last-good.ts";
import { isOfflineFailure, staleWords } from "../last-good-model.ts";
import type { LastGoodEntry } from "../last-good-model.ts";
import {
  TODAY_BAD_DATA_REASON,
  TODAY_EMPTY_ACTION,
  TODAY_GROUP_HIDE,
  TODAY_GROUP_SHOW,
  TODAY_RETRY_LABEL,
  todayAnnouncement,
  todayGroups,
  todayLines,
  todaySurface,
} from "../today-model.ts";
import type { TodayGroup, TodayLine } from "../today-model.ts";
import {
  PROMISE_ACTIONS_TITLE,
  PROMISE_DAY_REQUIRED,
  PROMISE_DONE_NOTICE,
  PROMISE_FAILED_REASON,
  PROMISE_LATER_CHOICES,
  PROMISE_LATER_LABEL,
  PROMISE_LATER_NOTICE,
  PROMISE_LATER_TITLE,
  PROMISE_MOVE_LABEL,
  PROMISE_OFFLINE_WHY,
  PROMISE_OPEN_LABEL,
  PROMISE_UNDO_FAILED_REASON,
  PROMISE_UNDO_LABEL,
  PROMISE_UNDO_MS,
  PROMISE_WORKING_WHY,
  calendarDayKey,
  promiseDoneLabel,
  promiseLaterLabel,
  promiseLaterRequest,
} from "../promise-actions-model.ts";
import { itemAddress } from "../item-reader-model.ts";
import type { PromiseLaterChoice } from "../promise-actions-model.ts";
import { getPacks } from "../packs-api.ts";
import { FIRST_DAY_TITLE, firstDayRows } from "../first-day-model.ts";
import type { FirstDayRow } from "../first-day-model.ts";
import { PasskeySetupSheet } from "../passkey-setup.tsx";
import { addPasskey } from "../passkey-api.ts";
import { Sheet } from "../overlays.tsx";
import { Page, Button, Card, Empty, ErrorState, Field, ListGroup, ListRow, SectionHeader, SkeletonRows, Tag, cx, useOnline } from "../ui.tsx";
import { longDay } from "../dates.ts";
import { useLive, useLiveUpdated } from "../live.ts";

const PACKS_DOCS = "https://docs.agnti.ai/use/packs/";

type PromiseNotice =
  | {
    id: number;
    kind: "done";
    text: string;
    actionId: number;
    promiseId: number;
  }
  | {
    id: number;
    kind: "due";
    text: string;
    actionId: number;
    promiseId: number;
    previousDue: string | null;
  }
  | { id: number; kind: "error"; text: string };

function openPath(path: string) {
  pushAddress(path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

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

function errorReason(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message.trim() !== ""
    ? cause.message
    : fallback;
}

function ActivityRowView({ row, isNew, onOpen }: { row: ActivityRow; isNew?: boolean; onOpen?: () => void }) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-md text-text">{row.title}</span>
        <span className="mt-0.5 block break-words text-sm text-text-secondary">{row.detail}</span>
      </span>
      {isNew && <span className="shrink-0"><Tag>New</Tag></span>}
      {row.opens !== null && (
        <ChevronRight aria-hidden className="size-4 shrink-0 text-text-tertiary" strokeWidth={1.75} />
      )}
    </>
  );
  const look = "relative flex w-full items-center gap-3 px-4 py-3 text-left";
  return (
    <li className="list-row">
      {onOpen ? (
        <button type="button" onClick={onOpen}
          className={cx("min-h-tap", look, "transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2")}>
          {body}
        </button>
      ) : <div className={cx("min-h-tap", look)}>{body}</div>}
    </li>
  );
}

function TodayRow({ line, isNew, onOpen, onDone, busy, offline }: {
  line: TodayLine;
  isNew?: boolean;
  onOpen: () => void;
  onDone?: () => void;
  busy?: boolean;
  offline?: boolean;
}) {
  const detail = (
    <span className="mt-0.5 flex min-w-0 items-center gap-2 text-sm text-text-secondary">
      {line.overdue && (
        <span className="inline-flex h-5 shrink-0 items-center rounded-pill bg-danger-bg px-2 text-xs text-danger">
          Overdue
        </span>
      )}
      {line.detail && <span className="min-w-0 truncate">{line.detail}</span>}
      {isNew && <span className="shrink-0"><Tag>New</Tag></span>}
    </span>
  );
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block line-clamp-2 break-words text-md text-text">{line.title}</span>
        {(line.detail || line.overdue || isNew) && detail}
      </span>
      {line.figure && (
        <span className="shrink-0 text-right font-mono tabular text-md text-text">{line.figure}</span>
      )}
    </>
  );
  const openClass = cx(
    "relative flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-2 text-left",
    "transition-colors duration-fast ease-out hover:bg-surface-hover active:bg-surface-selected focus-visible:-outline-offset-2",
  );
  const openButton = (
    <button type="button" onClick={onOpen} className={cx("min-h-tap", openClass)}>{body}</button>
  );
  if (line.promiseId === undefined) {
    return <li className="list-row">{openButton}</li>;
  }
  const off = Boolean(offline || busy);
  const why = offline ? PROMISE_OFFLINE_WHY : busy ? PROMISE_WORKING_WHY : undefined;
  return (
    <li className="list-row">
      <div className="flex min-h-tap items-center gap-2">
        {openButton}
        <span className="flex shrink-0 items-center pr-2">
          <button type="button"
            aria-label={promiseDoneLabel(line.title)}
            disabled={off && !why}
            aria-disabled={off && why ? true : undefined}
            title={off ? why : undefined}
            onClick={off ? undefined : onDone}
            className={cx(
              "btn inline-flex size-11 shrink-0 items-center justify-center rounded-pill text-text-secondary",
              "transition-colors duration-fast ease-out",
              "enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected",
              "focus-visible:-outline-offset-2 disabled:text-text-disabled aria-disabled:text-text-disabled",
              "disabled:cursor-not-allowed aria-disabled:cursor-not-allowed",
            )}>
            <Check aria-hidden className="size-5" strokeWidth={1.75} />
          </button>
        </span>
      </div>
    </li>
  );
}

function PromiseGroupHeader({ group, open, onToggle }: {
  group: TodayGroup;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="mb-3 flex min-h-tap items-center justify-between gap-2">
      <h2 className="text-sm flex min-w-0 items-center gap-2 break-words font-medium text-text-secondary">
        {group.title}
        <span className="font-mono tabular text-text-tertiary">{group.lines.length}</span>
      </h2>
      <button type="button" aria-expanded={open} onClick={onToggle}
        className={cx("btn h-11 rounded-control px-3 text-md font-medium text-text-secondary",
          "transition-colors duration-fast ease-out",
          "enabled:hover:bg-surface-hover enabled:hover:text-text enabled:active:bg-surface-selected",
          "focus-visible:-outline-offset-2")}>
        {open ? TODAY_GROUP_HIDE : TODAY_GROUP_SHOW}
      </button>
    </div>
  );
}

interface TodayLoaded {
  approvals: ServerApproval[];
  jobs: JobRow[];
  today: TodayData;
  activity: ActivityEvent[];
}

interface TodayKept extends TodayLoaded {
  brief: Brief | null;
  packCount: number | null;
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
  const packCount = record.packCount;
  if (packCount !== null && packCount !== undefined && typeof packCount !== "number") return null;
  return {
    approvals: record.approvals as ServerApproval[],
    jobs: record.jobs as JobRow[],
    today: today as TodayData,
    activity: record.activity as ActivityEvent[],
    brief: (brief ?? null) as Brief | null,
    packCount: typeof packCount === "number" ? packCount : null,
  };
}

function CachedBriefCard({ brief, groupTitles }: { brief: Brief; groupTitles: string[] }) {
  const view = briefView(brief, new Date(), groupTitles);
  return (
    <Card label="The brief">
      <h2 className="text-xl break-words">{view.headline}</h2>
      {view.time && <p className="text-sm mt-1 text-text-secondary">Written {view.time}</p>}
      {view.sections.length > 0 && (
        <div className="mt-4 flex flex-col gap-6">
          {view.sections.map((section, i) => (
            <section key={i} className="flex flex-col">
              <SectionHeader title={section.title} count={section.lines.length + section.more} />
              <ul className="flex flex-col gap-1">
                {section.lines.map((line, j) => (
                  <li key={j} className="text-md break-words text-text">{line}</li>
                ))}
              </ul>
              {section.more > 0 && (
                <p className="text-md mt-2 text-text-tertiary">and {section.more} more</p>
              )}
            </section>
          ))}
        </div>
      )}
      {view.stale && <p className="text-md mt-4 text-text-tertiary">{BRIEF_STALE_NOTE}</p>}
    </Card>
  );
}

function todayLinesFor(
  data: TodayLoaded,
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
  const [hiddenPromises, setHiddenPromises] = useState<ReadonlySet<number>>(() => new Set());
  const [dueOverrides, setDueOverrides] = useState<Readonly<Record<number, string>>>({});
  const [promiseBusy, setPromiseBusy] = useState<number | null>(null);
  const [promiseUndoBusy, setPromiseUndoBusy] = useState(false);
  const [promiseNotice, setPromiseNotice] = useState<PromiseNotice | null>(null);
  const [laterLine, setLaterLine] = useState<TodayLine | null>(null);
  const [promiseMenu, setPromiseMenu] = useState<TodayLine | null>(null);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set());
  const [chosenDay, setChosenDay] = useState("");
  const [laterError, setLaterError] = useState<string | null>(null);
  const [laterBusy, setLaterBusy] = useState(false);
  const noticeId = useRef(0);
  const leaveWrite = useRef<number | null>(null);
  // Read once when Today opens; only leaving Today moves the time on.
  const lastLooked = useRef<string | null>(null);
  if (lastLooked.current === null) lastLooked.current = readLastLooked();
  const hasBrief = useRef(false);
  const briefRef = useRef<Brief | null>(null);
  const packCountRef = useRef<number | null>(null);
  const activityRef = useRef<ActivityEvent[]>([]);
  const [lastGood, setLastGood] = useState<LastGoodEntry | null>(() => readLastGood("today"));
  const [offlineFailure, setOfflineFailure] = useState(false);
  const online = useOnline();

  const live = useLive<TodayLoaded>({
    online,
    errorFallback: TODAY_BAD_DATA_REASON,
    keys: todayKeys,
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
        const packsTask = getPacks()
          .then((packs) => {
            packCountRef.current = packs.length;
            setPackCount(packs.length);
          })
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
        setOfflineFailure(false);
        const kept = keepLastGood("today", {
          approvals: main.approvals,
          jobs: main.jobs,
          today: main.today,
          activity: activityEvents,
          brief: briefRef.current,
          packCount: packCountRef.current,
        });
        if (kept) setLastGood(kept);
        return { ...main, activity: activityEvents };
      } catch (cause) {
        setOfflineFailure(isOfflineFailure(cause));
        throw cause;
      }
    },
  });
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
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (leaveWrite.current !== null) {
      window.clearTimeout(leaveWrite.current);
      leaveWrite.current = null;
    }
    return () => {
      // A short deferral keeps React's development remount from counting as leaving Today.
      leaveWrite.current = window.setTimeout(() => {
        leaveWrite.current = null;
        writeLastLooked();
      }, 0);
    };
  }, []);

  useEffect(() => {
    if (promiseNotice === null || promiseNotice.kind === "error") return;
    const timer = window.setTimeout(() => {
      setPromiseNotice((current) => (current === promiseNotice ? null : current));
    }, PROMISE_UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [promiseNotice]);

  const nextNoticeId = () => {
    noticeId.current += 1;
    return noticeId.current;
  };

  const hidePromiseRow = (id: number) => {
    setHiddenPromises((current) => {
      const next = new Set(current);
      next.add(id);
      return next;
    });
  };

  const showPromiseRow = (id: number) => {
    setHiddenPromises((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  };

  const markDone = async (line: TodayLine) => {
    if (!canAct || promiseBusy !== null || line.promiseId === undefined) return;
    const promiseId = line.promiseId;
    hidePromiseRow(promiseId);
    setPromiseBusy(promiseId);
    setPromiseNotice(null);
    try {
      const reply: PromiseActionReply = await markPromiseDone(promiseId);
      setPromiseNotice({
        id: nextNoticeId(),
        kind: "done",
        text: PROMISE_DONE_NOTICE,
        actionId: reply.item.id,
        promiseId,
      });
      refreshActionParts();
    } catch (cause) {
      showPromiseRow(promiseId);
      setPromiseNotice({
        id: nextNoticeId(),
        kind: "error",
        text: errorReason(cause, PROMISE_FAILED_REASON),
      });
    } finally {
      setPromiseBusy(null);
    }
  };

  const openLater = (line: TodayLine) => {
    setChosenDay("");
    setLaterError(null);
    setLaterLine(line);
  };

  const toggleGroup = (id: string) => {
    setOpenGroups((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const moveLater = async (choice: PromiseLaterChoice) => {
    const line = laterLine;
    if (!canAct || laterBusy || line === null || line.promiseId === undefined) return;
    const request = promiseLaterRequest(choice, chosenDay, new Date());
    if (!request.ok) {
      setLaterError(request.error);
      return;
    }
    const promiseId = line.promiseId;
    const currentDue = Object.prototype.hasOwnProperty.call(dueOverrides, promiseId)
      ? dueOverrides[promiseId]
      : live.data?.today.commitments.find((commitment) => commitment.id === promiseId)?.due ?? null;
    setLaterBusy(true);
    setPromiseBusy(promiseId);
    setLaterError(null);
    setPromiseNotice(null);
    try {
      const reply = await movePromiseDue(promiseId, request.body);
      const movedDue = reply.due ?? null;
      if (movedDue !== null) {
        setDueOverrides((current) => ({ ...current, [promiseId]: movedDue }));
      }
      setLaterLine(null);
      setPromiseNotice({
        id: nextNoticeId(),
        kind: "due",
        text: PROMISE_LATER_NOTICE,
        actionId: reply.item.id,
        promiseId,
        previousDue: currentDue,
      });
      refreshActionParts();
    } catch (cause) {
      setLaterError(errorReason(cause, PROMISE_FAILED_REASON));
    } finally {
      setLaterBusy(false);
      setPromiseBusy(null);
    }
  };

  const undoPromise = async () => {
    if (!canAct || promiseNotice === null || promiseNotice.kind === "error" || promiseUndoBusy) return;
    const notice = promiseNotice;
    setPromiseUndoBusy(true);
    try {
      await api.undo(notice.actionId);
      if (notice.kind === "done") {
        showPromiseRow(notice.promiseId);
      } else {
        setDueOverrides((current) => {
          const next = { ...current };
          if (notice.previousDue === null) delete next[notice.promiseId];
          else next[notice.promiseId] = notice.previousDue;
          return next;
        });
      }
      setPromiseNotice(null);
      void load();
    } catch (cause) {
      setPromiseNotice({
        id: nextNoticeId(),
        kind: "error",
        text: errorReason(cause, PROMISE_UNDO_FAILED_REASON),
      });
    } finally {
      setPromiseUndoBusy(false);
    }
  };

  const loadError = live.error;
  const loading = live.loading;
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
  const effectivePackCount = stale !== null ? stale.data.packCount : packCount;
  const effectiveActivity = stale !== null ? stale.data.activity : activity;
  const staleLineText = stale !== null ? staleWords(stale.entry.savedAt) : null;

  // The server reports loaded packs at /api/packs. It does not yet report how many notes the
  // record holds or whether a passkey is set up, so those facts stay unknown and their rows
  // are left out rather than guessed.
  const startHereRows = firstDayRows({
    hasPacks: effectivePackCount === null ? undefined : effectivePackCount > 0,
  });

  const openFirstDay = (go: FirstDayRow["go"]) => {
    if (go === "chat") openPath("/chat");
    else if (go === "packs") window.open(PACKS_DOCS, "_blank", "noopener,noreferrer");
    else setPasskeySetup(true);
  };

  const lines = effectiveData === null
    ? null
    : todayLinesFor(effectiveData, hiddenPromises, dueOverrides);

  const surface = todaySurface({
    online: stale !== null ? true : online,
    loading: stale !== null ? false : loading,
    error: stale !== null ? null : loadError,
    lines,
    startHereRows,
    brief: effectiveBrief,
    briefLoading: effectiveBriefLoading,
    briefError: effectiveBriefError,
  });

  const groups = surface.kind === "one" || surface.kind === "many"
    ? todayGroups(surface.lines)
    : [];
  const activitySection = surface.kind === "offline" ? null : activityGroup(effectiveActivity);
  const fresh = new Set<string>(live.newKeys);
  const groupTitles = groups.map((group) => group.title);
  const emptyWelcome = surface.kind === "empty" && surface.startHereRows.length > 0;
  const showStartHere = surface.kind !== "offline" && surface.kind !== "error" && surface.startHereRows.length > 0;
  const todayKey = calendarDayKey(new Date());

  return (
    <Page title="Today" line={(
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>{longDay(new Date())}</span>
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
          {surface.brief.kind !== "none" && (
            <div className="lg:order-2 lg:w-full lg:max-w-form lg:shrink-0">
              {surface.brief.kind === "loading" && <SkeletonRows label={surface.brief.label} />}
              {surface.brief.kind === "error" && (
                <ErrorState title={surface.brief.title} reason={surface.brief.reason}
                  onRetry={() => void load()} />
              )}
              {surface.brief.kind === "ready" && (
                stale !== null
                  ? <CachedBriefCard brief={surface.brief.brief} groupTitles={groupTitles} />
                  : <BriefCard brief={surface.brief.brief} now={new Date()} loading={false} error={null}
                    onRetry={() => void load()} groupTitles={groupTitles} hideEmpty />
              )}
            </div>
          )}
          <div className="min-w-0 flex-1 lg:order-1">
            {promiseNotice !== null && (
              <div role={promiseNotice.kind === "error" ? "alert" : "status"}
                className={cx("mb-4 flex min-h-tap items-center justify-between gap-3 rounded-card border px-4 py-2 text-sm",
                  promiseNotice.kind === "error"
                    ? "border-danger bg-danger-bg text-danger"
                    : "border-border bg-surface text-text")}>
                <span className="min-w-0 flex-1 break-words">{promiseNotice.text}</span>
                {promiseNotice.kind !== "error" && (
                  <Button look="quiet" waiting={promiseUndoBusy}
                    disabled={!canAct} why={!canAct ? PROMISE_OFFLINE_WHY : undefined}
                    onClick={() => void undoPromise()}>
                    {PROMISE_UNDO_LABEL}
                  </Button>
                )}
              </div>
            )}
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
                {groups.map((group) => {
                  const open = !group.folded || openGroups.has(group.id);
                  return (
                    <section key={group.id} aria-label={group.title}>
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
                  );
                })}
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
          {activityRows(effectiveActivity).map((row) => (
            <ActivityRowView key={row.key} row={row}
              isNew={fresh.has(`activity:${row.key}`)}
              onOpen={row.opens === null ? undefined : () => { setActivityOpen(false); openPath(row.opens as string); }} />
          ))}
        </ListGroup>
      </Sheet>
      <Sheet open={promiseMenu !== null} title={PROMISE_ACTIONS_TITLE} onClose={() => setPromiseMenu(null)}>
        <div className="flex flex-col gap-4">
          <p className="text-sm break-words text-text-secondary">{promiseMenu?.title ?? ""}</p>
          <div className="flex flex-col gap-2">
            {promiseMenu?.promiseId !== undefined && (
              <Button look="secondary" wide onClick={() => {
                const line = promiseMenu;
                setPromiseMenu(null);
                if (line?.promiseId !== undefined) openItem(line.promiseId);
              }}>
                {PROMISE_OPEN_LABEL}
              </Button>
            )}
            <Button look="secondary" wide
              label={promiseMenu === null ? undefined : promiseLaterLabel(promiseMenu.title)}
              disabled={!canAct || laterBusy}
              why={!canAct ? PROMISE_OFFLINE_WHY : laterBusy ? PROMISE_WORKING_WHY : undefined}
              onClick={() => {
                const line = promiseMenu;
                if (line === null) return;
                setPromiseMenu(null);
                openLater(line);
              }}>
              {PROMISE_LATER_LABEL}
            </Button>
          </div>
        </div>
      </Sheet>
      <Sheet open={laterLine !== null} title={PROMISE_LATER_TITLE} onClose={() => setLaterLine(null)}>
        <div className="flex flex-col gap-4">
          <p className="text-sm break-words text-text-secondary">{laterLine?.title ?? ""}</p>
          <div className="flex flex-col gap-2">
            {PROMISE_LATER_CHOICES.filter((choice) => choice.value !== "chosen").map((choice) => (
              <Button key={choice.value} look="secondary" wide
                disabled={!canAct || laterBusy}
                why={!canAct ? PROMISE_OFFLINE_WHY : laterBusy ? PROMISE_WORKING_WHY : undefined}
                onClick={() => { void moveLater(choice.value); }}>
                {choice.label}
              </Button>
            ))}
          </div>
          <form className="flex flex-col gap-3"
            onSubmit={(event) => { event.preventDefault(); void moveLater("chosen"); }}>
            <Field label={PROMISE_LATER_CHOICES[2].label} type="date" min={todayKey}
              value={chosenDay} onChange={(event) => { setChosenDay(event.target.value); setLaterError(null); }} />
            <Button type="submit" wide waiting={laterBusy}
              disabled={!canAct || laterBusy || chosenDay.trim() === ""}
              why={!canAct
                ? PROMISE_OFFLINE_WHY
                : laterBusy
                  ? PROMISE_WORKING_WHY
                  : chosenDay.trim() === ""
                    ? PROMISE_DAY_REQUIRED
                    : undefined}>
              {PROMISE_MOVE_LABEL}
            </Button>
          </form>
          {laterError !== null && <p role="alert" className="text-sm break-words text-danger">{laterError}</p>}
        </div>
      </Sheet>
    </Page>
  );
}
