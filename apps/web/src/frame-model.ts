// T40-19: what the app's frame shows, for any set of inputs: the shell around every screen.
import { onlineLine } from "./online-model.ts";
import type { OnlinePhase } from "./online-model.ts";
import type { ShareState } from "./share-model.ts";
import { needsYouCount } from "./work-model.ts";
import type { JobRow } from "./work-model.ts";
import type { Approval } from "./work-api.ts";
import { factoryEntryLine } from "./factory-model.ts";
import type { FactoryReply } from "./factory-model.ts";
import { needsFromReply } from "./factory-needs-model.ts";

export type Tab = "today" | "chat" | "projects" | "work";

export const FRAME_TABS: readonly { tab: Tab; label: string }[] = [
  { tab: "today", label: "Today" },
  { tab: "chat", label: "Chat" },
  { tab: "projects", label: "Projects" },
  { tab: "work", label: "Work" },
];

export const FRAME_LOADING_LABEL = "Loading";
export const FRAME_SKIP_LABEL = "Skip to content";
export const FRAME_SKIP_HREF = "#main-content";
export const FRAME_OFFLINE_WHY = "You're offline";
export const FRAME_SEARCH_LABEL = "Find in your record";
export const FRAME_SEARCH_HINT = "⌘K";
export const FRAME_ACCOUNT_LABEL = "Account and theme";
export const FRAME_ATTENTION_WORDS = "Something needs a look";
export const FRAME_SIGN_OUT_LABEL = "Sign out";
export const FRAME_ADD_PROJECT_LABEL = "Add project";
export const FRAME_ADD_NOTE_LABEL = "Add a note";
export const FRAME_SHARE_TITLE = "Share to AGNTI";
export const FRAME_BADGE_LIMIT = 9;
export const FRAME_COUNTS_REFRESH_MS = 60_000;

export const FRAME_SEARCH_NAV_LABEL = "Search";
export const FRAME_SYSTEM_LABEL = "System";
export const FRAME_SYSTEM_HREF = "/system";
export const FRAME_FACTORY_LABEL = "Factory";
export const FRAME_FACTORY_HREF = "/factory";

export type FrameLayout = "phone" | "desk";

export type FrameDestinationId =
  | Tab
  | "search"
  | "system"
  | "factory"
  | "add-note"
  | "account";

export interface FrameDestination {
  id: FrameDestinationId;
  label: string;
  slot: "tab-bar" | "side-main" | "side-quiet" | "header-end" | "side-bottom";
  /** True for the one control that comes last in reading order. */
  last?: boolean;
  /** True while this destination's screen is open. */
  current?: boolean;
  /** The true count waiting here, or null when nothing waits or it is unknown. */
  count?: number | null;
  /** The words drawn in the small badge: "1" to "9", "9+" over nine, or null. */
  badge?: string | null;
  /** What a screen reader hears for this control. */
  ariaLabel?: string;
}

export interface FrameNavGroup {
  id: "main" | "quiet";
  label: string;
  items: FrameDestination[];
}

export interface FrameMapView {
  layout: FrameLayout;
  groups: FrameNavGroup[];
  addNote: FrameDestination;
  account: FrameDestination;
  /** Every frame destination in reading order, with the Account control last. */
  controls: FrameDestination[];
}

/** The quiet second group in the desk side navigation, after the four tabs. */
export const FRAME_DESK_QUIET: readonly FrameDestination[] = [
  { id: "search", label: FRAME_SEARCH_NAV_LABEL, slot: "side-quiet" },
  { id: "system", label: FRAME_SYSTEM_LABEL, slot: "side-quiet" },
];

/** The factory input the frame reads: a status reply and whether its screen is open. */
export interface FrameFactoryInput {
  /** The factory status reply, or null while unknown or when no factory is set up. */
  factory?: FactoryReply | null;
  /** True while the Factory screen is open. */
  factoryOpen?: boolean;
}

export interface FrameMapOptions extends FrameFactoryInput {}

function factoryNeedsCount(reply: FactoryReply): number {
  const needs = needsFromReply(reply);
  const waiting = needs?.rows.length ?? 0;
  if (waiting > 0) return waiting;
  if (reply.on !== true || !("status" in reply) || !isRecord(reply.status)) return 0;
  const tasks = readField(reply.status, "tasks");
  if (Array.isArray(tasks)) {
    let failed = 0;
    for (const task of tasks) {
      if (isRecord(task) && readField(task, "state") === "failed") failed += 1;
    }
    if (failed > 0) return failed;
  }
  return readField(reply.status, "loop") === "stopped" ? 1 : 0;
}

