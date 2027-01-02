import { clock, longDay, money, ordinal, shortDay } from "./dates.ts";
import { dayThere } from "./day-there.ts";
import { daysBetween } from "./approval-model.ts";
import { durationWords } from "./duration-words.ts";
import type { Brief } from "./brief-model.ts";
import type { FirstDayRow } from "./first-day-model.ts";
import { workApprovalAddress, workJobAddress } from "./work-focus-model.ts";

export const TODAY_LOADING_LABEL = "Loading Today";
export const TODAY_ERROR_TITLE = "Couldn't load Today";
export const TODAY_ERROR_REASON = "Today could not be loaded.";
export const TODAY_BAD_DATA_REASON =
  "The answer from AGNTI could not be read. Try again.";
export const TODAY_EMPTY_TITLE = "Nothing needs you";
export const TODAY_EMPTY_BODY =
  "When work finishes, waits for your yes, or a promise falls due, it shows here first.";
export const TODAY_EMPTY_ACTION = "Open Work";
export const TODAY_OFFLINE_TITLE = "You're offline";
export const TODAY_OFFLINE_BODY = "Today can't be reloaded until you're back online.";
export const TODAY_OFFLINE_WHY = "You're offline";
export const TODAY_RETRY_LABEL = "Try again";
export const TODAY_BRIEF_LOADING_LABEL = "Loading the brief";
export const TODAY_BRIEF_ERROR_TITLE = "The brief did not load";
export const TODAY_BRIEF_ERROR_REASON = "The brief could not be loaded.";

export const TODAY_GROUP_YES = "Needs your yes";
export const TODAY_GROUP_STUCK = "Stuck";
export const TODAY_GROUP_DUE = "Due";
export const TODAY_GROUP_COMING_UP = "Coming up";
export const TODAY_GROUP_NO_DATE = "No date";
export const TODAY_COMING_UP_DAYS = 7;
export const TODAY_DEFAULT_MAX = Number.MAX_SAFE_INTEGER;
export const TODAY_GROUP_SHOW = "Show";
export const TODAY_GROUP_HIDE = "Hide";

type AnyRecord = Record<string, unknown>;

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function own(record: AnyRecord, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function idOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function numberOf(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function blankTo(text: string, fallback: string): string {
  return text.trim() === "" ? fallback : text;
}

/** A stuck job's time in words: "less than a minute", "45 minutes", "1 hour 30 minutes", "2 days". */
export function runFor(minutes: number): string {
  const value = typeof minutes === "number" && Number.isFinite(minutes) ? minutes : 0;
  return durationWords(Math.max(0, value) * 60_000);
}

export interface TodayInput {
  approvals: { id: string; jobTitle: string; amountPence: number; expiresAt: string }[];
  stuck?: { id: string; title: string; minutes: number }[];
  jobs: {
    id: string;
    title: string;
    status: "queued" | "running" | "needs-you" | "passed" | "failed" | "stopping" | "stopped";
    endedAt: string | null;
  }[];
  commitments?: { id: number; text: string; due: string | null }[];
  /** The time zone of the computer that AGNTI runs on: its day decides what is due. */
  zone?: string;
}

export type TodayGroupId = "yes" | "stuck" | "due" | "coming-up" | "no-date";
export type TodayPromiseGroup = "due" | "coming-up" | "no-date";

export interface TodayLine {
  key: string;
  rank: number;
  group: TodayGroupId;
  title: string;
  words: string;
  go: "work" | "approval";
  /** An approval's amount as its own right-aligned figure. */
  figure?: string;
  /** A stuck job's duration or a promise's due day. */
  detail?: string;
  /** True for a promise past its due day. */
  overdue?: boolean;
  /** Which promise group a commitment line belongs to. */
  dueGroup?: TodayPromiseGroup;
  /** The promise's record number, so Today can act on it. */
  promiseId?: number;
  /** The Work address this row opens, when it names one approval or job. */
  address?: string;
}

export interface TodayGroup {
  id: TodayGroupId;
  title: string;
  lines: TodayLine[];
  /** True when the group starts closed. */
  folded?: boolean;
  /** True for the quieter second promise group. */
  quiet?: boolean;
}

export type TodayBriefState =
  | { kind: "none" }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "ready"; brief: Brief };

export interface TodaySurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  lines: TodayLine[] | null;
  startHereRows?: FirstDayRow[];
  brief?: Brief | null;
  briefLoading?: boolean;
  briefError?: string | null;
}

