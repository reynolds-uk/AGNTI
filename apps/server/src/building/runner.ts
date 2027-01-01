// Has changes made by the AIs the owner chose for them: a few side by side, and never two in the same project. The part that runs the AI is given the code and the owner's
// words and none of the notes. What comes back is looked at here again, against the code as this side fetched it.
import { totalmem } from "node:os";
import { MAX_CHANGE_CHARS, brokenBy, changeProblems, readFiles, readResults } from "../../../../packages/shared/src/change-rules.ts";
import type { ChangedFile } from "../../../../packages/shared/src/change-rules.ts";
import { diffOf } from "../../../../packages/shared/src/line-diff.ts";
import type { Diff } from "../../../../packages/shared/src/line-diff.ts";
import { DoorError } from "../ais/door-client.ts";
import type { DoorClient } from "../ais/door-client.ts";
import { failureWords } from "../ais/words.ts";
import { atWhen, questions } from "../ais/use.ts";
import type { UseBook } from "../ais/use.ts";
import { LONG_MOST, LONG_TURNS, worth } from "../../../../packages/shared/src/ai-use.ts";
import { HostError, hostWords } from "./adapters/code-host.ts";
import type { CodeHost } from "./adapters/code-host.ts";
import { packedFiles } from "./packed.ts";
import { pagesOf } from "./page.ts";
import type { BuildStore, Change } from "./store.ts";
import { PAUSED } from "../../../../packages/engines/src/ai-door/build.ts";
import type { WorkLine } from "../work/line.ts";
import { TOOL_PREFIX } from "../ais/answerer.ts";

export interface BuildDeps { use?: UseBook; builds: BuildStore; host: CodeHost; door: DoorClient; now: () => string; tell: (went: "ready" | "failed", change: Change) => void; line: WorkLine; /** Why this AI may not make it now, in words, or null. Looked at right before each start, as a plan may have ended since it was asked for. */ may: (change: Change) => Promise<May>; /** How many are made side by side. */ most?: number }
/** `away` when nobody can say just now: it is looked at again in a while. */
export type May = { ok: true } | { ok: false; words: string; away: boolean };
const SOON_MS = 5_000;
const LATER_MS = 60_000;
/** One whose plan opens later than this waits for the owner. */
const LONGEST_WAIT = 24 * 3_600_000;
/** How long a big job waits when its AI's company has trouble. */
const TROUBLE_MS = 10 * 60_000;

const WORDS: Record<string, (said: string | null) => string> = {
  packages: (s) => `The packages this project needs could not be fetched, so nothing was changed. It may be the connection: ask again in a few minutes. If it says the same again, somebody who knows the project has to look at it.${s === null ? "" : ` This is what was said:\n\n${s}`}`,
  "no-package-program": (s) => `This project fetches its packages with ${s ?? "a program"}, which is not on the computer AGNTI runs on. ${s === "pnpm" || s === "yarn" ? `Open Terminal there, type npm install -g ${s} and press Return. Then ask again.` : "Put it there, and ask again."}`,
  "new-yarn": () => "This project fetches its packages with a newer Yarn (version 2 or later), which AGNTI cannot do safely yet. Nothing was changed. Try another of your projects.",
  bun: () => "This project fetches its packages with Bun, which AGNTI cannot do safely yet. Nothing was changed. Try another of your projects.",
  "code-unreadable": () => "The project's code could not be unpacked, or is too large.",
  "too-many-files": () => "This project has too many files to work on from here.",
  "no-room": () => "There is not enough room on the disk to work on this project.",
  "cannot-build": () => "This AI cannot build from here.",
  busy: () => "Another change is being made. Try again when it is done.",
};
const failed = (e: unknown, name: string, repo: string): string => {
  if (e instanceof HostError) return hostWords(e, repo);
  if (e instanceof DoorError) return WORDS[e.why]?.(e.said) ?? failureWords(e, name);
  return "Something went wrong in AGNTI itself, and the change was not made.";
};

/** A picture or the like has no lines to show. That it goes is said all the same. */
function shown(files: { path: string; before: string | null; after: string | null }[], notText: (path: string) => boolean): Diff {
  const diff = diffOf(files);
  return { ...diff, files: diff.files.map((f, i) => (notText(f.path) ? { ...f, binary: true, change: files[i]!.after === null ? "deleted" as const : "changed" as const } : f)) };
}

