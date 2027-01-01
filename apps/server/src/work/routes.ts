// All work in one list, whatever started it, and the few things that can be done to any of it: stop, pause, carry on, run now,
// do again, put away, move up or down the line, and pause everything. Each is done by the part that owns the work.
import { atWhen } from "../ais/use.ts";
import { stepWords } from "../../../../packages/shared/src/change-words.ts";
import { ruleWords } from "../../../../packages/shared/src/standing-rule.ts";
import { isDo } from "../../../../packages/shared/src/work-item.ts";
import type { WorkDo, WorkItem, WorkState } from "../../../../packages/shared/src/work-item.ts";
import type { CompareBook } from "../ais/compare.ts";
import type { BriefKeeper } from "../brief/keeper.ts";
import type { BuildRunner } from "../building/runner.ts";
import { isSound } from "../building/runner.ts";
import type { BuildStore, Change } from "../building/store.ts";
import type { ChatState } from "../chat/route.ts";
import { keptFor } from "../chat/route.ts";
import type { Job, JobStore } from "../jobs/jobs.ts";
import type { ScheduleStore } from "../jobs/schedules.ts";
import { SILENT_STEP } from "../jobs/runner.ts";
import type { RecordingDesk } from "../recordings/routes.ts";
import type { RecordStore } from "../record/record.ts";
import type { StandingRunner } from "../standing/runner.ts";
import type { StandingJob, StandingStore } from "../standing/store.ts";
import { isKey } from "./line.ts";
import type { WorkKey, WorkLine } from "./line.ts";

export interface WorkReply { status: number; body: unknown }
export interface WorkDeps {
  line: WorkLine; store: RecordStore; chat: ChatState; now: () => Date;
  builds: BuildStore; builder: BuildRunner; standingJobs: StandingStore; standing: StandingRunner; compares: CompareBook; keeper: BriefKeeper;
  jobs: JobStore; schedules: ScheduleStore;
  /** Left out, there are no recordings. */
  recordings?: RecordingDesk;
  /** Whether the computer that runs the jobs elsewhere is connected at all. */
  linked: () => boolean;
  /** The requests that change one of them, each with rules of its own. */
  building: (path: string, body: Record<string, unknown>) => Promise<WorkReply | null>;
  standingDo: (path: string) => Promise<WorkReply | null>;
}
const no = (error: string, status = 400): WorkReply => ({ status, body: { error } });
const MOST_OVER = 30;
const GONE = "That is no longer here.";

const first = (s: string): string => s.split("\n")[0]!.slice(0, 300);

