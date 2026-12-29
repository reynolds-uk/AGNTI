// Changes to a project's code: what the server says of them, and the words on the screens. Pure functions.
import type { DiffFile, ParsedDiff } from "./change-review-model.ts";

export type ChangeState = "working" | "ready" | "nothing" | "failed" | "stopped" | "in" | "branch" | "thrown-away";
export interface ChangeRow {
  id: string; title: string; project: { id: number; name: string } | null; repo: string; state: ChangeState; step: string; round: number; did: number; aiName: string;
  startedAt: string; endedAt: string | null; problem: string | null; sound: boolean | null; files: number; seen: boolean;
}
export interface ChangeCheck { name: string; passed: boolean; before: boolean | null; timedOut: boolean; output: string }
export interface WholeChange extends ChangeRow {
  ask: string; earlier: { id: string; ask: string; there: boolean } | null; branch: string; checks: ChangeCheck[]; words: string; problems: string[]; left: string[]; diff: ParsedDiff | null; url: string | null;
}
export interface Builder { id: string; name: string; company: string; model: string | null; why: string | null }
export interface ProjectCode { project: { id: number; name: string }; repo: string; branch: string; private: boolean; checks: string[] | null }
export interface BuildingView {
  changes: ChangeRow[]; ais: Builder[]; chat: string; tools: "open" | "closed" | "not-set-up"; running: string | null; code: ProjectCode[];
  host: { name: string; hasKey: boolean; keyPage: string; steps: string[] }; made: string | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const whole = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : []);
const web = (v: unknown): string | null => { const t = text(v); return t !== null && t.startsWith("https://") ? t : null; };
const STATES: readonly string[] = ["working", "ready", "nothing", "failed", "stopped", "in", "branch", "thrown-away"];
const named = (v: unknown): { id: number; name: string } | null => (isObj(v) && whole(v.id) > 0 && text(v.name) !== null ? { id: whole(v.id), name: String(v.name) } : null);

function row(v: unknown): ChangeRow | null {
  if (!isObj(v)) return null;
  const id = text(v.id), title = text(v.title);
  if (id === null || title === null || !STATES.includes(String(v.state))) return null;
  return {
    id, title, project: named(v.project), repo: text(v.repo) ?? "", state: v.state as ChangeState, step: text(v.step) ?? "", round: whole(v.round), did: whole(v.did), aiName: text(v.aiName) ?? "The AI",
    startedAt: text(v.startedAt) ?? "", endedAt: text(v.endedAt), problem: text(v.problem), sound: typeof v.sound === "boolean" ? v.sound : null, files: whole(v.files), seen: v.seen === true,
  };
}

function readDiff(v: unknown): ParsedDiff | null {
  if (!isObj(v) || !Array.isArray(v.files)) return null;
  const files = v.files.filter((f): f is Obj => isObj(f) && typeof f.path === "string" && Array.isArray(f.hunks) && f.hunks.every((h: unknown) => isObj(h) && Array.isArray(h.lines))) as unknown as DiffFile[];
  // One file that cannot be read would leave a part of the change unseen.
  return files.length === v.files.length ? { files, added: whole(v.added), removed: whole(v.removed), cut: v.cut === true } : null;
}

export function parseBuilding(v: unknown): BuildingView | null {
  if (!isObj(v) || !Array.isArray(v.changes) || !isObj(v.host)) return null;
  const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
  return {
    changes: v.changes.map(row).filter((c): c is ChangeRow => c !== null), chat: text(v.chat) ?? "", running: text(v.running), made: text(v.made),
    tools: v.tools === "open" || v.tools === "closed" ? v.tools : "not-set-up",
    ais: list(v.ais).flatMap((a) => (isObj(a) && text(a.id) && text(a.name) ? [{ id: String(a.id), name: String(a.name), company: text(a.company) ?? String(a.name), model: text(a.model), why: text(a.why) }] : [])),
    code: list(v.code).flatMap((c) => { const project = isObj(c) ? named(c.project) : null; return isObj(c) && project !== null && text(c.repo) ? [{ project, repo: String(c.repo), branch: text(c.branch) ?? "main", private: c.private !== false, checks: Array.isArray(c.checks) ? strings(c.checks) : null }] : []; }),
    host: { name: text(v.host.name) ?? "", hasKey: v.host.hasKey === true, keyPage: web(v.host.keyPage) ?? "", steps: strings(v.host.steps) },
  };
}

