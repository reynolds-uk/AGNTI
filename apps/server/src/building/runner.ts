// Has a change made, one at a time, by the AI the owner chose for it. The part that runs the AI is given the code and the owner's
// words and none of the notes. What comes back is looked at here again, against the code as this side fetched it.
import { MAX_CHANGE_CHARS, brokenBy, changeProblems, readFiles, readResults } from "../../../../packages/shared/src/change-rules.ts";
import type { ChangedFile } from "../../../../packages/shared/src/change-rules.ts";
import { diffOf } from "../../../../packages/shared/src/line-diff.ts";
import type { Diff } from "../../../../packages/shared/src/line-diff.ts";
import { DoorError } from "../ais/door-client.ts";
import type { DoorClient } from "../ais/door-client.ts";
import { failureWords } from "../ais/words.ts";
import { questions } from "../ais/use.ts";
import type { UseBook } from "../ais/use.ts";
import { worth } from "../../../../packages/shared/src/ai-use.ts";
import { HostError, hostWords } from "./adapters/code-host.ts";
import type { CodeHost } from "./adapters/code-host.ts";
import { packedFiles } from "./packed.ts";
import { pagesOf } from "./page.ts";
import type { BuildStore, Change } from "./store.ts";

export interface BuildDeps { use?: UseBook; builds: BuildStore; host: CodeHost; door: DoorClient; now: () => string; tell: (went: "ready" | "failed", change: Change) => void }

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
export function readBack(value: unknown, code: Buffer): Pick<Change, "files" | "diff" | "checks" | "words" | "problems" | "left"> & { short: string | null } {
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
    files: kept, checks, words: v.words.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "").slice(0, 4_000), problems: [...new Set(problems)].slice(0, 20), short: typeof v.short === "string" ? v.short : null,
    left: (Array.isArray(v.left) ? v.left : []).filter((p): p is string => typeof p === "string").slice(0, 20).map((p) => p.replace(/[\p{Cc}\p{Cf}]/gu, "").slice(0, 200)),
    diff: kept.reduce((n, f) => n + (f.text?.length ?? 0), 0) > MAX_CHANGE_CHARS ? null : shown(kept.map((f) => ({ path: f.path, before: before(f.path), after: f.text })), (p) => was.get(p)?.text === null),
  };
}

export class BuildRunner {
  private readonly d: BuildDeps;
  private now: { id: string; control: AbortController; done: Promise<void> } | null = null;
  private ending = false;
  constructor(d: BuildDeps) { this.d = d; }

  get running(): string | null { return this.now?.id ?? null; }
  start(change: Change, tool: string): boolean {
    if (this.now !== null || this.ending) return false;
    const control = new AbortController();
    const done = this.run(change, tool, control.signal).catch(() => { console.error("a change to a project's code"); }).finally(() => { this.now = null; });
    this.now = { id: change.id, control, done };
    return true;
  }
  halt(id: string): void { if (this.now?.id === id) this.now.control.abort(); }
  stop(): void { this.ending = true; this.now?.control.abort(); }
  async settled(): Promise<void> { await this.now?.done; }

  private async run(c: Change, tool: string, signal: AbortSignal): Promise<void> {
    const { builds, host, door, now } = this.d;
    let took = 0, went = true;
    const end = (more: Partial<Change>): void => { Object.assign(c, more, { endedAt: now(), step: "", ...(took > 0 ? { took: questions(took) } : {}) }); builds.keep(c); };
    try {
      const from = c.earlier === null ? null : builds.get(c.earlier.id);
      // Going on from an earlier change starts at the code that one was made on.
      c.commit = from?.commit ?? await host.head(c.repo, c.branch);
      // A key that may only read is found out now, and not after the work.
      await host.mayWrite(c.repo);
      const code = await host.code(c.repo, c.commit);
      if (signal.aborted) throw new DoorError("stopped");
      const start = (from?.files ?? []).map(({ path, change, text }) => ({ path, change, text }));
      let result: unknown;
      for await (const e of door.build({ tool, model: c.model, ask: c.ask, earlier: c.earlier?.ask ?? null, code: code.toString("base64"), start, checks: builds.codeOf(c.projectId)?.checks ?? null }, signal)) {
        // Shown while it works, and not worth writing down each time.
        if (e.kind === "step") { c.step = e.step; c.round = e.round; } else if (e.kind === "did") c.did += 1; else if (e.kind === "took") took += worth(e.took); else result = e.result;
      }
      const { short, ...got } = readBack(result, code);
      if (got.files.length === 0 && got.problems.length > 0) {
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
      if (signal.aborted) { end({ state: "stopped", problem: this.ending ? "AGNTI was stopped while this was being made. Ask for it again." : null }); return; }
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