/** What came back, against the code as it was. Throws when it is not a change at all. */
export function readBack(value: unknown, code: Buffer): Pick<Change, "files" | "diff" | "checks" | "words" | "problems" | "left"> & { short: string | null; because: string | null } {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const files = readFiles(v.files), checks = readResults(v.checks);
  if (files === null || checks === null || typeof v.words !== "string" || !Array.isArray(v.problems)) throw new DoorError("failed");
  const names = new Set(files.map((f) => f.path));
  const all: string[] = [];
  const was = packedFiles(code, (p) => { all.push(p); return names.has(p); });
  const before = (path: string): string | null => was.get(path)?.text ?? null;
  const kept = files.flatMap((f: ChangedFile) => {
    const old = was.get(f.path);
    // Said again from what is known here: whether a file is new is not for the other side to say.
    const change = f.text === null ? "deleted" as const : old === undefined ? "added" as const : "changed" as const;
    if ((change === "deleted" && old === undefined) || (old !== undefined && old.text !== null && old.text === f.text)) return [];
    return [{ path: f.path, change, text: f.text, mode: old?.mode ?? "100644" as const }];
  });
  const problems = [...changeProblems(kept, before, all), ...kept.filter((f) => was.get(f.path)?.text === null).map((f) => `${f.path}: it was not a text file before.`), ...v.problems.filter((p): p is string => typeof p === "string").map((p) => p.slice(0, 2_000))];
  return {
    files: kept, checks, words: v.words.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "").slice(0, 4_000), problems: [...new Set(problems)].slice(0, 20), short: typeof v.short === "string" ? v.short : null, because: typeof v.because === "string" ? v.because.slice(0, 1_500) : null,
    left: (Array.isArray(v.left) ? v.left : []).filter((p): p is string => typeof p === "string").slice(0, 20).map((p) => p.replace(/[\p{Cc}\p{Cf}]/gu, "").slice(0, 200)),
    diff: kept.reduce((n, f) => n + (f.text?.length ?? 0), 0) > MAX_CHANGE_CHARS ? null : shown(kept.map((f) => ({ path: f.path, before: before(f.path), after: f.text })), (p) => was.get(p)?.text === null),
  };
}

interface Now { id: string; repo: string; control: AbortController; done: Promise<void>; /** The owner wants it to rest, and whether it goes on by itself after that. */ rest: null | "pause" | "held" | "go-on" | "resume"; /** The owner stopped it. That stands, also when AGNTI stops right after. */ halted?: boolean }

/** Each one fetches packages and runs a project's own checks, so a small computer does fewer at once. */
export const mostAtOnce = (memory: number): number => (memory >= 15 * 1024 ** 3 ? 3 : memory >= 7 * 1024 ** 3 ? 2 : 1);

export class BuildRunner {
  private readonly d: BuildDeps;
  private readonly most: number;
  private readonly now = new Map<string, Now>();
  private ending = false;
  /** Nothing is begun before this is over: the part that builds was away or still clearing up. */
  private wait: ReturnType<typeof setTimeout> | null = null;
  private tries = 0;
  constructor(d: BuildDeps) { this.d = d; this.most = d.most ?? mostAtOnce(totalmem()); }

  get running(): readonly string[] { return [...this.now.keys()]; }
  /** Whether it is coming to rest. */
  resting(id: string): boolean { return (this.now.get(id)?.rest ?? null) !== null; }

  /** Puts a change in the line, and starts it when nothing is before it. False when the line is full. */
  ask(change: Change, first = false): boolean {
    if (!this.d.line.add(`change:${change.id}`, first)) return false;
    const { onAt: _, ...now } = change;
    this.d.builds.keep({ ...now, state: "waiting", step: "", endedAt: null, problem: null, held: false });
    this.next();
    return true;
  }

  /** Those that wait, in their order, while there is room and not everything is paused. One whose project is being changed waits for that, and lets the next one by. */
  next(): void {
    const { line, builds } = this.d;
    if (this.wait !== null || this.ending) return;
    const now = Date.parse(this.d.now());
    if (line.held === null) for (const c of builds.list()) {
      if (c.state !== "paused" || c.onAt === undefined || Date.parse(c.onAt) > now) continue;
      // Nobody pressed for it, so what the owner keeps of the plan is looked at now, whatever it was cut off by.
      const plan = this.d.use?.plan({ id: c.ai, name: c.aiName }) ?? null;
      if (plan !== null && !plan.ok) { builds.keep({ ...c, onAt: new Date(now + Math.max(plan.waitMs, TROUBLE_MS)).toISOString() }); continue; }
      if (line.add(`change:${c.id}`)) { const { onAt: _, ...rest } = c; builds.keep({ ...rest, state: "waiting", endedAt: null, problem: null, held: false }); }
    }
    for (const key of [...line.waiting]) {
      if (this.now.size >= this.most || line.held !== null) return;
      if (!key.startsWith("change:")) continue;
      const change = builds.get(key.slice("change:".length));
      if (change?.state === "waiting" && this.inProject(change.repo)) continue;
      line.drop(key);
      if (change?.state === "waiting") this.start(change);
    }
  }

