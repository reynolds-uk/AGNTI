// T40-19: what the app's frame shows, for any set of inputs: the shell around every screen.
import { onlineLine } from "./online-model.ts";
import type { OnlinePhase } from "./online-model.ts";
import { START_TITLE } from "./start-model.ts";
import type { ShareState } from "./share-model.ts";
import { factoryEntryLine } from "./factory-model.ts";
import type { FactoryReply } from "./factory-model.ts";
import { needsFromReply } from "./factory-needs-model.ts";
import { frameBadgeText, readCounts } from "./frame-counts.ts";
import { SIGN_IN_BUTTON_LABEL } from "./sign-in-model.ts";

export {
  FRAME_BADGE_LIMIT,
  badgeForCount,
  countBadge,
  countsForFrame,
  countsForTabs,
  countsFromTodayAndWork,
  frameBadgeText,
  frameBadges,
  frameCountBadge,
  frameCountText,
  frameCounts,
  frameTabCounts,
  navCounts,
  tabBadges,
  tabCounts,
} from "./frame-counts.ts";
export type {
  FrameCounts,
  FrameCountsInput,
  FrameTabCount,
  FrameTabCounts,
  TabCounts,
} from "./frame-counts.ts";
export { FRAME_ACCOUNT_ROWS, accountRows, accountSheetRows } from "./account-rows-model.ts";
export type { AccountRowId, FrameAccountRow } from "./account-rows-model.ts";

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
export const FRAME_COUNTS_REFRESH_MS = 60_000;

export const FRAME_SEARCH_NAV_LABEL = "Search";
export const FRAME_SYSTEM_LABEL = "System";
export const FRAME_SYSTEM_HREF = "/system";
export const FRAME_FACTORY_LABEL = "Factory";
export const FRAME_FACTORY_HREF = "/factory";
export const FRAME_GALLERY_LABEL = "Gallery";
export const FRAME_NOT_FOUND_LABEL = "Not found";
export const FRAME_SHARE_LABEL = "Share";

export type FrameLayout = "phone" | "desk";

export type FrameDestinationId =
  | Tab
  | "search"
  | "system"
  | "factory"
  | "calendar"
  | "mail"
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

export interface FrameMapOptions extends FrameFactoryInput {
  /** True while the System screen is open. */
  systemOpen?: boolean;
}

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
  const systemOpen = readField(options, "systemOpen") === true;
  const factory = isRecord(options) && desk
    ? frameFactoryItem(readField(options, "factory"), !systemOpen && readField(options, "factoryOpen") === true)
    : null;
  const quietItem = (item: FrameDestination): FrameDestination =>
    systemOpen && item.id === "system"
      ? { ...item, current: true, ariaLabel: `${item.label}, current page` }
      : { ...item };
  const quiet: FrameDestination[] = desk
    ? [...FRAME_DESK_QUIET.map(quietItem), ...(factory === null ? [] : [factory])]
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
  /** Whether the device itself has a network, so that AGNTI is what cannot be reached. */
  network?: boolean;
  toast: FrameToastMessage | null;
  share: ShareState | null;
  galleryAddress: string;
  /** True when System's overview lists something under "Needs a look". */
  statusAttention?: boolean;
  /** The words for it, worked out elsewhere; left out or blank gives the general words. */
  attentionWords?: string | null;
  /** True while the System screen is open. It belongs to none of the four tabs. */
  systemOpen?: boolean;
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
    accountOpens: "account";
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

/** The fixed names of screens that are not destinations in the frame map. */
export type PageTitleScreen =
  | FrameDestinationId
  | "gallery"
  | "sign-in"
  | "not-found"
  | "share"
  | "start";

function screenLabel(screen: unknown): string | null {
  if (typeof screen !== "string") return null;
  if (screen === "today" || screen === "chat" || screen === "projects" || screen === "work") {
    return labelFor(screen);
  }
  if (screen === "search") return FRAME_SEARCH_NAV_LABEL;
  if (screen === "system") return FRAME_SYSTEM_LABEL;
  if (screen === "factory") return FRAME_FACTORY_LABEL;
  if (screen === "add-note") return FRAME_ADD_NOTE_LABEL;
  if (screen === "account") return FRAME_ACCOUNT_LABEL;
  if (screen === "gallery") return FRAME_GALLERY_LABEL;
  if (screen === "sign-in") return SIGN_IN_BUTTON_LABEL;
  if (screen === "not-found") return FRAME_NOT_FOUND_LABEL;
  if (screen === "share") return FRAME_SHARE_LABEL;
  if (screen === "start") return START_TITLE;
  return null;
}

/** The browser tab's name for the screen showing; never includes words from the record. */
export function pageTitle(screen: PageTitleScreen): string {
  return `${screenLabel(screen) ?? FRAME_NOT_FOUND_LABEL} · AGNTI`;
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
  const systemOpen = readField(input, "systemOpen") === true;
  // System says it itself while it is open, and the reading pauses there, so a dot would be out of date.
  const statusAttention = !systemOpen && readField(input, "statusAttention") === true;
  const givenWords = readField(input, "attentionWords");
  const attentionWords = !statusAttention
    ? null
    : typeof givenWords === "string" && givenWords.trim() !== ""
      ? givenWords.trim()
      : FRAME_ATTENTION_WORDS;
  const accountLabel = attentionWords === null
    ? FRAME_ACCOUNT_LABEL
    : `${FRAME_ACCOUNT_LABEL}. ${attentionWords}`;
  const factoryOpen = !systemOpen && readField(input, "factoryOpen") === true;
  const factory = factoryOpen
    ? frameFactoryItem(readField(input, "factory"), true)
    : frameFactoryItem(readField(input, "factory"), false);

  const title = systemOpen ? FRAME_SYSTEM_LABEL : share !== null ? FRAME_SHARE_TITLE : labelFor(tab);
  const rawCounts = readField(input, "counts");
  const aliasCounts = readField(input, "tabCounts")
    ?? readField(input, "navCounts")
    ?? readField(input, "badgeCounts");
  const counts = readCounts(rawCounts !== undefined ? rawCounts : aliasCounts);
  const nav: FrameNavItem[] = FRAME_TABS.map(({ tab: id, label }) => {
    const current = share === null && id === tab && !systemOpen && !(factoryOpen && factory !== null);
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
      accountAttentionWords: attentionWords,
      accountOpens: "account",
    },
    connection: {
      phase,
      line: onlineLine(phase, readField(input, "network") === true),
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
