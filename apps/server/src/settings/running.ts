// What this AGNTI runs just now, part by part, and where the owner goes to change it: for the page What runs
// here. Every line is read from the part itself. A part that is off says what it would do, and the page has the way to it.
import type { DoorState } from "../ais/door-client.ts";

export type RunningKey = "app" | "ais" | "local" | "routes" | "accounts" | "meetings" | "code" | "backups" | "notices" | "apps" | "second";
export interface RunningPart { key: RunningKey; title: string; state: "on" | "off" | "trouble"; line: string }

export interface RunningFacts {
  record: "ok" | "problem"; notes: number;
  /** Null while nobody has said yet which are here. */ door: DoorState | null;
  /** The model on this computer. */ own: { model: string | null; answers: boolean | null };
  routes: { on: boolean; here: boolean; at: string | null };
  calendars: { count: number; bad: number }; mailboxes: { count: number; bad: number };
  /** Whether there is a key to where code is kept, and for how many projects it is known. */ code: { key: boolean; projects: number };
  speech: boolean; recordings: number;
  /** The copies of the notes: days since the last one here, or null without one, and the same of the other disk that was chosen. */ copies: { age: number | null; disk: string | null; diskAge: number | null }; devices: number; otherApps: boolean;
  second: { configured: boolean; reachable: boolean | null };
}

const and = (names: readonly string[]): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const many = (n: number, one: string, more: string): string => `${n} ${n === 1 ? one : more}`;
/** The accounts AGNTI reads: one row, because they are connected in one go. */
function accounts(mail: { count: number; bad: number }, calendars: { count: number; bad: number }): Pick<RunningPart, "state" | "line"> {
  if (mail.count + calendars.count === 0) return { state: "off", line: "Shows your day on Today, and who waits for an answer from you" };
  const bad = mail.bad + calendars.bad, have = [...(mail.count === 0 ? [] : [many(mail.count, "mailbox", "mailboxes")]), ...(calendars.count === 0 ? [] : [many(calendars.count, "calendar", "calendars")])];
  return { state: bad > 0 ? "trouble" : "on", line: `${and(have)} connected${bad === 0 ? "" : `, ${bad} not read just now`}` };
}

/** After this many days without one, something is in the way of it. */
const LATE_DAYS = 3;
function backups({ age, disk, diskAge }: RunningFacts["copies"]): Pick<RunningPart, "state" | "line"> {
  if (age === null && diskAge === null) return { state: "off", line: "The first copy is made tonight" };
  if (age !== null && age > LATE_DAYS) return { state: "trouble", line: `No copy was made for ${Math.floor(age)} days` };
  if (disk !== null && (diskAge === null || diskAge > LATE_DAYS)) return { state: "trouble", line: diskAge === null ? `There is no copy on ${disk} yet` : `No copy was made on ${disk} for ${Math.floor(diskAge)} days` };
  return { state: "on", line: disk === null ? "A checked copy of your notes each night, on this computer" : `A checked copy of your notes each night, here and on ${disk}` };
}

export function runningParts(f: RunningFacts): RunningPart[] {
  const tools = f.door?.state === "open" ? f.door.tools.filter((t) => t.installed && t.signedIn !== false) : [];
  const ais: Pick<RunningPart, "state" | "line"> = f.door === null ? { state: "on", line: "AGNTI is looking which are here" } : f.door.state === "closed" ? { state: "trouble", line: "The part that runs them isn't answering. It starts again by itself" }
    : tools.length > 0 ? { state: "on", line: `${and(tools.map((t) => t.name))} ${tools.length === 1 ? "is" : "are"} here` }
    : { state: "off", line: f.door.state === "open" ? "Sign in to a plan you pay for. It answers here, changes code, and you see what is left of it" : "The part that runs them is not set up on this computer" };
  const local: Pick<RunningPart, "state" | "line"> = f.own.model === null ? { state: "off", line: "Free, and nothing leaves this computer" }
    : f.own.answers === false ? { state: "trouble", line: `${f.own.model} isn't answering` } : { state: "on", line: f.own.model };
  return [
    { key: "app", title: "Your notes", state: f.record === "ok" ? "on" : "trouble", line: f.record === "ok" ? `${many(f.notes, "note", "notes")} on this computer, and in order` : "Your notes can't be read just now" },
    { key: "ais", title: "AI programs", ...ais },
    { key: "local", title: "Local AI", ...local },
    // It comes with the first plan, so before that there is nothing to turn on.
    ...(tools.length === 0 && !f.routes.here ? [] : [{ key: "routes" as const, title: "Routes", ...(f.routes.on && f.routes.here ? { state: "on" as const, line: "Sees what is left of your plans, and who goes on when one runs out" } : { state: "off" as const, line: "Sees what is left of your plans, before one runs out" }) }]),
    { key: "accounts", title: "Mail and calendars", ...accounts(f.mailboxes, f.calendars) },
    { key: "meetings", title: "Meetings into words", ...(f.speech ? { state: "on" as const, line: f.recordings === 0 ? "Ready. Nothing recorded yet" : many(f.recordings, "recording", "recordings") } : { state: "off" as const, line: "Record one, and it is written down on this computer" }) },
    { key: "code", title: "Your code", ...(f.code.key ? { state: "on" as const, line: f.code.projects === 0 ? "AGNTI has a key. Say which project it is for when you ask for a change" : `An AI changes ${many(f.code.projects, "project", "projects")} on a copy, and you put it in` } : { state: "off" as const, line: "Ask for a change in a sentence. An AI makes it on a copy, and you put it in" }) },
    { key: "backups", title: "Backups", ...backups(f.copies) },
    { key: "notices", title: "Notices", ...(f.devices > 0 ? { state: "on" as const, line: `On ${many(f.devices, "device", "devices")}` } : { state: "off" as const, line: "Tell this device when something needs your yes, or is done" }) },
    { key: "apps", title: "Other AI apps", ...(f.otherApps ? { state: "on" as const, line: "They may read your notes, and change nothing" } : { state: "off" as const, line: "Let another AI app read your notes" }) },
    // Said only where there is one. On one computer nothing is missing.
    ...(f.second.configured ? [{ key: "second" as const, title: "Second computer", state: f.second.reachable === false ? "trouble" as const : "on" as const, line: f.second.reachable === false ? "It can't be reached" : "Runs jobs apart from your notes" }] : []),
  ];
}
