// Keyboard shortcuts: one list shared by the key handler, the shortcuts sheet and the docs.

export type ShortcutId = "search" | "today" | "chat" | "projects" | "work" | "shortcuts" | "capture" | "sources" | "beside" | "side";
export type ShortcutTab = "today" | "chat" | "projects" | "work";

export interface KeyStep {
  key: string;
  /** True for ⌘ on a Mac or Ctrl on another computer. */
  mod?: boolean;
}

export interface Shortcut {
  id: ShortcutId;
  steps: readonly KeyStep[];
  description: string;
  /** Only works in the desk layout. */
  deskOnly?: boolean;
}

export const SHORTCUTS: readonly Shortcut[] = [
  { id: "search", steps: [{ key: "k", mod: true }], description: "Open the command palette" },
  { id: "today", steps: [{ key: "g" }, { key: "t" }], description: "Go to today" },
  { id: "chat", steps: [{ key: "g" }, { key: "c" }], description: "Go to chat" },
  { id: "projects", steps: [{ key: "g" }, { key: "p" }], description: "Go to projects" },
  { id: "work", steps: [{ key: "g" }, { key: "w" }], description: "Go to work" },
  { id: "beside", steps: [{ key: "j", mod: true }], description: "Ask beside the page, or put it away", deskOnly: true },
  { id: "side", steps: [{ key: "b", mod: true }], description: "Put the side bar away, or show it", deskOnly: true },
  { id: "shortcuts", steps: [{ key: "?" }], description: "Show keyboard shortcuts", deskOnly: true },
];

/** Add a note: its own key on a desk, kept out of the old list so the stored shortcuts stay as they were. */
export const CAPTURE_KEY = "n";
export const CAPTURE_SHORTCUT: Shortcut = {
  id: "capture",
  steps: [{ key: CAPTURE_KEY }],
  description: "Add a note",
  deskOnly: true,
};
/** Go to the sources panel in Chat: its own key, kept out of the old list so the stored sheet stays as it was. */
export const SOURCES_KEY = "s";
export const SOURCES_SHORTCUT: Shortcut = {
  id: "sources",
  steps: [{ key: SOURCES_KEY }],
  description: "Go to the sources",
  deskOnly: true,
};
export const ALL_SHORTCUTS: readonly Shortcut[] = [...SHORTCUTS, CAPTURE_SHORTCUT, SOURCES_SHORTCUT];

export type ShortcutAction =
  | { type: "search" }
  | { type: "tab"; tab: ShortcutTab }
  | { type: "shortcuts" }
  | { type: "capture" }
  | { type: "sources" }
  | { type: "beside" }
  | { type: "side" };

/** What the app does for a shortcut in SHORTCUTS. */
export function actionFor(id: ShortcutId): ShortcutAction {
  switch (id) {
    case "search": return { type: "search" };
    case "today": return { type: "tab", tab: "today" };
    case "chat": return { type: "tab", tab: "chat" };
    case "projects": return { type: "tab", tab: "projects" };
    case "work": return { type: "tab", tab: "work" };
    case "shortcuts": return { type: "shortcuts" };
    case "capture": return { type: "capture" };
    case "sources": return { type: "sources" };
    case "beside": return { type: "beside" };
    case "side": return { type: "side" };
    default:
      throw new TypeError(`Unknown shortcut: ${String(id)}`);
  }
}

function stepKeys(step: KeyStep): string {
  if (typeof step !== "object" || step === null || Array.isArray(step)) {
    throw new TypeError("A shortcut step must be an object.");
  }
  if (typeof step.key !== "string" || step.key.length === 0) {
    throw new TypeError("A shortcut step key must be a non-empty string.");
  }
  if (step.mod !== undefined && typeof step.mod !== "boolean") {
    throw new TypeError("A shortcut step modifier must be a boolean.");
  }
  const key = step.key.length === 1 ? step.key.toUpperCase() : step.key;
  return step.mod ? `⌘${key} or Ctrl+${key}` : key;
}