export type TodaySurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string; startHereRows: FirstDayRow[]; brief: TodayBriefState }
  | { kind: "error"; title: string; reason: string; brief: TodayBriefState }
  | { kind: "empty"; title: string; body: string; startHereRows: FirstDayRow[]; brief: TodayBriefState }
  | { kind: "one"; lines: TodayLine[]; startHereRows: FirstDayRow[]; brief: TodayBriefState }
  | { kind: "many"; lines: TodayLine[]; startHereRows: FirstDayRow[]; brief: TodayBriefState };

function todayBriefState(input: AnyRecord): TodayBriefState {
  const briefError = own(input, "briefError");
  if (briefError !== null && briefError !== undefined) {
    const reason =
      typeof briefError === "string" && briefError.trim().length > 0
        ? briefError
        : TODAY_BRIEF_ERROR_REASON;
    return { kind: "error", title: TODAY_BRIEF_ERROR_TITLE, reason };
  }
  if (Boolean(own(input, "briefLoading"))) {
    return { kind: "loading", label: TODAY_BRIEF_LOADING_LABEL };
  }
  const brief = own(input, "brief");
  if (isRecord(brief)) {
    return { kind: "ready", brief: brief as unknown as Brief };
  }
  return { kind: "none" };
}

/** Which designed state the Today surface is in for any input. Offline wins over all else. */
export function todaySurface(input: TodaySurfaceInput): TodaySurfaceState {
  const record: AnyRecord = isRecord(input) ? input : {};
  const rawRows = own(record, "startHereRows");
  const startHereRows = Array.isArray(rawRows) ? (rawRows as FirstDayRow[]) : [];
  if (own(record, "online") !== true) {
    return {
      kind: "offline",
      title: TODAY_OFFLINE_TITLE,
      body: TODAY_OFFLINE_BODY,
      why: TODAY_OFFLINE_WHY,
    };
  }
  const brief = todayBriefState(record);
  const error = own(record, "error");
  if (error !== null && error !== undefined) {
    const reason =
      typeof error === "string" && error.trim().length > 0
        ? error
        : TODAY_ERROR_REASON;
    return { kind: "error", title: TODAY_ERROR_TITLE, reason, brief };
  }
  const rawLines = own(record, "lines");
  if (Boolean(own(record, "loading")) || rawLines === null || rawLines === undefined) {
    return { kind: "loading", label: TODAY_LOADING_LABEL, startHereRows, brief };
  }
  if (!Array.isArray(rawLines)) {
    return { kind: "error", title: TODAY_ERROR_TITLE, reason: TODAY_BAD_DATA_REASON, brief };
  }
  const lines = rawLines as TodayLine[];
  if (lines.length === 0) {
    return {
      kind: "empty",
      title: TODAY_EMPTY_TITLE,
      body: TODAY_EMPTY_BODY,
      startHereRows,
      brief,
    };
  }
  if (lines.length === 1) {
    return { kind: "one", lines, startHereRows, brief };
  }
  return { kind: "many", lines, startHereRows, brief };
}

/** What the live region says when the Today surface changes state. Errors are alerts. */
export function todayAnnouncement(state: TodaySurfaceState): string {
  const value: unknown = state;
  if (!isRecord(value)) return "";
  switch (own(value, "kind")) {
    case "loading": {
      const label = own(value, "label");
      return typeof label === "string" && label.trim().length > 0
        ? label
        : TODAY_LOADING_LABEL;
    }
    case "offline":
      return "You're offline.";
    case "empty": {
      const title = own(value, "title");
      return typeof title === "string" && title.trim().length > 0
        ? `${title}.`
        : "";
    }
    case "one":
    case "many":
      return "Today loaded.";
    case "error":
      return "";
    default:
      return "";
  }
}

