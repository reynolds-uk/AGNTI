// A schedule's sheet in every state, with made-up schedules for a small building firm.
import type { ScheduleRow } from "../schedules-api.ts";

interface GalleryReply {
  status: number;
  body: unknown;
}

type Reply = GalleryReply | { fail: true } | { wait: true };

export interface GalleryScheduleSheetState {
  surface: string;
  state: string;
  note?: string;
  lead?: boolean;
  replies: Record<string, Reply>;
  schedule: ScheduleRow;
  online: boolean;
  busy: string | null;
  actionError: string | null;
  lastRun: string | null;
  now: Date;
}

export const NOW = new Date("2026-12-20T08:00:00.000Z");

const SURFACE = "A schedule's sheet";
const NEXT_MORNING = "2026-12-21T07:00:00.000Z";
const NEXT_EARLY = "2026-12-21T06:30:00.000Z";

function schedule(id: number, overrides: Partial<ScheduleRow> = {}): ScheduleRow {
  return {
    id,
    title: "Check the timber delivery",
    lane: "build",
    ask: "Read the timber yard's delivery note for the garden room and list anything that has changed.",
    budgetPence: 150,
    rule: "weekdays 07:00",
    nextRunAt: NEXT_MORNING,
    lastJobId: null,
    paused: false,
    createdAt: "2026-12-12T09:00:00.000Z",
    endedAt: null,
    ...overrides,
  };
}

const LONG_TITLE =
  "Check every delivery note for the garden room, the kitchen refit and the hallway repairs before the morning briefing";

const LONG_ASK =
  "Read the delivery notes from the timber yard, the tile merchant and the kitchen supplier for this week and list every change to quantities, dates and prices. Flag anything that moves a delivery into next week, anything that costs more than the budget line, and anything that needs a second decision before the order is confirmed. Put the answer in one short list grouped by supplier so it can be read out at the morning briefing.";

const RUNNING = schedule(1, { lastJobId: "job-timber-delivery" });
const PAUSED = schedule(2, {
  title: "Plan the family week",
  lane: "research",
  ask: "Look over the family week around half term and flag anything that clashes with the boiler visit.",
  rule: "daily 06:30",
  nextRunAt: NEXT_EARLY,
  lastJobId: "job-family-week",
  paused: true,
});
const NEVER_RUN = schedule(3, {
  title: "Check the scaffold sign-off",
  ask: "Read the scaffold inspection note and list anything that needs fixing before the next visit.",
  rule: "every 12h",
  nextRunAt: NEXT_EARLY,
  lastJobId: null,
});
const FAILED = schedule(4, {
  title: "Compare the roof tile quotes",
  lane: "research",
  ask: "Compare the two roof tile quotes and list where they differ on price and delivery.",
  rule: "daily 06:30",
  nextRunAt: NEXT_EARLY,
  lastJobId: "job-roof-tiles-failed",
});
const LONG = schedule(5, {
  title: LONG_TITLE,
  ask: LONG_ASK,
  rule: "every 2h",
  nextRunAt: "2026-12-20T09:00:00.000Z",
  lastJobId: "job-long-checks",
});
const PAUSING = schedule(6, {
  title: "Check the loft quote",
  ask: "Read the loft quote and list every line that is more than the allowance.",
  lastJobId: "job-loft-quote",
});
const REFUSED = schedule(7, {
  title: "Order the bathroom tiles",
  ask: "Check the bathroom tile order and list anything that has not arrived.",
  lastJobId: "job-bathroom-tiles",
});

export const states: GalleryScheduleSheetState[] = [
  {
    surface: SURFACE,
    state: "Running",
    lead: true,
    note: "A schedule that is running, with its rule and next start, and Pause and End schedule ready.",
    replies: {},
    schedule: RUNNING,
    online: true,
    busy: null,
    actionError: null,
    lastRun: null,
    now: NOW,
  },
  {
    surface: SURFACE,
    state: "Paused",
    note: "A paused schedule that offers Resume and says it is paused next.",
    replies: {},
    schedule: PAUSED,
    online: true,
    busy: null,
    actionError: null,
    lastRun: null,
    now: NOW,
  },
  {
    surface: SURFACE,
    state: "Never run",
    note: "A new schedule that has not run yet, with Last run saying so and its first start still to come.",
    replies: {},
    schedule: NEVER_RUN,
    online: true,
    busy: null,
    actionError: null,
    lastRun: "Not run yet",
    now: NOW,
  },
  {
    surface: SURFACE,
    state: "Last run failed",
    note: "A schedule whose last run failed, shown with Last run failed and the next start still set.",
    replies: {},
    schedule: FAILED,
    online: true,
    busy: null,
    actionError: null,
    lastRun: "Failed",
    now: NOW,
  },
  {
    surface: SURFACE,
    state: "Long name and ask",
    note: "A very long schedule name and a long ask, wrapped inside the sheet.",
    replies: {},
    schedule: LONG,
    online: true,
    busy: null,
    actionError: null,
    lastRun: null,
    now: NOW,
  },
  {
    surface: SURFACE,
    state: "Pause in progress",
    note: "The sheet while Pause is being sent, with both actions held back until it finishes.",
    replies: {},
    schedule: PAUSING,
    online: true,
    busy: `${PAUSING.id}-pause`,
    actionError: null,
    lastRun: null,
    now: NOW,
  },
  {
    surface: SURFACE,
    state: "Refused",
    note: "The sheet after an action was refused, with the reason above the actions.",
    replies: {},
    schedule: REFUSED,
    online: true,
    busy: null,
    actionError: "The schedule could not be paused. It was changed on another screen.",
    lastRun: null,
    now: NOW,
  },
  {
    surface: SURFACE,
    state: "Offline",
    note: "The sheet offline, with both actions disabled and their reasons saying you're offline.",
    replies: {},
    schedule: RUNNING,
    online: false,
    busy: null,
    actionError: null,
    lastRun: null,
    now: NOW,
  },
];