  /** Whether another change to the same project is being made. */
  inProject(repo: string): boolean { return [...this.now.values()].some((n) => n.repo.toLowerCase() === repo.toLowerCase()); }

  /** AGNTI has started: what waited before goes on, also when its place in the line was lost. */
  wake(): void {
    for (const c of this.d.builds.list().reverse()) if (c.state === "waiting") this.d.line.add(`change:${c.id}`);
    this.next();
  }

  private start(change: Change): void {
    const control = new AbortController();
    Object.assign(change, { state: "working", step: "unpack", round: 0, did: 0, startedAt: this.d.now(), endedAt: null, problem: null, problems: [], seen: false });
    this.d.builds.keep(change);
    const now: Now = { id: change.id, repo: change.repo, control, rest: null, done: Promise.resolve() };
    this.now.set(change.id, now);
    now.done = this.run(change, change.ai.slice(TOOL_PREFIX.length), now).catch(() => { console.error("a change to a project's code"); }).finally(() => {
      this.now.delete(change.id);
      // A full disk may keep the line from being written. That is no reason for AGNTI to end; it is tried again each minute.
      try { this.next(); } catch (e) { console.error("the next change could not be begun:", e instanceof Error ? e.message : "not known why"); }
    });
  }

  /** Whether a big job goes on by itself after it was cut off, and when; or in words why it waits for the owner. */
  private goesOn(c: Change, cut: DoorError, further: boolean): { at: number } | { words: string } | null {
    if (c.long !== true || !["limit", "timeout", "too-much", "trouble"].includes(cut.why)) return null;
    const now = Date.parse(this.d.now());
    if ((c.turns ?? 0) >= LONG_TURNS || questions(c.spent ?? 0) >= LONG_MOST) return { words: `It has gone on by itself for as long as it may, and took about as much as ${questions(c.spent ?? 0)} questions in all. Look at what is there, and carry on if you want more.` };
    // Asked again and again for nothing, it would use up a plan.
    if (cut.why !== "limit" && cut.why !== "trouble" && !further) return { words: "It got no further this time, so it does not go on by itself. Say more about what you want, or ask for a smaller part." };
    const plan = cut.why === "limit" ? null : this.d.use?.plan({ id: c.ai, name: c.aiName }) ?? null;
    const at = cut.why === "trouble" ? now + TROUBLE_MS : cut.why === "limit" ? Date.parse(this.d.use?.rest(c.ai)?.until ?? "") || now + 3_600_000 : now + (plan === null || plan.ok ? 0 : plan.waitMs);
    return at - now > LONGEST_WAIT ? { words: "It goes on when you say so." } : { at };
  }

  /** Puts one back at the front that could not be begun just now, and waits a little longer each time. */
  private later(c: Change, words: string, ms: number): void {
    this.d.builds.keep({ ...c, state: "waiting", step: "", endedAt: null, problem: words });
    this.d.line.add(`change:${c.id}`, true);
    if (this.wait !== null) return;
    this.wait = setTimeout(() => { this.wait = null; try { this.next(); } catch { /* said there, and tried again each minute */ } }, Math.min(LATER_MS, ms * 2 ** Math.min(this.tries, 6)));
    this.wait.unref();
    this.tries += 1;
  }

  /** Everything goes on again: one that is still coming to rest does too. */
  goOn(): void { for (const n of this.now.values()) if (n.rest === "held") n.rest = "resume"; }

  /** Has it rest, with what is done kept. False when that cannot be asked. */
  async pause(id: string, then: "pause" | "held" | "go-on" | "resume" = "pause"): Promise<boolean> {
    const now = this.now.get(id);
    if (now === undefined) return false;
    // It is coming to rest already, for a reason that stands.
    if (now.rest !== null) return then !== "go-on";
    now.rest = then;
    // Asked again when the part that builds has begun, in case this came before it.
    if (await this.d.door.pauseBuild(id)) return true;
    now.rest = null;
    return false;
  }

