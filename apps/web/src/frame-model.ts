// T40-19: what the app's frame shows, for any set of inputs: the shell around every screen.
import { onlineLine } from "./online-model.ts";
import type { OnlinePhase } from "./online-model.ts";
import type { ShareState } from "./share-model.ts";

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
export const FRAME_SHARE_TITLE = "Share to AGNTI";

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
}

export interface FrameNavItem {
  tab: Tab;
  label: string;
  current: boolean;
  ariaCurrent: "page" | null;
  ariaLabel: string;
  shortcutHint: string;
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
  skip: { label: string; href: string };
  tabOrder: readonly ["skip", "navigation", "header", "content"];
  nav: FrameNavItem[];
  header: {
    title: string;
    search: { label: string; hint: string };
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
  const statusAttention = readField(input, "statusAttention") === true;
  const accountLabel = statusAttention
    ? `${FRAME_ACCOUNT_LABEL}. ${FRAME_ATTENTION_WORDS}`
    : FRAME_ACCOUNT_LABEL;

  const title = share !== null ? FRAME_SHARE_TITLE : labelFor(tab);
  const nav: FrameNavItem[] = FRAME_TABS.map(({ tab: id, label }) => {
    const current = share === null && id === tab;
    return {
      tab: id,
      label,
      current,
      ariaCurrent: current ? "page" : null,
      ariaLabel: current ? `${label}, current tab` : label,
      shortcutHint: `G then ${id.charAt(0).toUpperCase()}`,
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
    skip: { label: FRAME_SKIP_LABEL, href: FRAME_SKIP_HREF },
    tabOrder: ["skip", "navigation", "header", "content"],
    nav,
    header: {
      title,
      search: { label: FRAME_SEARCH_LABEL, hint: FRAME_SEARCH_HINT },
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