/** The desk-only Factory destination when a factory is set up, else null. */
export function frameFactoryItem(reply: unknown, current = false): FrameDestination | null {
  if (!isRecord(reply)) return null;
  try {
    const factory = reply as unknown as FactoryReply;
    if (factoryEntryLine(factory) === null) return null;
    const count = factoryNeedsCount(factory);
    const badge = frameBadgeText(count);
    const base = badge === null
      ? FRAME_FACTORY_LABEL
      : count === 1
        ? `${FRAME_FACTORY_LABEL}, 1 needs you`
        : `${FRAME_FACTORY_LABEL}, ${badge} need you`;
    return {
      id: "factory",
      label: FRAME_FACTORY_LABEL,
      slot: "side-quiet",
      current: current === true,
      count: count > 0 ? count : null,
      badge,
      ariaLabel: current === true ? `${base}, current page` : base,
    };
  } catch {
    return null;
  }
}

/** Where every frame destination lives, for a phone or a desk. */
export function frameMap(layout: unknown = "phone", options: FrameMapOptions = {}): FrameMapView {
  const desk = layout === "desk";
  const main: FrameDestination[] = FRAME_TABS.map(({ tab, label }) => ({
    id: tab,
    label,
    slot: desk ? "side-main" : "tab-bar",
  }));
  const factory = isRecord(options) && desk
    ? frameFactoryItem(readField(options, "factory"), readField(options, "factoryOpen") === true)
    : null;
  const quiet: FrameDestination[] = desk
    ? [...FRAME_DESK_QUIET.map((item) => ({ ...item })), ...(factory === null ? [] : [factory])]
    : [];
  const groups: FrameNavGroup[] = [
    { id: "main", label: "Main", items: main },
    ...(desk ? [{ id: "quiet" as const, label: "More", items: quiet }] : []),
  ];
  const addNote: FrameDestination = {
    id: "add-note",
    label: FRAME_ADD_NOTE_LABEL,
    slot: "header-end",
  };
  const account: FrameDestination = {
    id: "account",
    label: FRAME_ACCOUNT_LABEL,
    slot: desk ? "side-bottom" : "header-end",
    last: true,
  };
  return {
    layout: desk ? "desk" : "phone",
    groups,
    addNote,
    account,
    controls: [...main, ...quiet, addNote, account],
  };
}

export type AccountRowId =
  | "appearance"
  | "notices"
  | "schedules"
  | "model-rules"
  | "workers"
  | "system"
  | "install"
  | "shortcuts"
  | "device";

export interface FrameAccountRow {
  id: AccountRowId;
  title: string;
  line: string;
  /** Shown on a desk only. */
  deskOnly: boolean;
  /** Shown only when putting AGNTI on the home screen applies. */
  needsInstall: boolean;
}

/** The Account sheet in one place: every row in reading order with what it is. */
export const FRAME_ACCOUNT_ROWS: readonly FrameAccountRow[] = [
  {
    id: "appearance",
    title: "Appearance",
    line: "Light, dark or the system theme, and the running version.",
    deskOnly: false,
    needsInstall: false,
  },
  {
    id: "notices",
    title: "Notices",
    line: "Send a test notice to your phone.",
    deskOnly: false,
    needsInstall: false,
  },
  {
    id: "schedules",
    title: "Schedules",
    line: "Jobs that start by themselves at a set time.",
    deskOnly: false,
    needsInstall: false,
  },
  {
    id: "model-rules",
    title: "Model rules",
    line: "Which model each job may use.",
    deskOnly: false,
    needsInstall: false,
  },
  {
    id: "workers",
    title: "Workers",
    line: "Which workers a job can run as.",
    deskOnly: false,
    needsInstall: false,
  },
  {
    id: "system",
    title: "System",
    line: "Status and settings for the Record machine.",
    deskOnly: false,
    needsInstall: false,
  },
  {
    id: "install",
    title: "Put AGNTI on your home screen",
    line: "Open it like an app and get phone notices.",
    deskOnly: false,
    needsInstall: true,
  },
  {
    id: "shortcuts",
    title: "Shortcuts",
    line: "Keys that move around the app on a desk.",
    deskOnly: true,
    needsInstall: false,
  },
  {
    id: "device",
    title: "This device and sign out",
    line: "Set up Face ID or Touch ID, or sign out.",
    deskOnly: false,
    needsInstall: false,
  },
];

