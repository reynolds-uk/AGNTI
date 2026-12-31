// Every kind of work as one kind of row: what it is, how it stands, one line about it, and what can be done to it. The server
// says it once, and every screen that shows work shows the same.

/** For the owner to look at or answer; being done; waiting its turn; resting; coming back at its time; over. */
export type WorkState = "you" | "working" | "next" | "paused" | "repeat" | "done" | "failed" | "stopped";
export type WorkDo = "stop" | "pause" | "go" | "more" | "now" | "again" | "away" | "end" | "change";
export type WorkKind = "change" | "standing" | "compare" | "job" | "schedule" | "chat" | "notes" | "recording";
export interface WorkItem {
  key: string; kind: WorkKind; title: string; project: { id: number; name: string } | null; state: WorkState;
  /** One line: what is happening, or what it waits for. */
  line: string;
  /** The line says that something is wrong. */
  bad: boolean;
  /** Who does it. */
  by: string | null;
  /** How long it has been going, in seconds, while it works. */
  seconds: number | null;
  /** When it ended, or when it runs next. */
  at: string | null;
  /** Its own page, or null when it has none. */
  opens: string | null;
  can: WorkDo[];
}
export interface WorkView { held: string | null; items: WorkItem[] }
const STATES = new Set<string>(["you", "working", "next", "paused", "repeat", "done", "failed", "stopped"]);
const DOES = new Set<string>(["stop", "pause", "go", "more", "now", "again", "away", "end", "change"]);
const KINDS = new Set<string>(["change", "standing", "compare", "job", "schedule", "chat", "notes", "recording"]);
export const isDo = (v: unknown): v is WorkDo => typeof v === "string" && DOES.has(v);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** Reads what the server says. Null when it is not that at all; a row that cannot be read is left out. */
export function parseWork(v: unknown): WorkView | null {
  if (!isObj(v) || !Array.isArray(v.items)) return null;
  const items = v.items.flatMap((i): WorkItem[] => {
    if (!isObj(i) || text(i.key) === null || text(i.title) === null || !STATES.has(String(i.state)) || !KINDS.has(String(i.kind))) return [];
    const p = isObj(i.project) && typeof i.project.id === "number" && text(i.project.name) !== null ? { id: i.project.id, name: String(i.project.name) } : null;
    // Only a page of AGNTI itself.
    const opens = text(i.opens);
    return [{
      key: String(i.key), kind: i.kind as WorkKind, title: String(i.title), project: p, state: i.state as WorkState, line: text(i.line) ?? "", bad: i.bad === true, by: text(i.by),
      seconds: typeof i.seconds === "number" && Number.isFinite(i.seconds) ? Math.max(0, Math.floor(i.seconds)) : null, at: text(i.at),
      opens: opens !== null && /^\/(?![/\\])/.test(opens) ? opens : null, can: Array.isArray(i.can) ? i.can.filter(isDo) : [],
    }];
  });
  return { held: text(v.held), items };
}
