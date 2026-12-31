// Changes to a project's code: what the server says of them, and the words on the screens. Pure functions.
import { stepWords } from "../../../packages/shared/src/change-words.ts";
import { LONG_MOST } from "../../../packages/shared/src/ai-use.ts";
import { whenWords } from "./dates.ts";
import type { DiffFile, ParsedDiff } from "./change-review-model.ts";

export type ChangeState = "waiting" | "working" | "paused" | "ready" | "nothing" | "failed" | "stopped" | "in" | "branch" | "thrown-away";
export interface ChangeRow {
  id: string; title: string; project: { id: number; name: string } | null; repo: string; state: ChangeState; step: string; round: number; did: number; /** How long it has been at it. */ seconds: number; aiName: string;
  startedAt: string; endedAt: string | null; problem: string | null; sound: boolean | null; files: number; seen: boolean; /** It is coming to rest. */ resting: boolean; /** It goes on by itself after a limit. */ long: boolean; /** When it does. */ onAt: string | null;
}
export interface ChangeCheck { name: string; passed: boolean; before: boolean | null; timedOut: boolean; output: string }
export interface WholeChange extends ChangeRow {
  ask: string; earlier: { id: string; ask: string; there: boolean } | null; branch: string; checks: ChangeCheck[]; words: string; problems: string[]; left: string[]; diff: ParsedDiff | null; url: string | null; /** The code has moved on since, so it can't go straight in. */ behind: boolean; /** Nothing from here has reached this project's code yet. */ first: boolean; /** About as many questions as it took of the plan. */ took: number; /** How many of its pages can be looked at. */ pages: number;
}
/** A page of the project, whole in itself, as it was and as it would be. */
export interface PageView { path: string; before: string | null; after: string | null }
export interface Builder { id: string; name: string; company: string; model: string | null; why: string | null }
export interface ProjectCode { project: { id: number; name: string }; repo: string; branch: string; private: boolean; checks: string[] | null }
export interface BuildingView {
  changes: ChangeRow[]; ais: Builder[]; chat: string; tools: "open" | "closed" | "not-set-up"; code: ProjectCode[];
  host: { name: string; hasKey: boolean; keyPage: string; steps: string[] }; made: string | null; /** The project whose code was just given. */ project: number | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const whole = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : 0);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : []);
const web = (v: unknown): string | null => { const t = text(v); return t !== null && t.startsWith("https://") ? t : null; };
const STATES: readonly string[] = ["waiting", "working", "paused", "ready", "nothing", "failed", "stopped", "in", "branch", "thrown-away"];
const named = (v: unknown): { id: number; name: string } | null => (isObj(v) && whole(v.id) > 0 && text(v.name) !== null ? { id: whole(v.id), name: String(v.name) } : null);