export function workList(d: WorkDeps): WorkItem[] {
  const now = d.now();
  const since = (iso: string | null): number | null => { const at = iso === null ? Number.NaN : Date.parse(iso); return Number.isNaN(at) ? null : Math.max(0, Math.floor((now.getTime() - at) / 1000)); };
  const projectOf = (id: number | null): WorkItem["project"] => { const p = id === null ? null : d.store.getProject(id); return p ? { id: p.id, name: p.name } : null; };
  const held = d.line.held !== null;
  const place = (key: WorkKey): string => {
    if (held) return "Everything is paused.";
    const mine = d.line.waiting.filter((k) => k.slice(0, 6) === key.slice(0, 6)), before = mine.indexOf(key);
    return before <= 0 ? "Starts when the one before it is done." : before === 1 ? "One is before it." : `${before} are before it.`;
  };
  /** A project has one change made at a time, so what counts is what stands before it there. */
  const placeInProject = (key: WorkKey, repo: string): string => {
    if (!d.builder.inProject(repo)) return place(key);
    const same = d.line.waiting.filter((k) => k.startsWith("change:") && d.builds.get(k.slice("change:".length))?.repo.toLowerCase() === repo.toLowerCase());
    const before = same.indexOf(key);
    return before <= 0 ? "Waits for the other change to this project." : before === 1 ? "One is before it." : `${before} are before it.`;
  };
  const out: WorkItem[] = [];

  for (const chat of d.chat.running.values()) {
    const turn = keptFor(d.chat, d.store).turns(chat.chatId).find((t) => t.id === chat.turnId);
    out.push({ key: `chat:${chat.chatId}`, kind: "chat", title: first(turn?.asked ?? "A question in Chat"), project: projectOf(turn?.projectId ?? null), state: "working", line: "Answering in Chat.", bad: false, by: null, seconds: since(turn?.askedAt ?? null), at: null, opens: `/chat/${chat.chatId}`, can: ["stop"] });
  }

  const notes = d.keeper.state();
  if (notes.writing !== null) {
    const name = projectOf(notes.writing)?.name ?? "a project", more = notes.left - 1;
    out.push({ key: "notes:briefs", kind: "notes", title: "Bringing your projects up to date", project: null, state: "working", line: `Reading ${name}.${more <= 0 ? "" : more === 1 ? " One more after it." : ` ${more} more after it.`}`, bad: false, by: notes.writer?.name ?? null, seconds: null, at: null, opens: "/projects", can: ["stop"] });
  }

  else if (held && notes.left > 0) out.push({ key: "notes:briefs", kind: "notes", title: "Bringing your projects up to date", project: null, state: "paused", line: notes.left === 1 ? "One project to go." : `${notes.left} projects to go.`, bad: false, by: null, seconds: null, at: null, opens: "/projects", can: ["stop"] });

  for (const c of d.builds.list()) {
    const key = `change:${c.id}` as WorkKey;
    if (c.state === "thrown-away" || (d.line.isAway(key) && !["waiting", "working", "paused", "ready"].includes(c.state))) continue;
    const it = { key, kind: "change" as const, title: c.title, project: projectOf(c.projectId), by: c.aiName, opens: `/build/${c.id}`, bad: false, seconds: null, at: c.endedAt };
    const say = (state: WorkState, line: string, can: WorkDo[], bad = false, more: Partial<WorkItem> = {}): void => { out.push({ ...it, state, line, can, bad, ...more }); };
    switch (c.state) {
      case "working": say("working", d.builder.resting(c.id) ? "Coming to rest." : `${stepWords(c)}.`, d.builder.resting(c.id) ? ["stop"] : ["pause", "more", "stop"], false, { seconds: since(c.startedAt), at: null }); break;
      case "waiting": say("next", held ? place(key) : c.problem ?? placeInProject(key, c.repo), ["more", "stop"], false, { at: null }); break;
      case "paused": say("paused", c.onAt !== undefined && !held ? `Goes on by itself ${Date.parse(c.onAt) <= now.getTime() ? "in a moment" : atWhen(new Date(c.onAt), now)}.` : c.problem !== null ? first(c.problem) : c.files.length === 0 ? "Paused." : `Paused, with ${c.files.length === 1 ? "one file" : `${c.files.length} files`} changed so far.`, ["go", "more", "away"], c.problem !== null && c.onAt === undefined); break;
      case "ready": say("you", isSound(c) ? "Ready for you to look at." : "Look at this one with care: something is not right yet.", ["away"], !isSound(c)); break;
      case "failed": say(c.seen ? "failed" : "you", first(c.problem ?? "It did not work."), [...(goOn(c) ? ["go" as const] : []), "again", "away"], true); break;
      case "stopped": say("stopped", c.problem === null ? "You stopped it." : first(c.problem), ["again", "away"]); break;
      case "nothing": say(c.seen ? "done" : "you", "Nothing needed changing.", ["again", "away"]); break;
      case "in": say("done", "In your code.", ["away"]); break;
      case "branch": say("done", "On a branch of its own.", ["away"]); break;
    }
  }

  out.push(...d.recordings?.work() ?? []);

  for (const j of d.standingJobs.list()) {
    const key = `standing:${j.id}` as WorkKey;
    const kept = keptFor(d.chat, d.store).has(j.chatId);
    const it = { key, kind: "standing" as const, title: j.title, project: projectOf(j.projectId), by: j.aiName, opens: kept ? `/chat/${j.chatId}` : null, bad: false, seconds: null, at: j.nextRunAt };
    const rest: WorkDo[] = [...(j.nextRunAt === null ? [] : [j.paused ? "go" as const : "pause" as const]), "change", "end"];
    if (d.standing.running === j.id) out.push({ ...it, state: "working", line: j.web ? "Looking on the web." : "Reading your notes.", seconds: since(writingSince(d, j)), at: null, can: ["stop", "change", "end"] });
    else if (d.standing.waits(j.id)) out.push({ ...it, state: "next", line: place(key), at: null, can: ["stop", "change", "end"] });
    else if (d.standingJobs.unread(j.id) > 0) out.push({ ...it, state: "you", line: `Ready to read. ${ruleWords(j.rule)}.`, at: j.lastAt, can: ["now", ...rest] });
    else if (j.problem !== null) out.push({ ...it, state: j.nextRunAt === null ? "you" : "repeat", line: j.problem, bad: true, can: ["now", ...rest] });
    else out.push({ ...it, state: "repeat", line: `${j.paused ? "Paused. " : ""}${ruleWords(j.rule)}.`, can: ["now", ...rest] });
  }

  for (const c of d.compares.list()) {
    const key = `compare:${c.id}` as WorkKey;
    const it = { key, kind: "compare" as const, title: first(c.task), project: null, by: null, opens: `/compare/${c.id}`, bad: false, seconds: null, at: c.at };
    if (c.state === "working") out.push({ ...it, state: "working", line: `${c.answers} AIs are answering.`, seconds: since(c.at), at: null, can: ["stop"] });
    else if (!d.line.isAway(key)) out.push({ ...it, state: c.settled || c.done < 2 ? "done" : "you", line: c.pick !== null ? `You chose ${c.pick}.` : c.settled ? "You chose none of them." : c.stopped ? "Stopped." : c.done === 0 ? "None of them gave an answer." : c.done === 1 ? "Only one of them gave an answer." : `${c.done} answers to choose from.`, can: ["away"] });
  }

  const elsewhere = (j: Job, state: WorkState, line: string, can: WorkDo[], more: Partial<WorkItem> = {}): void => {
    out.push({ key: `job:${j.id}`, kind: "job", title: j.title, project: projectOf(j.projectId), state, line, bad: false, by: j.model, seconds: null, at: j.endedAt, opens: `/work?job=${encodeURIComponent(j.id)}`, can, ...more });
  };
  const linked = d.linked();
  for (const j of d.jobs.list("needs-you")) elsewhere(j, "you", "Waits for your yes.", []);
  for (const j of d.jobs.list("running")) {
    // With its computer out of reach nobody can say how it stands, and nobody would ever end it here. One that may spend money is kept until it is known what it spent.
    const away = !linked || j.lastStep === SILENT_STEP;
    if (j.status === "queued") elsewhere(j, "next", held ? "Everything is paused." : linked ? "Waits for the other computer." : "The other computer is not connected.", ["stop"], { bad: !linked && !held });
    else if (away) elsewhere(j, "you", "Its computer does not answer, so nobody knows how it stands.", j.budgetPence === 0 ? ["away"] : [], { bad: true, seconds: since(j.startedAt) });
    else elsewhere(j, "working", j.status === "stopping" ? "Stopping." : j.lastStep ?? "Working on the other computer.", j.status === "stopping" ? [] : ["stop"], { seconds: since(j.startedAt) });
  }
  for (const j of d.jobs.list("finished").slice(0, MOST_OVER)) {
    if (d.line.isAway(`job:${j.id}`)) continue;
    elsewhere(j, j.status === "passed" ? "done" : j.status === "failed" ? "failed" : "stopped", j.status === "passed" ? "Done." : j.status === "failed" ? first(j.verdict ?? "It did not work.") : j.verdict === null ? "You stopped it." : first(j.verdict), ["away"], { bad: j.status === "failed" });
  }

  // The older kind that comes back at its time, for the other computer.
  for (const s of d.schedules.list()) {
    if (s.endedAt !== null) continue;
    out.push({ key: `schedule:${s.id}`, kind: "schedule", title: s.title, project: null, state: "repeat", line: `${s.paused ? "Paused. " : ""}On the other computer.`, bad: false, by: null, seconds: null, at: s.nextRunAt, opens: null, can: [s.paused ? "go" : "pause", "end"] });
  }

  // What waits stands in the order it will be done; the rest newest first, and what comes back soonest first.
  const at = new Map(d.line.waiting.map((k, i) => [k as string, i]));
  const over = (s: WorkState): boolean => s === "done" || s === "failed" || s === "stopped";
  out.sort((a, b) => (a.state === "next" && b.state === "next" ? (at.get(a.key) ?? 1e6) - (at.get(b.key) ?? 1e6) : a.state === "repeat" && b.state === "repeat" ? (a.at ?? "9").localeCompare(b.at ?? "9") : (b.at ?? "").localeCompare(a.at ?? "")));
  let n = 0;
  return out.filter((i) => !over(i.state) || ++n <= MOST_OVER);
}
const goOn = (c: Change): boolean => c.begun === true;
function writingSince(d: WorkDeps, j: StandingJob): string | null {
  const w = d.chat.standing;
  return w === undefined || w.chatId !== j.chatId ? null : keptFor(d.chat, d.store).turns(j.chatId).find((t) => t.id === w.turnId)?.askedAt ?? null;
}