/** The Account sheet's rows for this layout, in order, with the conditional rows applied. */
export function accountSheetRows(input: unknown = {}): FrameAccountRow[] {
  const desk = readField(input, "desk") === true;
  const install = readField(input, "install") === true;
  return FRAME_ACCOUNT_ROWS
    .filter((row) => (!row.deskOnly || desk) && (!row.needsInstall || install))
    .map((row) => ({ ...row }));
}

export const accountRows = accountSheetRows;

/** The frame's toast input; a ToastMessage from overlays fits this shape. */
export interface FrameToastMessage {
  id: number;
  text: string;
  error?: boolean;
  onUndo?: unknown;
  onRetry?: unknown;
}

export interface FrameInput {
  /** null while the session is still being asked about. */
  signedIn: boolean | null;
  tab: Tab;
  phase: OnlinePhase;
  toast: FrameToastMessage | null;
  share: ShareState | null;
  galleryAddress: string;
  /** True when the System status has a known problem. */
  statusAttention?: boolean;
  /** The factory status reply, or null while unknown or when no factory is set up. */
  factory?: FactoryReply | null;
  /** True while the Factory screen is open. */
  factoryOpen?: boolean;
  /** Counts waiting on each tab, from frameCounts; omitted or zero tabs stay unbadged. */
  counts?: Partial<Record<Tab, number | null>> | null;
  /** Other names for counts, accepted so callers cannot fall out of step. */
  tabCounts?: Partial<Record<Tab, number | null>> | null;
  navCounts?: Partial<Record<Tab, number | null>> | null;
  badgeCounts?: Partial<Record<Tab, number | null>> | null;
  /** The small "Updated ..." line where a screen refreshes; null or omitted shows none. */
  updated?: string | null;
}

export interface FrameNavItem {
  tab: Tab;
  label: string;
  current: boolean;
  ariaCurrent: "page" | null;
  ariaLabel: string;
  shortcutHint: string;
  /** The true count waiting on this tab, or null when nothing waits or it is unknown. */
  count: number | null;
  /** The words drawn in the small badge: "1" to "9", "9+" over nine, or null for no badge. */
  badge: string | null;
}

export type FrameTabCounts = Partial<Record<Tab, number>>;
export type FrameCounts = FrameTabCounts;
export type TabCounts = FrameTabCounts;

/** What Today and Work already fetch: either a Today reply or both screens' loaded data. */
export interface FrameCountsInput {
  approvals?: readonly unknown[] | null;
  needsYou?: readonly unknown[] | null;
  jobs?: readonly unknown[] | null;
  stuck?: readonly unknown[] | null;
  commitments?: readonly unknown[] | null;
  today?: unknown;
  work?: unknown;
  now?: Date;
}

export type FrameAction =
  | { kind: "none" }
  | { kind: "chat-search"; label: string }
  | { kind: "add-project"; label: string; disabled: boolean; why: string | null };

export interface FrameConnection {
  phase: OnlinePhase;
  line: string | null;
  tone: "ok" | "offline" | null;
  live: "polite";
}

export interface FrameToastView {
  visible: boolean;
  role: "status" | "alert";
  text: string | null;
  undo: boolean;
  retry: boolean;
  close: boolean;
  live: "polite" | "assertive";
}

export interface FrameAppView {
  kind: "app";
  tab: Tab;
  title: string;
  /** The desk-only Factory item when a factory is set up, else null. */
  factory: FrameDestination | null;
  skip: { label: string; href: string };
  tabOrder: readonly ["skip", "navigation", "header", "content"];
  nav: FrameNavItem[];
  header: {
    title: string;
    updated: string | null;
    search: { label: string; hint: string };
    addNote: { label: string };
    /** At most one action on the right for each layout; kind "none" means there is none. */
    phoneAction: FrameAction;
    deskAction: FrameAction;
    accountLabel: string;
    accountAttention: boolean;
    accountAttentionWords: string | null;
    accountOpens: "account" | "system";
  };
  connection: FrameConnection;
  online: boolean;
  offlineWhy: string | null;
  content:
    | { kind: "share"; state: ShareState }
    | { kind: "tab"; tab: Tab };
  signOut: { label: string; disabled: boolean; why: string | null };
  toast: FrameToastView;
}

export type FrameView =
  | { kind: "gallery" }
  | { kind: "loading"; label: string }
  | { kind: "sign-in" }
  | FrameAppView;

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  try {
    return !Array.isArray(value);
  } catch {
    return false;
  }
}