  halt(id: string): void { const now = this.now.get(id); if (now !== undefined) { now.rest = null; now.halted = true; now.control.abort(); } }
  /** AGNTI is stopping, as it does for an update: what is done is kept, where there is time for it, and it goes on from there by itself after. */
  stop(): void {
    this.ending = true;
    if (this.wait !== null) clearTimeout(this.wait);
    for (const now of this.now.values()) {
      // One that is coming to rest already does so for a reason that stands.
      if (now.rest !== null || now.halted === true) continue;
      // "resume": one that is done just then is done, and is not asked for again.
      void this.pause(now.id, "resume").then((ok) => { if (!ok) now.control.abort(); });
    }
  }
  /** When one of them, or all of them, have ended. */
  async settled(id?: string): Promise<void> { await Promise.all((id === undefined ? [...this.now.values()] : [this.now.get(id)]).map((n) => n?.done)); }

  private async run(c: Change, tool: string, mine: Now): Promise<void> {
    const { signal } = mine.control;
    const { builds, host, door, now } = this.d;
    let took = 0, went = true;
    const spent = c.spent ?? 0, before = c.took ?? 0;
    const end = (more: Partial<Change>): void => { Object.assign(c, more, { endedAt: now(), step: "", ...(took > 0 ? { took: before + questions(took), spent: spent + took } : {}) }); builds.keep(c); };
    /** It rests now. What it goes on from is in it. */
    const rest = (more: Partial<Change>): void => {
      end({ ...more, words: "", state: "paused", held: mine.rest === "held", seen: true });
      if (mine.rest === "go-on" || mine.rest === "resume") { this.d.line.add(`change:${c.id}`, true); builds.keep({ ...c, state: "waiting", endedAt: null }); }
    };
    /** It was cut off: by its plan's limit, or by the time or the most one try may take. Nobody asked for that rest, so the owner is told, unless it goes on by itself. */
    const cutOff = (cut: DoorError, more: Partial<Change>, further: boolean, note: string | null): void => {
      if (took > 0) c.spent = spent + took;
      const on = this.goesOn(c, cut, further), at = on !== null && "at" in on ? on.at : null, nowMs = Date.parse(now());
      const words = [`${failureWords(cut, c.aiName, new Date(nowMs))}${(more.files ?? c.files).length > 0 ? " What it had done is kept." : ""}${at !== null && at > nowMs ? ` It goes on by itself ${atWhen(new Date(at), new Date(nowMs))}.` : ""}`, on !== null && "words" in on ? on.words : null, note].filter((x) => x !== null).join("\n\n");
      rest({ ...more, begun: true, problems: [], problem: words, ...(at === null ? {} : { turns: (c.turns ?? 0) + 1, onAt: new Date(at).toISOString() }) });
      if (at === null) { c.seen = false; builds.keep(c); this.d.tell("failed", c); }
    };
    try {
      const not = await this.d.may(c);
      if (signal.aborted) throw new DoorError("stopped");
      if (mine.rest !== null) { rest({}); return; }
      if (!not.ok && not.away) { this.later(c, not.words, SOON_MS); return; }
      if (!not.ok) { end({ state: "failed", problem: not.words }); this.d.tell("failed", c); return; }
      // One that goes on from another, or was paused, has its code and its files already. One from before AGNTI kept them so takes them now, or is not made: it would be put in without what it rests on.
      if (c.earlier !== null && c.commit === null) {
        const from = builds.get(c.earlier.id);
        if (from === null || from.commit === null || from.files.length === 0 || (from.state !== "ready" && from.state !== "branch")) { end({ state: "failed", problem: "The change that this one goes on from is gone, so it was not made. Ask for all of it in other words." }); this.d.tell("failed", c); return; }
        Object.assign(c, { commit: from.commit, files: structuredClone(from.files) });
      }
      c.commit ??= await host.head(c.repo, c.branch);
      // A key that may only read is found out now, and not after the work.
      await host.mayWrite(c.repo);
      const code = await host.code(c.repo, c.commit);
      if (signal.aborted) throw new DoorError("stopped");
      if (mine.rest !== null) { rest({}); return; }
      const start = c.files.map(({ path, change, text }) => ({ path, change, text }));
      let result: unknown;
      for await (const e of door.build({ id: c.id, tool, model: c.model, ask: c.ask, earlier: c.earlier?.ask ?? null, code: code.toString("base64"), start, checks: builds.codeOf(c.projectId)?.checks ?? null, ...(c.begun === true ? { begun: true } : {}) }, signal)) {
        this.tries = 0;
        // Shown while it works, and not worth writing down each time.
        if (e.kind === "step") { c.step = e.step; c.round = e.round; if (mine.rest !== null) void door.pauseBuild(c.id); } else if (e.kind === "did") c.did += 1; else if (e.kind === "took") took += worth(e.took); else result = e.result;
      }
      const { short, because, ...read } = readBack(result, code);
      // When none of it could be taken, what it began from is still there, and is what it would go on from.
      const nothing = read.files.length === 0 && read.problems.length > 0, got = nothing ? { ...read, files: c.files } : read;
      if (short === PAUSED || mine.rest === "go-on") {
        const { problems, ...kept } = got;
        // Its plan ended or it took too long: that is said, and the owner is told, as nobody asked for this rest.
        const [why = "", ...said] = (because ?? "").split("\n");
        const cut = because === null ? null : new DoorError(why, said.join("\n").trim() || null);
        if (cut?.why === "limit") this.d.use?.limit(c.ai, cut.said ?? "");
        const note = problems.length === 0 ? null : `Some of what it had done could not be kept:\n${problems.join("\n")}`;
        if (cut === null || mine.rest !== null) rest({ ...kept, begun: true, problems: [], problem: note });
        else cutOff(cut, kept, JSON.stringify(kept.files.map((f) => [f.path, f.text])) !== JSON.stringify(start.map((f) => [f.path, f.text])), note);
        return;
      }
      if (nothing) {
        end({ ...got, state: "failed", problem: `${c.aiName} made a change that may not be made from here, and nothing was kept.\n\n${got.problems.join("\n")}` });
        this.d.tell("failed", c);
        return;
      }
      if (got.files.length === 0) { end({ ...got, state: "nothing", problem: null }); this.d.tell("ready", c); return; }
      // To look at before it goes in. A page that can't be drawn is no reason to lose the change.
      let pages = 0;
      try { const drawn = pagesOf(code, got.files); pages = drawn.length; if (pages > 0) builds.keepPages(c.id, drawn); } catch { pages = 0; }
      end({ ...got, pages, state: "ready", problem: short === null ? null : `It stopped before it was finished with it. ${failureWords(new DoorError(short), c.aiName)}` });
      this.d.tell("ready", c);
    } catch (e) {
      went = false;
      if (e instanceof DoorError && e.why === "limit") this.d.use?.limit(c.ai, e.said ?? "");
      // Something is still being cleared up there, or that part is only just starting. Nothing was asked of an AI yet.
      if (!signal.aborted && e instanceof DoorError && c.did === 0 && took === 0 && (e.why === "busy" || e.why === "closed")) { if (mine.rest !== null) rest({}); else this.later(c, "Waits for the part of AGNTI that builds.", SOON_MS); return; }
      if (!signal.aborted && e instanceof DoorError && e.why === "lost" && (mine.rest !== null || c.lost !== true)) { if (mine.rest !== null) { rest({}); return; } c.lost = true; this.later(c, "Waits for the part of AGNTI that builds.", SOON_MS); return; }
      if (signal.aborted) { if (this.ending && mine.halted !== true) { mine.rest ??= "resume"; rest({}); } else end({ state: "stopped", problem: null }); return; }
      // A big job whose plan was used up, or whose company had trouble, before it had changed anything goes on as well.
      if (c.long === true && mine.rest === null && e instanceof DoorError && (e.why === "limit" || e.why === "trouble")) { cutOff(e, {}, true, null); return; }
      if (!(e instanceof HostError) && !(e instanceof DoorError)) console.error("a change to a project's code could not be made:", e instanceof Error ? e.name : "unknown");
      end({ state: "failed", problem: failed(e, c.aiName, c.repo) });
      this.d.tell("failed", c);
    } finally {
      // One that was never asked took nothing.
      if (took > 0 || c.did > 0) this.d.use?.add(c.ai, "building", took, !went && !signal.aborted);
    }
  }
}

/** Whether every check that worked before still does, and nothing is in the way. */
export const isSound = (c: Change): boolean => c.problems.length === 0 && c.problem === null && c.checks.every((k) => !brokenBy(k)) && (c.checks.length === 0 || c.checks.some((k) => k.passed));