/** The keys of one shortcut as shown in the sheet and the docs. */
export function shortcutKeys(shortcut: Shortcut): string {
  if (typeof shortcut !== "object" || shortcut === null || Array.isArray(shortcut)) {
    throw new TypeError("A shortcut must be an object.");
  }
  if (!Array.isArray(shortcut.steps)) {
    throw new TypeError("A shortcut needs a list of steps.");
  }
  return Array.from(shortcut.steps, (step) => stepKeys(step)).join(" then ");
}

export interface TypingTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  contentEditable?: string;
  closest?: (selector: string) => unknown;
}

/** True when a key event target is a field or an editable element. */
export function isTypingTarget(target: unknown): boolean {
  if (target === null || typeof target !== "object") return false;
  const node = target as TypingTargetLike;
  if (typeof node.closest === "function" && node.closest("input, textarea, select, [contenteditable]")) return true;
  const tag = typeof node.tagName === "string" ? node.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  const editable = typeof node.contentEditable === "string" ? node.contentEditable.toLowerCase() : null;
  return node.isContentEditable === true ||
    editable === "true" ||
    editable === "plaintext-only" ||
    editable === "";
}

export interface KeyPress {
  key: string;
  mod?: boolean;
  alt?: boolean;
  /** True for repeated keydown events while a key is held down. */
  repeat?: boolean;
}

export interface ShortcutContext {
  desk?: boolean;
  typing?: boolean;
}

export interface ShortcutMatch {
  id: ShortcutId | null;
  pending: string | null;
}

export const SEQUENCE_MS = 1000;

/** Match one key press against SHORTCUTS, keeping a pending first key for G then a screen key. */
export function matchShortcut(
  prev: string | null,
  press: KeyPress,
  at: number,
  prevAt: number,
  context: ShortcutContext = {},
): ShortcutMatch {
  if (prev !== null && typeof prev !== "string") {
    throw new TypeError("The pending key must be a string or null.");
  }
  if (typeof press !== "object" || press === null || Array.isArray(press)) {
    throw new TypeError("A key press must be an object.");
  }
  if (typeof press.key !== "string") {
    throw new TypeError("A key press needs a string key.");
  }
  if (press.mod !== undefined && typeof press.mod !== "boolean") {
    throw new TypeError("The modifier flag must be a boolean.");
  }
  if (press.alt !== undefined && typeof press.alt !== "boolean") {
    throw new TypeError("The alt flag must be a boolean.");
  }
  if (press.repeat !== undefined && typeof press.repeat !== "boolean") {
    throw new TypeError("The repeat flag must be a boolean.");
  }
  if (typeof at !== "number" || !Number.isFinite(at) || typeof prevAt !== "number" || !Number.isFinite(prevAt)) {
    throw new TypeError("Key times must be finite numbers.");
  }
  if (typeof context !== "object" || context === null || Array.isArray(context)) {
    throw new TypeError("The shortcut context must be an object.");
  }
  if (context.desk !== undefined && typeof context.desk !== "boolean") {
    throw new TypeError("The desk flag must be a boolean.");
  }
  if (context.typing !== undefined && typeof context.typing !== "boolean") {
    throw new TypeError("The typing flag must be a boolean.");
  }
  const desk = context.desk ?? true;
  const typing = context.typing ?? false;
  if (press.repeat) return { id: null, pending: prev };
  if (press.alt) return { id: null, pending: null };
  const mod = press.mod === true;
  if (typing && !mod) return { id: null, pending: null };
  const k = press.key.toLowerCase();
  const usable = SHORTCUTS.filter((shortcut) => desk || !shortcut.deskOnly);
  if (mod) {
    for (const shortcut of usable) {
      const [step] = shortcut.steps;
      if (shortcut.steps.length === 1 && step.mod && step.key.toLowerCase() === k) {
        return { id: shortcut.id, pending: null };
      }
    }
    return { id: null, pending: null };
  }
  if (prev === null && desk && k === CAPTURE_KEY) {
    return { id: "capture", pending: null };
  }
  if (prev !== null) {
    for (const shortcut of usable) {
      if (shortcut.steps.length !== 2) continue;
      const [first, second] = shortcut.steps;
      if (!first.mod && !second.mod &&
          first.key.toLowerCase() === prev.toLowerCase() &&
          second.key.toLowerCase() === k &&
          at >= prevAt &&
          at - prevAt <= SEQUENCE_MS) {
        return { id: shortcut.id, pending: null };
      }
    }
  }
  for (const shortcut of usable) {
    const [step] = shortcut.steps;
    if (shortcut.steps.length === 1 && !step.mod && step.key.toLowerCase() === k) {
      return { id: shortcut.id, pending: null };
    }
  }
  for (const shortcut of usable) {
    if (shortcut.steps.length !== 2) continue;
    const [first, second] = shortcut.steps;
    if (!first.mod && !second.mod && first.key.toLowerCase() === k) {
      return { id: null, pending: first.key.toLowerCase() };
    }
  }
  return { id: null, pending: null };
}

