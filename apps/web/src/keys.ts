// Keyboard shortcuts: one list shared by the key handler, the shortcuts sheet and the docs.

export type ShortcutId = "search" | "today" | "chat" | "projects" | "work" | "shortcuts";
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
  { id: "search", steps: [{ key: "k", mod: true }], description: "Find in your record" },
  { id: "today", steps: [{ key: "g" }, { key: "t" }], description: "Go to today" },
  { id: "chat", steps: [{ key: "g" }, { key: "c" }], description: "Go to chat" },
  { id: "projects", steps: [{ key: "g" }, { key: "p" }], description: "Go to projects" },
  { id: "work", steps: [{ key: "g" }, { key: "w" }], description: "Go to work" },
  { id: "shortcuts", steps: [{ key: "?" }], description: "Show keyboard shortcuts", deskOnly: true },
];

export type ShortcutAction =
  | { type: "search" }
  | { type: "tab"; tab: ShortcutTab }
  | { type: "shortcuts" };

/** What the app does for a shortcut in SHORTCUTS. */
export function actionFor(id: ShortcutId): ShortcutAction {
  switch (id) {
    case "search": return { type: "search" };
    case "today": return { type: "tab", tab: "today" };
    case "chat": return { type: "tab", tab: "chat" };
    case "projects": return { type: "tab", tab: "projects" };
    case "work": return { type: "tab", tab: "work" };
    case "shortcuts": return { type: "shortcuts" };
    default: {
      const unhandled: never = id;
      return unhandled;
    }
  }
}

function stepKeys(step: KeyStep): string {
  const key = step.key.length === 1 ? step.key.toUpperCase() : step.key;
  return step.mod ? `⌘${key} or Ctrl+${key}` : key;
}

/** The keys of one shortcut as shown in the sheet and the docs. */
export function shortcutKeys(shortcut: Shortcut): string {
  return shortcut.steps.map(stepKeys).join(" then ");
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
  return node.isContentEditable === true || node.contentEditable === "true" || node.contentEditable === "";
}

export interface KeyPress {
  key: string;
  mod?: boolean;
  alt?: boolean;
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
  const desk = context.desk ?? true;
  const typing = context.typing ?? false;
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
  if (prev !== null) {
    for (const shortcut of usable) {
      if (shortcut.steps.length !== 2) continue;
      const [first, second] = shortcut.steps;
      if (!first.mod && !second.mod &&
          first.key.toLowerCase() === prev.toLowerCase() &&
          second.key.toLowerCase() === k &&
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