function readField(value: unknown, key: string): unknown {
  if (!isRecord(value)) return undefined;
  try {
    if (!Object.hasOwn(value, key)) return undefined;
    return value[key];
  } catch {
    return undefined;
  }
}

function normalizeTab(value: unknown): Tab {
  return value === "chat" || value === "projects" || value === "work" || value === "today"
    ? value
    : "today";
}

function normalizePhase(value: unknown): OnlinePhase {
  return value === "online" || value === "back" || value === "offline" ? value : "offline";
}

function normalizeUpdated(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const line = value.trim();
  return line === "" ? null : line;
}

/** The tab a path asks for, or Today for any other path. */
export function tabFromAddress(address: unknown): Tab {
  if (typeof address !== "string") return "today";
  return normalizeTab(address.replace(/^\//, ""));
}

/** True for the two gallery addresses the app opens on. */
export function isGalleryAddress(address: unknown): boolean {
  return address === "/gallery" || address === "/gallery/";
}

function labelFor(tab: Tab): string {
  return FRAME_TABS.find((item) => item.tab === tab)?.label ?? "Today";
}

function toastView(value: unknown): FrameToastView {
  const hidden: FrameToastView = {
    visible: false,
    role: "status",
    text: null,
    undo: false,
    retry: false,
    close: false,
    live: "polite",
  };
  if (!isRecord(value)) return hidden;
  const text = readField(value, "text");
  if (typeof text !== "string" || text.trim() === "") return hidden;
  const error = readField(value, "error") === true;
  return {
    visible: true,
    role: error ? "alert" : "status",
    text,
    undo: !error && typeof readField(value, "onUndo") === "function",
    retry: error && typeof readField(value, "onRetry") === "function",
    close: error,
    live: error ? "assertive" : "polite",
  };
}

function readShare(value: unknown): ShareState | null {
  if (!isRecord(value)) return null;
  const kind = readField(value, "kind");
  const sourceField = readField(value, "source");
  if (sourceField !== undefined && sourceField !== null && typeof sourceField !== "string") {
    return null;
  }
  const source = typeof sourceField === "string" ? sourceField : null;
  if (kind === "empty") {
    const title = readField(value, "title");
    const body = readField(value, "body");
    if (typeof title !== "string" || typeof body !== "string") return null;
    return { kind: "empty", title, body };
  }
  if (kind === "too-long") {
    const title = readField(value, "title");
    const reason = readField(value, "reason");
    const limit = readField(value, "limit");
    if (
      typeof title !== "string" ||
      typeof reason !== "string" ||
      typeof limit !== "number" ||
      !Number.isFinite(limit)
    ) return null;
    return { kind: "too-long", title, reason, limit, source };
  }
  if (kind === "ready") {
    const text = readField(value, "text");
    if (typeof text !== "string") return null;
    return { kind: "ready", text, source };
  }
  return null;
}

function usableDate(value: unknown): Date | null {
  try {
    if (value instanceof Date) {
      const ms = Date.prototype.getTime.call(value);
      return Number.isFinite(ms) ? new Date(ms) : null;
    }
  } catch {
    // A proxy or a throwing object is not a date.
  }
  return null;
}

function countOf(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.floor(value));
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim());
  return 0;
}

function recordCount(value: unknown): number | null {
  if (!Array.isArray(value)) return null;
  let count = 0;
  for (const entry of value) {
    if (isRecord(entry)) count += 1;
  }
  return count;
}

function arrayField(value: unknown, key: string): unknown[] | null {
  const field = readField(value, key);
  return Array.isArray(field) ? field : null;
}

function parseDueKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) return null;
  return value;
}

function dayKey(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function dueCount(value: unknown, now: Date): number | null {
  if (!Array.isArray(value)) return null;
  const today = dayKey(now);
  let count = 0;
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const due = parseDueKey(readField(entry, "due"));
    if (due !== null && due <= today) count += 1;
  }
  return count;
}

/**
 * The optional counts on the frame's tabs, read from what Today and Work already fetch.
 * Work counts waiting approvals and jobs that need the owner; Today counts promises due
 * today or overdue. Zero and missing data leave a tab without a count.
 */
