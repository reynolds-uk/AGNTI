const maxLines = 5;
const staleHours = 12;
const staleMs = staleHours * 60 * 60 * 1000;

export type Brief = {
  headline: string;
  sections: { title: string; lines: string[] }[];
  madeAt: string;
};

export type BriefView = {
  title: "Good morning" | "Good afternoon" | "Good evening";
  headline: string;
  sections: { title: string; lines: string[]; more: number }[];
  stale: boolean;
};

function greeting(now: Date): BriefView["title"] {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function briefView(b: Brief, now: Date): BriefView {
  const madeAt = new Date(b.madeAt).getTime();
  const sections = b.sections.map((section) => ({
    title: section.title,
    lines: section.lines.slice(0, maxLines),
    more: Math.max(0, section.lines.length - maxLines),
  }));
  return {
    title: greeting(now),
    headline: b.headline,
    sections,
    stale: now.getTime() - madeAt > staleMs,
  };
}

export const BRIEF_LOADING_LABEL = "Loading the brief";
export const BRIEF_ERROR_TITLE = "The brief did not load";
export const BRIEF_ERROR_REASON = "The brief could not be loaded.";
export const BRIEF_EMPTY_TITLE = "Nothing in the brief yet";
export const BRIEF_EMPTY_BODY =
  "When approvals, jobs or promises need you, they show here.";
export const BRIEF_EMPTY_ACTION = "Try again";
export const BRIEF_OFFLINE_TITLE = "You're offline";
export const BRIEF_OFFLINE_BODY =
  "The brief can't be loaded until you're back online.";
export const BRIEF_OFFLINE_WHY = "You're offline";
export const BRIEF_RETRY_LABEL = "Try again";
export const BRIEF_STALE_NOTE = "Written over 12 hours ago";

export interface BriefSurfaceInput {
  online: boolean;
  brief: Brief | null;
  now: Date;
  loading: boolean;
  error: string | null;
}

export type BriefSurfaceState =
  | { kind: "offline"; title: string; body: string; why: string }
  | { kind: "loading"; label: string }
  | { kind: "error"; title: string; reason: string }
  | { kind: "empty"; title: string; body: string; action: string }
  | { kind: "one"; view: BriefView; lines: number }
  | { kind: "many"; view: BriefView; lines: number };

/** Which designed state the brief card is in for any input. Offline wins over all else. */
export function briefSurface(input: BriefSurfaceInput): BriefSurfaceState {
  if (!input.online) {
    return {
      kind: "offline",
      title: BRIEF_OFFLINE_TITLE,
      body: BRIEF_OFFLINE_BODY,
      why: BRIEF_OFFLINE_WHY,
    };
  }
  if (input.error != null) {
    return {
      kind: "error",
      title: BRIEF_ERROR_TITLE,
      reason: input.error.length > 0 ? input.error : BRIEF_ERROR_REASON,
    };
  }
  if (input.loading) {
    return { kind: "loading", label: BRIEF_LOADING_LABEL };
  }
  if (input.brief == null) {
    return {
      kind: "empty",
      title: BRIEF_EMPTY_TITLE,
      body: BRIEF_EMPTY_BODY,
      action: BRIEF_EMPTY_ACTION,
    };
  }
  const view = briefView(input.brief, input.now);
  const lines = view.sections.reduce(
    (sum, section) => sum + section.lines.length,
    0,
  );
  if (lines === 0) {
    return {
      kind: "empty",
      title: BRIEF_EMPTY_TITLE,
      body: BRIEF_EMPTY_BODY,
      action: BRIEF_EMPTY_ACTION,
    };
  }
  return lines === 1
    ? { kind: "one", view, lines }
    : { kind: "many", view, lines };
}

/** What the live region says when the brief card changes state. Errors are alerts. */
export function briefAnnouncement(state: BriefSurfaceState): string {
  switch (state.kind) {
    case "loading":
      return state.label;
    case "offline":
      return "You're offline.";
    case "empty":
      return `${state.title}.`;
    case "one":
    case "many":
      return "Brief loaded.";
    case "error":
      return "";
  }
}