function parseDue(due: unknown): Date | null {
  if (typeof due !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

function dateKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const GROUP_ORDER: { id: TodayGroupId; title: string; folded?: boolean; quiet?: boolean }[] = [
  { id: "yes", title: TODAY_GROUP_YES },
  { id: "stuck", title: TODAY_GROUP_STUCK },
  { id: "due", title: TODAY_GROUP_DUE },
  { id: "coming-up", title: TODAY_GROUP_COMING_UP, quiet: true },
  { id: "no-date", title: TODAY_GROUP_NO_DATE, folded: true },
];

function groupIdFor(entry: AnyRecord): unknown {
  const group = own(entry, "group");
  if (group !== "due") return group;
  const bucket = own(entry, "dueGroup");
  return bucket === "coming-up" || bucket === "no-date" ? bucket : group;
}

/** Said under the promises without a day when there are more of them than Today lists. */
export function morePromisesWords(shown: number, more: number): string {
  return `The newest ${shown === 1 ? "one is" : `${shown} are`} here. The other ${more === 1 ? "one is" : `${more.toLocaleString("en-GB")} are`} in ${more === 1 ? "its project" : "their projects"}, and Search finds ${more === 1 ? "it" : "them"}.`;
}

/** Said at the foot of Today when promises are left out and no list of those without a day is there to say it. */
export function promisesLeftOutWords(more: number): string {
  return `${more === 1 ? "One more promise is" : `${more.toLocaleString("en-GB")} more promises are`} not shown here, with a later day or none. ${more === 1 ? "It is in its project, and Search finds it." : "They are in their projects, and Search finds them."}`;
}

/** The named groups in their fixed order, leaving out any group with nothing in it. */
export function todayGroups(lines: TodayLine[]): TodayGroup[] {
  const raw = Array.isArray(lines) ? lines : [];
  const groups: TodayGroup[] = GROUP_ORDER.map((group) => {
    const out: TodayGroup = {
      id: group.id,
      title: group.title,
      lines: [],
    };
    if (group.folded) out.folded = true;
    if (group.quiet) out.quiet = true;
    return out;
  });
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const id = groupIdFor(entry);
    const found = groups.find((group) => group.id === id);
    if (found) found.lines.push(entry as TodayLine);
  }
  return groups.filter((group) => group.lines.length > 0);
}

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";
const DAY_AT_END = new RegExp(`[\\s,]+(?:(?:by|on|before|until|for|due)\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTHS})(?:\\s+(\\d{4}))?\\s*\\.?$`, "i");
/** A promise without the day at its end, where the page says that day beside it. Another day than its own stays. */
export function withoutDay(text: string, due: Date): string {
  const m = DAY_AT_END.exec(text);
  if (m === null || Number(m[1]) !== due.getDate() || MONTHS.split("|")[due.getMonth()]!.toLowerCase() !== m[2]!.toLowerCase() || (m[3] !== undefined && Number(m[3]) !== due.getFullYear())) return text;
  const rest = text.slice(0, m.index).trim();
  return /^(?:the|by|on|before|until)?$/i.test(rest) ? text : rest;
}
/** "tomorrow", "on Monday the 4th": a day of the coming week. */
function soonDay(due: Date, day: Date): string {
  const away = daysBetween(day, due);
  return away === 1 ? "tomorrow" : away < TODAY_COMING_UP_DAYS ? `on ${longDay(due).split(" ")[0]} the ${ordinal(due.getDate())}` : shortDay(due, day);
}

export function todayLines(i: TodayInput, now: Date, max = TODAY_DEFAULT_MAX): TodayLine[] {
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : 0;
  if (limit === 0) return [];
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return [];

  const nowMs = now.getTime();
  const record: AnyRecord = isRecord(i) ? i : {};
  const lines: Omit<TodayLine, "rank">[] = [];

  const approvals: { id: string; jobTitle: string; amountPence: number; expires: number }[] = [];
  for (const entry of listOf(own(record, "approvals"))) {
    if (!isRecord(entry)) continue;
    const expiresAt = textOf(own(entry, "expiresAt"));
    const expires = Date.parse(expiresAt);
    if (!Number.isFinite(expires) || expires <= nowMs) continue;
    approvals.push({
      id: idOf(own(entry, "id")),
      jobTitle: textOf(own(entry, "jobTitle")),
      amountPence: numberOf(own(entry, "amountPence")),
      expires,
    });
  }
  approvals.sort((a, b) => a.expires - b.expires);

  for (const approval of approvals) {
    const title = blankTo(approval.jobTitle, "A job");
    const figure = money(approval.amountPence);
    const until = new Date(approval.expires);
    const by = `${clock(until)}${daysBetween(now, until) === 0 ? "" : daysBetween(now, until) === 1 ? " tomorrow" : ` on ${shortDay(until, now)}`}`;
    const approvalAddress = approval.id === "" ? undefined : workApprovalAddress(approval.id);
    lines.push({
      key: `approval:${approval.id}`,
      group: "yes",
      title,
      words: `${title} · ${figure} · by ${by}`,
      go: "approval",
      figure,
      detail: `By ${by}`,
      ...(approvalAddress === undefined ? {} : { address: approvalAddress }),
    });
  }

  for (const entry of listOf(own(record, "stuck"))) {
    if (!isRecord(entry)) continue;
    const title = blankTo(textOf(own(entry, "title")), "A job");
    const duration = runFor(numberOf(own(entry, "minutes")));
    const detail = `Running for ${duration}`;
    const id = idOf(own(entry, "id"));
    const jobAddress = id === "" ? undefined : workJobAddress(id);
    lines.push({
      key: `stuck-${id}`,
      group: "stuck",
      title,
      words: `${title} · ${detail}`,
      go: "work",
      detail,
      ...(jobAddress === undefined ? {} : { address: jobAddress }),
    });
  }

  const day = dayThere(now, own(record, "zone"));
  const today = dateKey(day);
  const comingCutoff = dateKey(
    new Date(day.getFullYear(), day.getMonth(), day.getDate() + TODAY_COMING_UP_DAYS),
  );
  const duePromises: { id: string; promiseId?: number; text: string; due: string; dueDate: Date }[] = [];
  const comingPromises: { id: string; promiseId?: number; text: string; due: string; dueDate: Date }[] = [];
  const undated: { id: string; promiseId?: number; text: string }[] = [];

  for (const entry of listOf(own(record, "commitments"))) {
    if (!isRecord(entry)) continue;
    const rawId = own(entry, "id");
    const id = idOf(rawId);
    const promiseId =
      typeof rawId === "number" && Number.isSafeInteger(rawId) && rawId >= 1
        ? rawId
        : undefined;
    const text = textOf(own(entry, "text"));
    const rawDue = own(entry, "due");
    const due = typeof rawDue === "string" ? parseDue(rawDue) : null;
    if (typeof rawDue !== "string" || due === null) {
      undated.push({ id, promiseId, text });
      continue;
    }
    const commitment = { id, promiseId, text, due: rawDue, dueDate: due };
    if (rawDue <= today) duePromises.push(commitment);
    else if (rawDue <= comingCutoff) comingPromises.push(commitment);
  }

  duePromises.sort((a, b) => a.due.localeCompare(b.due));
  comingPromises.sort((a, b) => a.due.localeCompare(b.due));

  for (const commitment of duePromises) {
    const overdue = commitment.due < today;
    const detail =
      commitment.due === today
        ? "Due today"
        : `Due ${shortDay(commitment.dueDate, day)}`;
    const title = blankTo(withoutDay(commitment.text, commitment.dueDate), "A promise");
    lines.push({
      key: `commitment-${commitment.id}`,
      group: "due",
      dueGroup: "due",
      title,
      words: overdue ? `${title} · Overdue · ${detail}` : `${title} · ${detail}`,
      go: "work",
      detail,
      overdue,
      promiseId: commitment.promiseId,
    });
  }

  for (const commitment of comingPromises) {
    const detail = `Due ${soonDay(commitment.dueDate, day)}`;
    const title = blankTo(withoutDay(commitment.text, commitment.dueDate), "A promise");
    lines.push({
      key: `commitment-${commitment.id}`,
      group: "due",
      dueGroup: "coming-up",
      title,
      words: `${title} · ${detail}`,
      go: "work",
      detail,
      promiseId: commitment.promiseId,
    });
  }

  for (const commitment of undated) {
    const title = blankTo(commitment.text, "A promise");
    const detail = "No due day";
    lines.push({
      key: `commitment-${commitment.id}`,
      group: "due",
      dueGroup: "no-date",
      title,
      words: `${title} · ${detail}`,
      go: "work",
      detail,
      promiseId: commitment.promiseId,
    });
  }

  const seen = new Set<string>();
  const unique: Omit<TodayLine, "rank">[] = [];
  for (const line of lines) {
    if (seen.has(line.key)) continue;
    seen.add(line.key);
    unique.push(line);
  }

  return unique.slice(0, limit).map((line, index) => ({
    ...line,
    rank: index + 1,
  }));
}