export function frameCounts(input: unknown, ...args: unknown[]): FrameTabCounts {
  const root = isRecord(input) ? input : {};
  let todaySource: Record<string, unknown> | null = null;
  let workSource: Record<string, unknown> | null = null;
  let now: Date | null = null;
  const arrayArgs: unknown[][] = [];

  const wrappedToday = readField(root, "today");
  if (isRecord(wrappedToday)) todaySource = wrappedToday;
  const wrappedWork = readField(root, "work");
  if (isRecord(wrappedWork)) workSource = wrappedWork;
  const rootNow = usableDate(readField(root, "now"));
  if (rootNow !== null) now = rootNow;
  if (todaySource !== null) {
    const innerNow = usableDate(readField(todaySource, "now"));
    if (innerNow !== null && now === null) now = innerNow;
  }

  for (const arg of args) {
    const date = usableDate(arg);
    if (date !== null) {
      if (now === null) now = date;
      continue;
    }
    if (Array.isArray(arg)) {
      arrayArgs.push(arg);
      continue;
    }
    if (!isRecord(arg)) continue;
    const argNow = usableDate(readField(arg, "now"));
    if (argNow !== null && now === null) now = argNow;
    const hasToday = Array.isArray(readField(arg, "commitments"));
    const hasWork = Array.isArray(readField(arg, "jobs"))
      || Array.isArray(readField(arg, "needsYou"))
      || Array.isArray(readField(arg, "approvals"))
      || Array.isArray(readField(arg, "stuck"));
    if (hasToday && todaySource === null) todaySource = arg;
    if (hasWork && workSource === null) workSource = arg;
  }

  if (todaySource === null) todaySource = root;
  if (workSource === null) workSource = root;

  // Accept callers that pass jobs and approvals as separate array arguments.
  if (arrayArgs.length > 0) {
    let jobs = arrayField(workSource, "jobs");
    let approvals = arrayField(workSource, "approvals");
    for (const list of arrayArgs) {
      const first = list.find((entry) => isRecord(entry)) as Record<string, unknown> | undefined;
      const looksApproval = first !== undefined
        && (readField(first, "jobId") !== undefined || readField(first, "amountPence") !== undefined);
      const looksJob = first !== undefined
        && (readField(first, "status") !== undefined || readField(first, "lane") !== undefined);
      if (looksApproval) approvals = list;
      else if (looksJob) jobs = list;
    }
    const combined: Record<string, unknown> = {};
    if (jobs !== null) combined.jobs = jobs;
    if (approvals !== null) combined.approvals = approvals;
    workSource = combined;
  }

  const when = now ?? new Date();
  const out: FrameTabCounts = {};

  const commitments = arrayField(todaySource, "commitments");
  const due = dueCount(commitments, when);
  if (due !== null && due > 0) out.today = due;

  const jobList = arrayField(workSource, "jobs");
  const approvalList = arrayField(workSource, "approvals")
    ?? arrayField(todaySource, "approvals")
    ?? arrayField(root, "approvals");
  let waiting: number | null = null;
  if (jobList !== null) {
    const approvals = (approvalList ?? []) as Approval[];
    waiting = needsYouCount(jobList as JobRow[], approvals);
  } else {
    const needsYou = arrayField(workSource, "needsYou") ?? arrayField(todaySource, "needsYou");
    if (needsYou !== null) {
      waiting = (recordCount(needsYou) ?? 0) + (recordCount(approvalList) ?? 0);
    } else {
      const stuck = arrayField(workSource, "stuck") ?? arrayField(todaySource, "stuck");
      if (stuck !== null) {
        waiting = (recordCount(stuck) ?? 0) + (recordCount(approvalList) ?? 0);
      } else if (approvalList !== null) {
        waiting = recordCount(approvalList) ?? 0;
      }
    }
  }
  if (waiting !== null && waiting > 0) out.work = waiting;

  return out;
}

/** Aliases with the same answer for callers that name the counts from the tabs or the nav. */
export const tabCounts = frameCounts;
export const navCounts = frameCounts;
export const countsForTabs = frameCounts;
export const countsForFrame = frameCounts;
export const frameTabCounts = frameCounts;
export const countsFromTodayAndWork = frameCounts;
export const frameBadges = frameCounts;
export const tabBadges = frameCounts;

/** The badge words for a count: null for zero, "1" to "9", and "9+" over nine. */
export function frameBadgeText(count: unknown): string | null {
  const n = countOf(count);
  if (n <= 0) return null;
  return n > FRAME_BADGE_LIMIT ? `${FRAME_BADGE_LIMIT}+` : String(n);
}

export const frameCountBadge = frameBadgeText;
export const countBadge = frameBadgeText;
export const badgeForCount = frameBadgeText;
export const frameCountText = frameBadgeText;
export type FrameTabCount = number;

