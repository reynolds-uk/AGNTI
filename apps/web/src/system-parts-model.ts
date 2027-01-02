// What System shows of each part that runs, in plain words.
import type { PartState, StatusTone, SystemPart, SystemRunning } from "./system-model.ts";

export const ON_TITLE = "What runs here", OFF_TITLE = "Not turned on", TROUBLE_TITLE = "Needs a look";

export const SYSTEM_PART_STATE_WORDS: Record<PartState, string> = {
  on: "On",
  off: "Off",
  "not set up": "Not set up",
  "not known": "Not known",
};

const STATE_TONES: Record<PartState, StatusTone> = {
  on: "good",
  off: "off",
  "not set up": "off",
  "not known": "unknown",
};

export interface SystemPartRow {
  key: string;
  role: string;
  state: PartState;
  stateWords: string;
  tone: StatusTone;
  line: string;
  builtOn: string;
  adds: string;
}

/** The plain words for one part's state. */
export function partStateWords(state: PartState): string {
  return SYSTEM_PART_STATE_WORDS[state] ?? SYSTEM_PART_STATE_WORDS["not known"];
}

/** The status tone for one part's state. */
export function partStateTone(state: PartState): StatusTone {
  return STATE_TONES[state] ?? "unknown";
}

/** What a part is called on the screen, where its own name is a word of the code. */
const TITLES: Readonly<Record<string, string>> = { Record: "The app and its notes", Workshop: "Job runner" };

/** Turns the server's parts into the rows the System screen shows. */
export function partsView(parts: readonly SystemPart[]): SystemPartRow[] {
  return parts.map((part, index) => ({
    key: `${part.role}:${index}`,
    role: TITLES[part.role] ?? part.role,
    state: part.state,
    stateWords: partStateWords(part.state),
    tone: partStateTone(part.state),
    line: part.does,
    builtOn: part.builtOn,
    adds: part.adds,
  }));
}

/** One part that runs or could, with where it is changed. */
export interface RunningRow { key: string; title: string; line: string; tone: StatusTone; words: string; /** The page it is seen to on. */ href: string | null; /** What the way there is called while it is off. */ next: string | null }

/** It has its sheet on Work, and no address of its own. */
export const CODE_HREF = "/work#code";
/** Where each part is seen to, and what is done there while it is off. */
const PLACES: Readonly<Record<string, { href: string; next: string }>> = {
  app: { href: "/system?show=notes", next: "" }, ais: { href: "/system?show=ais", next: "Sign in" }, local: { href: "/system?show=ais", next: "Set up" }, routes: { href: "/system?show=ais", next: "Use it" },
  accounts: { href: "/system?show=accounts", next: "Connect" }, meetings: { href: "/recordings", next: "Set up" }, code: { href: CODE_HREF, next: "Set up" },
  apps: { href: "/system?show=notes", next: "Turn on" }, backups: { href: "/system?show=notes", next: "Make one" }, notices: { href: "/system?show=settings", next: "Turn on" }, second: { href: "/system?show=workers", next: "" },
};
const RUNNING_STATES = new Set(["on", "off", "trouble"]);
export function runningView(all: unknown): RunningRow[] {
  return (Array.isArray(all) ? all : []).flatMap((p: unknown): RunningRow[] => {
    if (typeof p !== "object" || p === null) return [];
    const { key, title, state, line } = p as Partial<SystemRunning>;
    if (typeof key !== "string" || typeof title !== "string" || typeof line !== "string" || !RUNNING_STATES.has(String(state))) return [];
    const place = Object.hasOwn(PLACES, key) ? PLACES[key]! : null;
    return [{ key, title, line, tone: state === "on" ? "good" : state === "trouble" ? "attention" : "off", words: state === "on" ? "On" : state === "trouble" ? "Needs a look" : "Off", href: place?.href ?? null, next: state === "off" ? place?.next ?? null : null }];
  });
}

export const BUILT_ON_TITLE = "The open source it is built on";
export const SECOND_TITLE = "A second computer";
export const SECOND_LINE = "AGNTI does all of its work on one computer, and you need no other. With a second one, jobs will run apart from your notes. The parts for that are built, and come into use in a later version.";
/** The parts that only a second computer uses. */
const SECOND = new Set(["Job runner", "Spend gateway", "Private link"]);
export function partsApart(parts: readonly SystemPartRow[]): { here: SystemPartRow[]; second: SystemPartRow[] } {
  return { here: parts.filter((p) => !SECOND.has(p.role)), second: parts.filter((p) => SECOND.has(p.role)) };
}
/** What needs a look, what runs and what is not turned on, each in its own group. */
export const runningApart = (rows: readonly RunningRow[]): { trouble: RunningRow[]; on: RunningRow[]; off: RunningRow[] } => ({ trouble: rows.filter((r) => r.tone === "attention"), on: rows.filter((r) => r.tone === "good"), off: rows.filter((r) => r.tone === "off") });