function row(v: unknown): ChangeRow | null {
  if (!isObj(v)) return null;
  const id = text(v.id), title = text(v.title);
  if (id === null || title === null || !STATES.includes(String(v.state))) return null;
  return {
    id, title, project: named(v.project), repo: text(v.repo) ?? "", state: v.state as ChangeState, step: text(v.step) ?? "", round: whole(v.round), did: whole(v.did), seconds: whole(v.seconds), aiName: text(v.aiName) ?? "The AI",
    startedAt: text(v.startedAt) ?? "", endedAt: text(v.endedAt), problem: text(v.problem), sound: typeof v.sound === "boolean" ? v.sound : null, files: whole(v.files), seen: v.seen === true, resting: v.resting === true, long: v.long === true, onAt: text(v.onAt),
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
    changes: v.changes.map(row).filter((c): c is ChangeRow => c !== null), chat: text(v.chat) ?? "", made: text(v.made), project: typeof v.project === "number" ? v.project : null,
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
  return { ...r, ask: text(c.ask) ?? "", earlier, branch: text(c.branch) ?? "main", checks, words: text(c.words) ?? "", problems: strings(c.problems), left: strings(c.left), diff: readDiff(c.diff), url: web(c.url), behind: c.behind === true, first: c.first === true, took: whole(c.took), pages: whole(c.pages) };
}

export function parsePages(v: unknown): PageView[] | null {
  if (!isObj(v) || !Array.isArray(v.pages)) return null;
  return v.pages.flatMap((p) => (isObj(p) && text(p.path) !== null ? [{ path: String(p.path), before: text(p.before), after: text(p.after) }] : []));
}
/** A plain page has nothing to try it out but the eye. */
export const LOOK_FIRST = "This project has no checks that AGNTI can run, so look at the page before you put it in.";
export const SEE_PAGE = "See the page";
export const PAGE_NOTE = "Drawn on your own computer from the files of the project. Its links, forms and scripts don't work here, and nothing from other sites is shown.";
/** "Home" says more than index.html. */
export const pageName = (path: string): string => (/^(?:public\/|site\/|docs\/)?index\.html?$/i.test(path) ? "Home" : path.replace(/^public\//, "").replace(/\.html?$/i, "").replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()));

export const readBuildLink = (address: string): string | null => /^\/build\/([0-9a-f-]{36})$/.exec(address)?.[1] ?? null;

export const BUILDING_TITLE = "Building";
export const BUILDING_NEW = "New change";
export const BUILDING_CODE = "Your code";
export const BUILDING_OFFER = "Say what should change in one of your own products. An AI makes the change on a copy, your own checks run on it, and nothing is put in until you say so.";

export { stepWords };

/** The way a change goes, and how far this one is. A way that is gone again after a check that failed says so. */
export function wayOf(c: Pick<ChangeRow, "step" | "round">): { name: string; at: "done" | "now" | "ahead" }[] {
  const ids = ["unpack", "packages", "before", "build", "checks"], now = Math.max(0, ids.indexOf(c.step));
  // Packages are looked at again after the change, which is no step back.
  const at = c.step === "packages" && c.round > 0 ? 3 : now;
  return ["Fetch the code", "Fetch what it needs", "Try your checks on it as it is", c.round > 1 ? `Make the change, try ${c.round} of 3` : "Make the change", "Try your checks on the change"].map((name, i) => ({ name, at: i < at ? "done" : i === at ? "now" : "ahead" }));
}

/** Said beside the step, and new each time it is looked at, so that a long wait does not look like a dead one. */
export function sinceWords(seconds: number): string {
  const m = Math.floor(seconds / 60), s = seconds % 60;
  return m === 0 ? `${s} seconds so far.` : `${m} min ${s} s so far.`;
}

/** What to ask when it is asked for again from the start: everything that was asked, in order. */
export const askAgain = (c: Pick<WholeChange, "ask" | "earlier">, whole: boolean): string => (whole && c.earlier !== null && c.earlier.ask !== "" ? `${c.earlier.ask}\n\nThen: ${c.ask}` : c.ask);

export function rowWords(c: ChangeRow): { words: string; bad: boolean } {
  switch (c.state) {
    case "working": return { words: `${stepWords(c)}.`, bad: false };
    case "waiting": return { words: "Waits its turn.", bad: false };
    case "paused": if (c.onAt !== null) return { words: `Goes on by itself ${whenWords(c.onAt, new Date())}.`, bad: false };
      return { words: c.problem === null ? "Paused." : c.problem.split("\n")[0]!, bad: c.problem !== null };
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
  if (checks.length === 0) return { words: "This project has no checks that AGNTI can run, so nothing has tried this change out.", bad: true };
  const broken = checks.filter(broke).length, old = checks.filter((k) => !k.passed && k.before === false).length;
  if (broken > 0) return { words: broken === 1 ? "One of your checks fails with this change." : `${broken} of your checks fail with this change.`, bad: true };
  if (old === checks.length) return { words: `${old === 1 ? "Your check fails" : "All of your checks fail"} with this change, and failed before it too, so nothing has tried it out.`, bad: true };
  if (old > 0) return { words: `${old === 1 ? "One of your checks fails" : `${old} of your checks fail`}, and failed before this change too.`, bad: false };
  // Types and style are read off the code. A pass there is no word on whether it works.
  const readOnly = checks.every((k) => ["Types", "Style"].includes(checkTitle(k.name) ?? ""));
  if (checks.length === 1) return { words: `Your check passes.${readOnly ? " It reads the code and does not try it out." : ""}`, bad: false };
  return { words: `${checks.length === 2 ? "Both" : `All ${checks.length}`} of your checks pass.${readOnly ? " They read the code and do not try it out." : ""}`, bad: false };
}

/** What to do when no check could say anything. It is still the owner's to decide. */
export const UNTRIED = "You can still put it in. To try it yourself first, put it on a branch: whoever hosts your site may make a trial copy from that.";
export const untried = (checks: readonly ChangeCheck[]): boolean => !checks.some((k) => k.passed) && !checks.some(broke);

/** The first change to a project goes beside its main code, unless the owner says otherwise: nobody knows yet what putting one in sets off there. */
export const FIRST_ON_BRANCH = "This is the first change to this project from here, so try it on a branch first. Your main code stays as it is, and you can put it in from this page afterwards.";
export const BRANCH_LABEL = "Put it on a branch";
export const branchFirst = (c: Pick<WholeChange, "first" | "problems">): boolean => c.first && c.problems.length === 0;
/** What to say before a change that stands on a branch goes into the main code. */
export const FROM_BRANCH = " It goes in as it was made here. What was changed on the branch since is not in it.";

/** What a check looks at, for whoever does not know its command. */
export function checkTitle(name: string): string | null {
  if (/\b(typecheck|type-check|check-types|tsc)\b/.test(name)) return "Types";
  return / lint$/.test(name) ? "Style" : / test$/.test(name) ? "Tests" : null;
}

export function checkWords(k: ChangeCheck): string {
  if (k.passed) return "Passes";
  if (k.timedOut && k.before === false) return "It never ended on the code as it was, so it was not run again. If it is one that keeps watching the files, name another under Your code, on Work";
  return `${k.timedOut ? "Did not end in time" : "Fails"}${k.before === false ? ", as it did before" : ""}`;
}

/** The AI that will build unless another is picked: Chat's, or the first that can. */
export function builderFor(view: Pick<BuildingView, "ais" | "chat">, picked: string): Builder | null {
  const can = view.ais.filter((a) => a.why === null);
  return can.find((a) => a.id === picked) ?? can.find((a) => a.id === view.chat) ?? can[0] ?? null;
}

/** For a job that is more than one try can do. */
export const LONG_LABEL = "Keep going by itself";
export const LONG_HINT = `For a big job. Where it runs out of time or reaches the plan's limit, it goes on from there by itself. It stops for you after about as much use as ${LONG_MOST} questions.`;
export const LEAVE_PAUSED = "Leave it paused";
/** Picked in place of a project: one is made for the code, and named after it. */
export const NEW_PROJECT = "new";
export const ADD_CODE = "Add a project's code";
export const ADD_CODE_FIRST = "Paste the page's address. Or leave it empty and put in the key: then all your projects stand here to choose from.";
export const NEW_PROJECT_HINT = "Paste the page's address, or type its name. The project is named after it.";

/** Why nothing can be built yet, or null. */
export function noBuilderWords(view: Pick<BuildingView, "ais" | "tools">): string | null {
  if (view.ais.some((a) => a.why === null)) return null;
  if (view.tools !== "open") return "Building needs an AI from a plan you pay for, and the part of AGNTI that runs those is not running. Look under Your AIs.";
  if (view.ais.length === 0) return "Building needs an AI from a plan you pay for. Connect one under Your AIs.";
  return view.ais.map((a) => `${a.name}: ${a.why}`).join(" ");
}

export const sentWords = (a: Builder, fromNotes = false): string => (fromNotes
  ? `${a.company} is sent this project's code and the words above. Some of them came from your notes, so take out what it should not read.`
  : `${a.company} is sent this project's code and your words, and none of your notes.`);

/** What an AI said in Chat, in pieces the owner can take into a change one at a time. */
export interface SaidBefore { key: number; by: string; /** It was written from the owner's notes. */ notes: boolean; parts: string[] }
export const SAID_BEFORE = "From your conversation";
export const SAID_BEFORE_LINE = "Press what was agreed, and it is added above. Only what stands above is sent.";
/** Whether a piece stands among the typed words, as it is. */
export const hasPart = (typed: string, part: string): boolean => typed.includes(part);
export const addPart = (typed: string, part: string): string => (hasPart(typed, part) ? typed : typed.trim() === "" ? part : `${typed.trimEnd()}\n\n${part}`);
/** Whether anything that came out of the notes still stands in what will be sent. */
export const fromNotes = (typed: string, said: readonly SaidBefore[]): boolean => said.some((s) => s.notes && s.parts.some((p) => hasPart(typed, p)));
export const checksToText = (checks: string[] | null): string => (checks ?? []).join("\n");
export const textToChecks = (typed: string): string[] | null => { const list = typed.split("\n").map((l) => l.trim()).filter((l) => l !== ""); return list.length === 0 ? null : list; };