function readCounts(value: unknown): FrameTabCounts {
  const out: FrameTabCounts = {};
  if (!isRecord(value)) return out;
  for (const tab of ["today", "chat", "projects", "work"] as const) {
    const count = countOf(readField(value, tab));
    if (count > 0) out[tab] = count;
  }
  return out;
}

function navLabel(label: string, count: number, badge: string, current: boolean): string {
  const base = count === 1 ? `${label}, 1 needs you` : `${label}, ${badge} need you`;
  return current ? `${base}, current tab` : base;
}

/** What the app's frame shows for any session, tab, online state, toast, share and address. */
export function frameModel(input: FrameInput): FrameView {
  const galleryAddress = readField(input, "galleryAddress");
  if (typeof galleryAddress === "string" && isGalleryAddress(galleryAddress)) {
    return { kind: "gallery" };
  }

  const signedIn = readField(input, "signedIn");
  if (signedIn === false) return { kind: "sign-in" };
  if (signedIn !== true) return { kind: "loading", label: FRAME_LOADING_LABEL };

  const tab = normalizeTab(readField(input, "tab"));
  const phase = normalizePhase(readField(input, "phase"));
  const online = phase !== "offline";
  const offlineWhy = online ? null : FRAME_OFFLINE_WHY;
  const share = readShare(readField(input, "share"));
  const toast = toastView(readField(input, "toast"));
  const updated = normalizeUpdated(readField(input, "updated"));
  const statusAttention = readField(input, "statusAttention") === true;
  const accountLabel = statusAttention
    ? `${FRAME_ACCOUNT_LABEL}. ${FRAME_ATTENTION_WORDS}`
    : FRAME_ACCOUNT_LABEL;
  const factoryOpen = readField(input, "factoryOpen") === true;
  const factory = factoryOpen
    ? frameFactoryItem(readField(input, "factory"), true)
    : frameFactoryItem(readField(input, "factory"), false);

  const title = share !== null ? FRAME_SHARE_TITLE : labelFor(tab);
  const rawCounts = readField(input, "counts");
  const aliasCounts = readField(input, "tabCounts")
    ?? readField(input, "navCounts")
    ?? readField(input, "badgeCounts");
  const counts = readCounts(rawCounts !== undefined ? rawCounts : aliasCounts);
  const nav: FrameNavItem[] = FRAME_TABS.map(({ tab: id, label }) => {
    const current = share === null && id === tab && !(factoryOpen && factory !== null);
    const count = counts[id] ?? 0;
    const badge = frameBadgeText(count);
    return {
      tab: id,
      label,
      current,
      ariaCurrent: current ? "page" : null,
      ariaLabel: badge === null
        ? (current ? `${label}, current tab` : label)
        : navLabel(label, count, badge, current),
      shortcutHint: `G then ${id.charAt(0).toUpperCase()}`,
      count: count > 0 ? count : null,
      badge,
    };
  });

  const addProject: FrameAction = {
    kind: "add-project",
    label: FRAME_ADD_PROJECT_LABEL,
    disabled: !online,
    why: offlineWhy,
  };
  const phoneAction: FrameAction = share !== null
    ? { kind: "none" }
    : tab === "chat"
      ? { kind: "chat-search", label: FRAME_SEARCH_LABEL }
      : tab === "projects"
        ? addProject
        : { kind: "none" };
  const deskAction: FrameAction = share === null && tab === "projects"
    ? addProject
    : { kind: "none" };

  return {
    kind: "app",
    tab,
    title,
    factory,
    skip: { label: FRAME_SKIP_LABEL, href: FRAME_SKIP_HREF },
    tabOrder: ["skip", "navigation", "header", "content"],
    nav,
    header: {
      title,
      updated,
      search: { label: FRAME_SEARCH_LABEL, hint: FRAME_SEARCH_HINT },
      addNote: { label: FRAME_ADD_NOTE_LABEL },
      phoneAction,
      deskAction,
      accountLabel,
      accountAttention: statusAttention,
      accountAttentionWords: statusAttention ? FRAME_ATTENTION_WORDS : null,
      accountOpens: statusAttention ? "system" : "account",
    },
    connection: {
      phase,
      line: onlineLine(phase),
      tone: phase === "offline" ? "offline" : phase === "back" ? "ok" : null,
      live: "polite",
    },
    online,
    offlineWhy,
    content: share !== null
      ? { kind: "share", state: share }
      : { kind: "tab", tab },
    signOut: {
      label: FRAME_SIGN_OUT_LABEL,
      disabled: !online,
      why: offlineWhy,
    },
    toast,
  };
}