export function parseChange(v: unknown): WholeChange | null {
  if (!isObj(v) || !isObj(v.change)) return null;
  const c = v.change, r = row(c);
  if (r === null) return null;
  const earlier = isObj(c.earlier) && text(c.earlier.id) ? { id: String(c.earlier.id), ask: text(c.earlier.ask) ?? "", there: c.earlier.there === true } : null;
  const checks = (Array.isArray(c.checks) ? c.checks : []).flatMap((k) => (isObj(k) && text(k.name) ? [{ name: String(k.name), passed: k.passed === true, before: typeof k.before === "boolean" ? k.before : null, timedOut: k.timedOut === true, output: text(k.output) ?? "" }] : []));
  return { ...r, ask: text(c.ask) ?? "", earlier, branch: text(c.branch) ?? "main", checks, words: text(c.words) ?? "", problems: strings(c.problems), left: strings(c.left), diff: readDiff(c.diff), url: web(c.url) };
}

export const readBuildLink = (address: string): string | null => /^\/build\/([0-9a-f-]{36})$/.exec(address)?.[1] ?? null;

export const BUILDING_TITLE = "Building";
export const BUILDING_NEW = "New change";
export const BUILDING_CODE = "Your code";
export const BUILDING_OFFER = "Say what should change in one of your own products. An AI makes the change on a copy, your own checks run on it, and nothing is put in until you say so.";

/** What is happening now, while it works. */
export function stepWords(c: Pick<ChangeRow, "step" | "round" | "aiName" | "did">): string {
  const again = c.round > 1 ? `, try ${c.round} of 3` : "";
  switch (c.step) {
    case "packages": return "Fetching the packages your project needs";
    case "before": return "Running your checks on the code as it is";
    case "build": return c.round > 1 ? `${c.aiName} is putting right what the checks found${again}` : `${c.aiName} is changing the code`;
    case "checks": return `Running your checks on the change${again}`;
    default: return "Fetching the code";
  }
}

export function rowWords(c: ChangeRow): { words: string; bad: boolean } {
  switch (c.state) {
    case "working": return { words: `${stepWords(c)}.`, bad: false };
    case "ready": return c.sound === false ? { words: "Look at this one with care: something is not right yet.", bad: true } : { words: "Ready for you to look at.", bad: false };
    case "nothing": return { words: "Nothing needed changing.", bad: false };
    case "failed": return { words: (c.problem ?? "It did not work.").split("\n")[0]!, bad: true };
    case "stopped": return { words: c.problem ?? "You stopped it.", bad: false };
    case "in": return { words: "In your code.", bad: false };
    case "branch": return { words: "On a branch of its own.", bad: false };
    default: return { words: "Thrown away.", bad: false };
  }
}

/** Broken by the change, as far as anyone can tell. */
export const broke = (k: ChangeCheck): boolean => !k.passed && k.before !== false;

/** One sentence on the checks, which is what a person who does not read code goes by. */
export function checksWords(checks: readonly ChangeCheck[]): { words: string; bad: boolean } {
  if (checks.length === 0) return { words: "No checks ran on this change, so nothing has tried it out.", bad: true };
  const broken = checks.filter(broke).length, old = checks.filter((k) => !k.passed && k.before === false).length;
  if (broken > 0) return { words: broken === 1 ? "One of your checks fails with this change." : `${broken} of your checks fail with this change.`, bad: true };
  if (old === checks.length) return { words: `${old === 1 ? "Your check fails" : "All of your checks fail"} with this change, and failed before it too, so nothing has tried it out.`, bad: true };
  if (old > 0) return { words: `${old === 1 ? "One of your checks fails" : `${old} of your checks fail`}, and failed before this change too.`, bad: false };
  return { words: checks.length === 1 ? "Your check passes." : checks.length === 2 ? "Both of your checks pass." : `All ${checks.length} of your checks pass.`, bad: false };
}

export function checkWords(k: ChangeCheck): string {
  if (k.passed) return "Passes";
  return `${k.timedOut ? "Did not end in time" : "Fails"}${k.before === false ? ", as it did before" : ""}`;
}

/** The AI that will build unless another is picked: Chat's, or the first that can. */
export function builderFor(view: Pick<BuildingView, "ais" | "chat">, picked: string): Builder | null {
  const can = view.ais.filter((a) => a.why === null);
  return can.find((a) => a.id === picked) ?? can.find((a) => a.id === view.chat) ?? can[0] ?? null;
}

/** Why nothing can be built yet, or null. */
export function noBuilderWords(view: Pick<BuildingView, "ais" | "tools">): string | null {
  if (view.ais.some((a) => a.why === null)) return null;
  if (view.tools !== "open") return "Building needs an AI from a plan you pay for, and the part of AGNTI that runs those is not running. Look under Your AIs.";
  if (view.ais.length === 0) return "Building needs an AI from a plan you pay for. Connect one under Your AIs.";
  return view.ais.map((a) => `${a.name}: ${a.why}`).join(" ");
}

export const sentWords = (a: Builder): string => `${a.company} is sent this project's code and your words, and none of your notes.`;
export const checksToText = (checks: string[] | null): string => (checks ?? []).join("\n");
export const textToChecks = (typed: string): string[] | null => { const list = typed.split("\n").map((l) => l.trim()).filter((l) => l !== ""); return list.length === 0 ? null : list; };
