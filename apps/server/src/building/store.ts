// The changes to the owner's code, and which code belongs to which project, kept in files beside the record and never in it: a
// change can be large, and is of use only until it is put in or thrown away. What came of it is a line in the record.
import { randomUUID } from "node:crypto";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { readChecks, readFiles, readResults } from "../../../../packages/shared/src/change-rules.ts";
import type { ChangedFile, CheckResult } from "../../../../packages/shared/src/change-rules.ts";
import type { Diff } from "../../../../packages/shared/src/line-diff.ts";
import { readPrivate, writePrivate } from "../ais/store.ts";
import { isBranch, readRepo } from "./adapters/code-host.ts";
import type { Tried } from "./adapters/code-host.ts";
import type { PageView } from "./page.ts";

export interface CodeOf { repo: string; branch: string; private: boolean; /** The owner's own checks; null for the ones the project names itself. */ checks: string[] | null }

export type ChangeState = "waiting" | "working" | "paused" | "ready" | "nothing" | "failed" | "stopped" | "in" | "branch" | "thrown-away";
export interface Change {
  id: string; projectId: number; title: string; ask: string; earlier: { id: string; ask: string } | null;
  repo: string; branch: string; commit: string | null; ai: string; aiName: string; model: string | null;
  state: ChangeState; step: string; round: number; did: number; startedAt: string; endedAt: string | null;
  files: (ChangedFile & { mode: "100644" | "100755" })[]; diff: Diff | null; checks: CheckResult[]; words: string;
  /** Why it may not be put in. */
  problems: string[];
  /** New files that were left out of it, because the project leaves such names out. */
  left: string[];
  /** About as many questions as this took of the plan. */
  took?: number;
  /** How many of its pages can be looked at. */
  pages?: number;
  /** Why it failed or stopped short. */
  problem: string | null;
  url: string | null; seen: boolean;
  /** All that was tried to be put in, when it is not known whether it got there. One of them may still arrive. */
  tried?: Tried[];
  /** It was paused once: what was done before that is in `files`, and it goes on from there. */
  begun?: boolean;
  /** The part that builds ended under it once, and it was made anew by itself. That is not done twice: it may be the cause. */
  lost?: boolean;
  /** Paused with everything else, so it goes on when everything does. */
  held?: boolean;
  /** A big job: where it runs out of time or reaches its plan's limit, it goes on by itself. */
  long?: boolean;
  /** When it does, as it is paused until then. */
  onAt?: string;
  /** How often it went on by itself since the owner last said go, and what that took, in tokens' worth. */
  turns?: number; spent?: number;
  /** The code was changed there since, so it can go on a branch and no longer straight in. */
  behind?: boolean;
}

const KEEP = 40;
const MAX_FILE = 32 * 1024 * 1024;
const ID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/;
const STATES = new Set<string>(["waiting", "working", "paused", "ready", "nothing", "failed", "stopped", "in", "branch", "thrown-away"]);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const RESTARTED = "AGNTI was started again while this was being made. Carry on, and it goes on from what was kept.";

export class BuildStore {
  private readonly dir: string;
  private readonly changes = new Map<string, Change>();
  private code: Record<string, CodeOf> = {};
  /** True when the list of projects' code is there and cannot be read. Nothing is written over it until it is mended. */
  readonly damaged: boolean;

  constructor(dataDir: string) {
    this.dir = join(dataDir, "building");
    let damaged = false;
    try {
      const raw: unknown = JSON.parse(readPrivate(join(this.dir, "code.json"), 1024 * 1024));
      for (const [id, v] of Object.entries(isObj(raw) ? raw : {})) {
        const checks = isObj(v) && v.checks !== null ? readChecks(v.checks) : null;
        if (!/^[1-9]\d{0,14}$/.test(id) || !isObj(v) || readRepo(v.repo) !== v.repo || !isBranch(v.branch) || typeof checks === "string") { damaged = true; continue; }
        this.code[id] = { repo: v.repo as string, branch: v.branch, private: v.private !== false, checks };
      }
      if (!isObj(raw)) damaged = true;
    } catch (e) { damaged = (e as { code?: string }).code !== "ENOENT"; }
    this.damaged = damaged;
    let names: string[] = [];
    try { names = readdirSync(this.dir); } catch { /* nothing was built yet */ }
    for (const name of names) {
      if (name.endsWith(".part")) { rmSync(join(this.dir, name), { force: true }); continue; }
      const id = name.replace(/\.json$/, "");
      if (!ID.test(id)) continue;
      try {
        const c = JSON.parse(readPrivate(join(this.dir, name), MAX_FILE)) as Change;
        if (c.id !== id || !STATES.has(c.state) || !Array.isArray(c.files) || readFiles(c.files.map(({ path, change, text }) => ({ path, change, text }))) === null || readResults(c.checks) === null) continue;
        if (!Array.isArray(c.left)) c.left = [];
        if (c.state === "working") { c.state = "paused"; c.problem = RESTARTED; c.endedAt = c.startedAt; }
        this.changes.set(id, c);
      } catch { /* one that cannot be read is left where it is and not shown */ }
    }
  }

  codeOf(projectId: number): CodeOf | null { const c = this.code[String(projectId)]; return c === undefined ? null : structuredClone(c); }
  allCode(): [number, CodeOf][] { return Object.entries(this.code).map(([id, c]) => [Number(id), structuredClone(c)]); }
  setCode(projectId: number, code: CodeOf | null): void {
    if (this.damaged) throw new Error("the list of projects' code cannot be read, so nothing was changed");
    const next = { ...this.code };
    if (code === null) delete next[String(projectId)]; else next[String(projectId)] = code;
    writePrivate(join(this.dir, "code.json"), `${JSON.stringify(next, null, 1)}\n`);
    this.code = next;
  }

  private get keyFile(): string { return join(this.dir, "host.key"); }
  key(): string | null { try { return readPrivate(this.keyFile, 4096).trim() || null; } catch { return null; } }
  setKey(key: string | null): void { if (key === null) rmSync(this.keyFile, { force: true }); else writePrivate(this.keyFile, `${key}\n`); }

  list(): Change[] { return [...this.changes.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt)); }
  get(id: string): Change | null { return this.changes.get(id) ?? null; }
  add(c: Omit<Change, "id">): Change {
    const made = { id: randomUUID(), ...c };
    this.keep(made);
    // The oldest that are over with go first. One that waits for the owner stays.
    for (const old of this.list().filter((x) => !["ready", "working", "waiting", "paused"].includes(x.state)).slice(KEEP)) { this.changes.delete(old.id); rmSync(join(this.dir, `${old.id}.json`), { force: true }); this.dropPages(old.id); }
    return made;
  }
  /** Its pages as they were and as they would be, in a file of their own: they are large, and read only when they are looked at. */
  keepPages(id: string, pages: readonly PageView[]): void { writePrivate(this.pagesFile(id), JSON.stringify(pages)); }
  pages(id: string): PageView[] | null {
    try { const v: unknown = JSON.parse(readPrivate(this.pagesFile(id), MAX_FILE)); return Array.isArray(v) ? v as PageView[] : null; } catch { return null; }
  }
  dropPages(id: string): void { rmSync(this.pagesFile(id), { force: true }); }
  private pagesFile(id: string): string { return join(this.dir, `${id}.pages`); }
  /** Keeps it as it now is. */
  keep(c: Change): void { this.changes.set(c.id, c); writePrivate(join(this.dir, `${c.id}.json`), JSON.stringify(c)); }
}