/** Everything rests, or goes on. What was paused with everything goes on by itself; what the owner paused alone does not. */
export async function holdAll(d: WorkDeps, hold: boolean): Promise<void> {
  if (hold) {
    d.line.hold(d.now().toISOString());
    d.standing.hold();
    d.keeper.hold(true);
    const rested = await Promise.all(d.builder.running.map((id) => d.builder.pause(id, "held")));
    // One that cannot be paused is let finish; nothing comes after it.
    if (rested.includes(false)) console.error("a change that is being made could not be paused");
    return;
  }
  d.line.hold(null);
  // In reverse, as each is put before the others.
  for (const c of d.builds.list()) if (c.state === "paused" && c.held === true) d.builder.ask(c, true);
  d.builder.goOn();
  d.builder.next();
  // Also the ones whose time came meanwhile.
  d.standing.tick();
  d.keeper.hold(false);
  d.recordings?.next();
}

const say = (d: WorkDeps, status = 200): WorkReply => ({ status, body: { held: d.line.held, items: workList(d) } });

/** Answers a request about all work, or null when the address is not one of these. */
export async function workRoute(d: WorkDeps, method: string, path: string, body: (keys: string[]) => Promise<Record<string, unknown> | string>): Promise<WorkReply | null> {
  if (path === "/api/work" && method === "GET") return say(d);
  if (method !== "POST") return null;

  if (path === "/api/work/hold") {
    const b = await body(["held"]);
    if (typeof b === "string") return no(b);
    if (typeof b.held !== "boolean") return no("held must be yes or no");
    await holdAll(d, b.held);
    return say(d);
  }

  if (path === "/api/work/move") {
    const b = await body(["key", "before"]);
    if (typeof b === "string") return no(b);
    if (!isKey(b.key) || (b.before !== null && !isKey(b.before))) return no("say what to move, and before what");
    return d.line.move(b.key, b.before) ? say(d) : no("It is not waiting any more.", 409);
  }

  if (path !== "/api/work/do") return null;
  const b = await body(["key", "what", "words"]);
  if (typeof b === "string") return no(b);
  if (!isKey(b.key) || !isDo(b.what)) return no("say which, and what to do with it");
  const { key, what } = b;
  const it = workList(d).find((i) => i.key === key);
  if (it === undefined) return no(GONE, 404);
  // Pressed on a list that was read a moment ago: what no longer fits is not done to something else.
  if (!it.can.includes(what)) return no("It has moved on since. Look again.", 409);
  const id = key.slice(key.indexOf(":") + 1);
  const passed = async (r: Promise<WorkReply | null>): Promise<WorkReply> => { const a = await r; return a === null ? no(GONE, 404) : a.status >= 400 ? a : say(d); };
  switch (it.kind) {
    case "change": {
      if (what === "away" && ["in", "branch"].includes(d.builds.get(id)!.state)) { d.line.away(key); return say(d); }
      return passed(d.building(`/api/building/${id}/${what === "away" ? "throw-away" : what}`, what === "more" ? { words: b.words } : {}));
    }
    case "standing": return what === "change" ? no("That is done on its own page.") : passed(d.standingDo(`/api/standing/${id}/${what === "now" ? "run" : what === "go" ? "resume" : what}`));
    case "compare": if (what === "stop") d.compares.stop(id); else d.line.away(key); return say(d);
    case "chat": d.chat.running.get(id)?.stop(); return say(d);
    case "notes": d.keeper.halt(); return say(d);
    case "recording": if (what === "stop") d.recordings?.stopWriting(id); else d.recordings?.seen(id); return say(d);
    case "schedule": if (what === "end") d.schedules.end(Number(id)); else d.schedules.pause(Number(id), what === "pause"); return say(d);
    case "job": {
      const job = d.jobs.get(id)!;
      if (what === "away" && ["passed", "failed", "stopped"].includes(job.status)) { d.line.away(key); return say(d); }
      // Nobody can ask that computer. A job there ends by itself when its time is up, and what it wrote is not taken in here.
      if (what === "away") { d.jobs.finish(id, "stopped", "Its computer did not answer, so it was let go."); return say(d); }
      if (job.status === "queued") d.jobs.finish(id, "stopped", null); else d.jobs.stopping(id);
      return say(d);
    }
  }
}