export function nextTab(prev: string | null, key: string, at: number, prevAt: number): { tab: ShortcutTab | null; pending: string | null } {
  const match = matchShortcut(prev, { key }, at, prevAt);
  const tab = match.id === "today" || match.id === "chat" || match.id === "projects" || match.id === "work" ? match.id : null;
  return { tab, pending: match.pending };
}

export interface ShortcutsSurfaceInput {
  online: boolean;
  loading: boolean;
  error: string | null;
  shortcuts: readonly Shortcut[] | null;
}

export interface ShortcutRow {
  id: ShortcutId;
  keys: string;
  description: string;
}

export type ShortcutsSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string; rows: number }
  | { kind: "error"; title: string; reason: string }
  | { kind: "empty"; title: string; body: string; action: string }
  | { kind: "one"; rows: ShortcutRow[] }
  | { kind: "many"; rows: ShortcutRow[] };

export const SHORTCUTS_LOADING_LABEL = "Loading keyboard shortcuts";
export const SHORTCUTS_ERROR_TITLE = "Couldn't load keyboard shortcuts";
export const SHORTCUTS_EMPTY_TITLE = "No keyboard shortcuts";
export const SHORTCUTS_EMPTY_BODY = "Keyboard shortcuts show up here when they are set up.";
export const SHORTCUTS_EMPTY_ACTION = "Close";
export const SHORTCUTS_OFFLINE_TITLE = "You're offline";
export const SHORTCUTS_OFFLINE_BODY = "Keyboard shortcuts can't be reloaded until you're back online.";
export const SHORTCUTS_OFFLINE_WHY = "You're offline";
export const SHORTCUTS_RETRY_LABEL = "Try again";

export function shortcutRows(shortcuts: readonly Shortcut[]): ShortcutRow[] {
  return shortcuts.map((shortcut) => ({
    id: shortcut.id,
    keys: shortcutKeys(shortcut),
    description: shortcut.description,
  }));
}

/** Which designed state the keyboard shortcuts sheet is in for any input. Offline wins over all else. */
export function shortcutsSurface(input: ShortcutsSurfaceInput): ShortcutsSurfaceState {
  if (!input.online) {
    return {
      kind: "offline",
      title: SHORTCUTS_OFFLINE_TITLE,
      body: SHORTCUTS_OFFLINE_BODY,
      why: SHORTCUTS_OFFLINE_WHY,
    };
  }
  if (input.error !== null) {
    return { kind: "error", title: SHORTCUTS_ERROR_TITLE, reason: input.error };
  }
  if (input.loading || input.shortcuts === null) {
    const rows = input.shortcuts === null ? SHORTCUTS.length : input.shortcuts.length;
    return { kind: "loading", label: SHORTCUTS_LOADING_LABEL, rows };
  }
  const rows = shortcutRows(input.shortcuts);
  if (rows.length === 0) {
    return {
      kind: "empty",
      title: SHORTCUTS_EMPTY_TITLE,
      body: SHORTCUTS_EMPTY_BODY,
      action: SHORTCUTS_EMPTY_ACTION,
    };
  }
  if (rows.length === 1) return { kind: "one", rows };
  return { kind: "many", rows };
}

/** What the live region says when the shortcuts sheet changes state. Errors are alerts. */
export function shortcutsAnnouncement(state: ShortcutsSurfaceState): string {
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return `${state.title}.`;
    case "empty":
      return `${state.title}.`;
    case "one":
    case "many":
      return "Keyboard shortcuts loaded.";
    case "error":
      return "";
  }
}
