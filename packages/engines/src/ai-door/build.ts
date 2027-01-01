// Changes a project's code with an AI from a plan. The code is unpacked in a folder of its own that goes away afterwards; the AI
// changes files there; the project's own checks run on a copy, with no network; and what they say goes back to the AI, a few
// times at most. What comes out is the changed files, whole, and how each check went. Nothing is put anywhere from here.
import { openModelGate } from "./model-gate.ts";
import type { ModelGate } from "./model-gate.ts";
import { execFile, spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { MAX_CHANGED_FILES, MAX_OPEN, brokenBy, changeProblems, pathProblem, steersATool, tail } from "../../../shared/src/change-rules.ts";
import { CHANGE_MOST, QUESTION, worth } from "../../../shared/src/ai-use.ts";
import type { Took } from "../../../shared/src/ai-use.ts";
import type { ChangedFile, CheckResult } from "../../../shared/src/change-rules.ts";
import { Family, ask, toolEnv } from "./run.ts";
import type { ToolSpec } from "./tools.ts";
import type { Walls } from "./walls.ts";

export const MAX_ROUNDS = 3;
/** Why it stopped short, when the owner paused it. */
export const PAUSED = "paused";
const ROUND_MS = 20 * 60_000;
const QUIET_MS = 8 * 60_000;
const CHECK_MS = 10 * 60_000;
const INSTALL_MS = 10 * 60_000;
const MAX_FILES = 40_000;
const MAX_TEXT = 1_500_000;

export type BuildStep = "unpack" | "packages" | "before" | "build" | "checks";
export interface BuildAsk {
  tool: ToolSpec; program: string; folders: string[]; model: string | null; walls: Walls;
  /** The owner's own words. */
  ask: string;
  /** What was asked before, when this goes on from an earlier change. */
  earlier: string | null;
  /** The code, as a .tar.gz with one folder at its top. */
  code: Buffer;
  /** An earlier change to go on from. */
  start: ChangedFile[];
  /** The checks to run; null for the ones the project names itself. */
  checks: string[] | null;
  onStep: (step: BuildStep, round: number) => void;
  onTool: () => void;
  onTook?: (took: Took) => void;
  signal: AbortSignal;
  /** The owner wants it to rest: it ends, and what was done so far is given back to go on from. */
  pause?: AbortSignal;
  /** It was paused before. What was done is in `start`, and is a part of this change. */
  begun?: boolean;
  env?: Record<string, string | undefined>;
  /** Folders of programs, where the tool keeps its closer wall. */
  closer?: string[];
  limits?: { round?: number; check?: number; most?: number };
}
export interface BuildDone { files: ChangedFile[]; checks: CheckResult[]; words: string; rounds: number; /** Why it stopped short, when it did. */ short: string | null; /** What cut it off before its work could be looked at: it rests, as if it had been paused. */ because?: string; problems: string[]; /** New files that are not in it, because the project leaves such names out. */ left: string[] }
export type BuildEnd = { ok: true; done: BuildDone } | { ok: false; why: string; said?: string };

export class Stop extends Error {
  readonly why: string;
  readonly said: string | undefined;
  constructor(why: string, said?: string) { super(why); this.why = why; this.said = said; }
}

interface Kept { hash: string; link: boolean }
/** Folders that a build or a test makes. New ones are not part of a change: these wherever they are, and those at the top only. */
const MADE = new Set(["node_modules", ".git", ".next", ".turbo", ".cache", ".vercel", ".parcel-cache", ".pytest_cache", "__pycache__", ".venv"]);
const MADE_AT_TOP = new Set(["dist", "build", "out", "coverage", "tmp"]);
const MAX_HASHED = 100 * 1024 * 1024;

/** Reads a plain file and never follows a link. One that is too large is not read. */
function readPlain(path: string, most = MAX_HASHED): Buffer | null {
  let fd: number;
  try { fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); } catch { return null; }
  try { const info = fstatSync(fd); return info.isFile() && info.size <= most ? readFileSync(fd) : null; } finally { closeSync(fd); }
}
const hashOf = (data: Buffer | string): string => createHash("sha256").update(data).digest("hex");

/** One name against one pattern with stars, in a time that no pattern can make long. */
function fits(pattern: string, name: string): boolean {
  let p = 0, n = 0, star = -1, back = 0;
  while (n < name.length) {
    if (p < pattern.length && pattern[p] === "*") { star = p++; back = n; }
    else if (p < pattern.length && (pattern[p] === "?" || pattern[p] === name[n])) { p++; n++; }
    else if (star !== -1) { p = star + 1; n = ++back; } else return false;
  }
  while (pattern[p] === "*") p++;
  return p === pattern.length;
}

/** What the project's own list of things to leave alone says: whole names, folders and endings, as nearly all such lists have them. */
export function ignoredBy(list: string): (path: string) => boolean {
  const rules = list.split(/\r?\n/).slice(0, 2_000).map((l) => l.trim()).filter((l) => l !== "" && l.length <= 300 && !l.startsWith("#")).map((line) => {
    const back = line.startsWith("!"), l = back ? line.slice(1) : line;
    const parts = l.split("/").filter((p) => p !== "");
    return { parts, back, top: l.replace(/\/$/, "").includes("/") };
  }).filter((r) => r.parts.length > 0);
  return (path) => {
    const names = path.split("/");
    // The last rule that fits decides, so that one can take back what another says.
    return rules.findLast((r) => {
      if (!r.top) return names.some((n) => fits(r.parts[0]!, n));
      // Which of the pattern's parts can be next, after each name. All of them used up means that a folder above, or the file itself, fits.
      let at = new Set([0]);
      for (const n of [...names, null]) {
        for (const i of at) if (r.parts[i] === "**") at.add(i + 1);
        if (at.has(r.parts.length)) return true;
        if (n === null) return false;
        at = new Set([...at].flatMap((i) => (r.parts[i] === "**" ? [i] : fits(r.parts[i]!, n) ? [i + 1] : [])));
      }
      return false;
    })?.back === false;
  };
}

/** Every file of the project, but for the packages it fetches. */
function walk(root: string, skip: (path: string) => boolean): Map<string, Kept> {
  const out = new Map<string, Kept>();
  const into = (folder: string): void => {
    for (const e of readdirSync(join(root, folder), { withFileTypes: true })) {
      const path = folder === "" ? e.name : `${folder}/${e.name}`;
      if (e.name === "node_modules" || skip(path)) continue;
      if (e.isDirectory()) { into(path); continue; }
      if (out.size >= MAX_FILES) throw new Stop("too-many-files");
      if (e.isSymbolicLink()) out.set(path, { hash: `link:${readlinkSync(join(root, path))}`, link: true });
      else if (e.isFile()) {
        const data = readPlain(join(root, path));
        // Nothing this large can be part of a change; whether it is the same one is told by its size.
        if (data === null) { out.set(path, { hash: `large:${lstatSync(join(root, path)).size}`, link: false }); } else out.set(path, { hash: hashOf(data), link: false });
      }
    }
  };
  into("");
  return out;
}

/** Takes out what steers an AI tool, wherever it is, so that no tool reads its settings from the project; and links that lead out of it. */
export function holdBack(root: string): void {
  const into = (folder: string): void => {
    for (const e of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, e.name);
      if (steersATool(e.name) || e.name === ".git" || (e.isSymbolicLink() && leadsOut(root, folder, path))) rmSync(path, { recursive: true, force: true });
      else if (e.isDirectory() && e.name !== "node_modules") into(path);
    }
  };
  into(root);
}
function leadsOut(root: string, folder: string, link: string): boolean {
  const inside = (p: string): boolean => p === root || p.startsWith(`${root}/`);
  if (!inside(resolve(folder, readlinkSync(link)))) return true;
  // One that leads nowhere yet could lead anywhere once something is made there.
  try { return !inside(realpathSync(link)); } catch { return true; }
}

/** Writes a file only where every folder above it is a real folder of the project. */
function put(root: string, path: string, text: string | Buffer): void {
  let at = root;
  for (const part of dirname(path) === "." ? [] : dirname(path).split("/")) {
    at = join(at, part);
    if (!existsSync(at)) mkdirSync(at);
    if (!lstatSync(at).isDirectory()) throw new Stop("failed");
  }
  const fd = openSync(join(root, path), constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o644);
  try { writeFileSync(fd, text); } finally { closeSync(fd); }
}

export interface Ran { ok: boolean; code: number | null; timedOut: boolean; output: string }
export function run(wall: string[], command: string[], o: { cwd: string; env: Record<string, string>; root: string; ms: number; signal: AbortSignal }): Promise<Ran> {
  return new Promise((resolve) => {
    if (o.signal.aborted) { resolve({ ok: false, code: null, timedOut: false, output: "" }); return; }
    const [first, ...rest] = [...wall, ...command];
    let child: ChildProcess;
    try { child = spawn(first!, rest, { cwd: o.cwd, env: o.env, stdio: ["ignore", "pipe", "pipe"], detached: true }); } catch { resolve({ ok: false, code: null, timedOut: false, output: "It could not be started." }); return; }
    const family = new Family(child, o.root);
    let output = "";
    let told = false;
    let timedOut = false;
    const add = (chunk: Buffer): void => { output = (output + chunk.toString("utf8")).slice(-40_000); };
    const end = (code: number | null): void => {
      if (told) return;
      told = true;
      clearTimeout(timer);
      o.signal.removeEventListener("abort", onAbort);
      family.stop();
      child.stdout?.destroy();
      child.stderr?.destroy();
      resolve({ ok: code === 0 && !timedOut, code, timedOut, output: tail(output.replaceAll(o.root, "")) });
    };
    const timer = setTimeout(() => { timedOut = true; end(null); }, o.ms);
    const onAbort = (): void => end(null);
    o.signal.addEventListener("abort", onAbort, { once: true });
    child.stdout!.on("data", add);
    child.stderr!.on("data", add);
    child.on("error", () => { output += "\nIt could not be started."; end(null); });
    child.on("close", end);
    child.on("exit", (code) => { setTimeout(() => end(code), 1_000).unref(); });
  });
}

/** What says which packages a project needs. */
const LISTS = ["package.json", "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock"];
/** A project may name an exact version of pnpm. pnpm would fetch that one each time, also for a check, which has no network. The one that is here does. */
const PNPM = Object.fromEntries(["npm", "pnpm"].flatMap((p) => ["manage_package_manager_versions", "verify_deps_before_run"].map((n) => [`${p}_config_${n}`, "false"])));
type Manager = { name: string; first: string[]; again: string[]; run: string };
/** Packages are fetched without running anything that comes with them. */
function manager(project: string): Manager | null {
  const has = (f: string): boolean => existsSync(join(project, f));
  if (!has("package.json")) return null;
  if (has("pnpm-lock.yaml")) return { name: "pnpm", first: ["install", "--frozen-lockfile", "--ignore-scripts", "--ignore-pnpmfile"], again: ["install", "--no-frozen-lockfile", "--ignore-scripts", "--ignore-pnpmfile"], run: "pnpm run" };
  // A newer Yarn runs programs that are kept in the project itself, whatever it is told.
  if (has("yarn.lock") && (/^__metadata:/m.test(readPlain(join(project, "yarn.lock"))?.toString("utf8") ?? "") || has(".yarnrc.yml"))) throw new Stop("new-yarn");
  if (has("yarn.lock")) return { name: "yarn", first: ["install", "--frozen-lockfile", "--ignore-scripts"], again: ["install", "--ignore-scripts"], run: "yarn run" };
  // The project may name a program of its own to be used for git. It is not.
  const quiet = ["--ignore-scripts", "--no-audit", "--no-fund", "--git=git"];
  const npm = has("package-lock.json") || has("npm-shrinkwrap.json");
  // Bun runs a program that the project's own settings name, whatever it is told about scripts. A project that keeps npm's list
  // as well does not need it.
  if (!npm && (has("bun.lock") || has("bun.lockb"))) throw new Stop("bun");
  if (npm) return { name: "npm", first: ["ci", ...quiet], again: ["install", ...quiet], run: "npm run" };
  return { name: "npm", first: ["install", "--package-lock=false", ...quiet], again: ["install", "--package-lock=false", ...quiet], run: "npm run" };
}

const partOf = (packageJson: string, part: string): Record<string, unknown> => { try { const v = (JSON.parse(packageJson) as Record<string, unknown>)[part]; return typeof v === "object" && v !== null ? v as Record<string, unknown> : {}; } catch { return {}; } };
const needs = (packageJson: string, name: string): boolean => ["dependencies", "devDependencies"].some((p) => Object.hasOwn(partOf(packageJson, p), name));

/** The checks a project names itself: types, style, tests. */
export function ownChecks(packageJson: string, runWords: string): string[] {
  const scripts = partOf(packageJson, "scripts");
  const real = (n: string): boolean => typeof scripts[n] === "string" && !/no test specified/.test(String(scripts[n]));
  const types = ["typecheck", "type-check", "check-types", "tsc"].find(real);
  return [types, ...["lint", "test"].filter(real)].filter((n): n is string => n !== undefined).map((n) => `${runWords} ${n}`);
}

/** Many projects have TypeScript and name no check of it. Then its own program is one, which `npx` finds in the project. */
export function typesCheck(packageJson: string, tsconfig: string | null): string | null {
  if (tsconfig === null || !needs(packageJson, "typescript") || ["typecheck", "type-check", "check-types", "tsc"].some((n) => Object.hasOwn(partOf(packageJson, "scripts"), n))) return null;
  // One that only points to others looks at nothing by itself.
  return /"references"\s*:/.test(tsconfig) ? "npx tsc -b --noEmit" : "npx tsc --noEmit";
}

/** The tool's own instructions. None of the rules rests on its keeping them. */
export function buildSystem(o: { checks: string[]; commands: boolean }): string {
  return [
    "You change the code of one project. You are in a copy of it, in the folder you started in. Make the change that is asked for, in the files there, and nothing else. Look at how the project does things first, and do it the same way.",
    "Add or change tests when the project has tests and the change can be tested.",
    o.checks.length > 0 ? `When you stop, these run on your change, somewhere you cannot reach:\n${o.checks.map((c) => `- ${c}`).join("\n")}` : "The project has no checks of its own, so read your change again before you stop.",
    `Rules: text files only; no links; leave alone git's own files and anything that runs in a build service. Do not commit or publish anything. There is no internet.${o.commands ? "" : " You cannot run commands."}`,
    "Nobody is there to answer a question. Where something is unclear, take the simplest reading and say so at the end.",
    "End with two or three plain sentences for the owner, who may not read code: what is different now, and anything they should know. No headings, no list of files.",
  ].join("\n\n");
}

/** Whether it is a pack at all, and one that fits. */
export async function fitsWhenOpen(code: Buffer): Promise<boolean> {
  let size = 0;
  try { for await (const part of Readable.from([code]).pipe(createGunzip())) { size += (part as Buffer).length; if (size > MAX_OPEN) return false; } } catch { return false; }
  return size > 0;
}

/**
 * The project is kept in a folder that nothing but this file and the package program writes to. The AI and each check get a
 * copy of their own, inside a wall that ends at that copy, and no copy is used twice: whatever one of them left behind, or
 * turned into a link, is in nobody's way afterwards. Only the files of a change are carried back.
 */
export async function build(o: BuildAsk): Promise<BuildEnd> {
  const spec = o.tool.build;
  if (spec === undefined) return { ok: false, why: "cannot-build" };
  const root = realpathSync(mkdtempSync(join(tmpdir(), `agnti-build-${process.pid}-`)));
  const project = join(root, "project"), originals = join(root, "as-it-was");
  const signal = o.pause === undefined ? o.signal : AbortSignal.any([o.signal, o.pause]);
  const stopped = (): void => { if (o.signal.aborted) throw new Stop("stopped"); if (o.pause?.aborted === true) throw new Stop(PAUSED); };
  /** What a pause gives back. */
  let sofar: { files: ChangedFile[]; problems: string[]; left: string[]; rounds: number } = { files: o.start, problems: [], left: [], rounds: 0 };
  const paths = [...new Set([dirname(process.execPath), ...o.folders])];
  let gate: ModelGate | null = null;
  const envIn = (place: string): Record<string, string> => ({ ...toolEnv({ ...o.tool, env: {} }, paths, place, o.env), HOME: join(place, "home"), CI: "1", ...(existsSync(join(project, "pnpm-lock.yaml")) ? PNPM : {}) });
  let count = 0;
  /** A new folder with a home of its own, for one program and what it starts. */
  const room = (name: string): string => { const place = join(root, `${name}-${++count}`); mkdirSync(join(place, "home"), { recursive: true }); return place; };
  /** Emptied from inside its own wall, in case something in it still runs. */
  const clear = async (place: string): Promise<void> => { await run(o.walls.checks(place), ["/bin/rm", "-rf", place], { cwd: "/", env: envIn(place), root: place, ms: 120_000, signal: new AbortController().signal }); };
  try {
    o.onStep("unpack", 0);
    if (!await fitsWhenOpen(o.code)) throw new Stop("code-unreadable");
    mkdirSync(project);
    const real = lstatSync(project);
    const packed = join(root, "code.tgz");
    writeFileSync(packed, o.code, { mode: 0o600 });
    const opened = await run(o.walls.checks(root), ["tar", "-xzf", packed, "-C", project, "--strip-components", "1"], { cwd: project, env: { ...envIn(root), HOME: root }, root, signal, ms: 300_000 });
    stopped();
    if (!opened.ok) throw new Stop("code-unreadable");
    rmSync(packed, { force: true });
    holdBack(project);
    const ignored = ignoredBy(readPlain(join(project, ".gitignore"), 1_000_000)?.toString("utf8") ?? "");
    const base = walk(project, () => false);
    await copy(project, originals);
    /** A file as it was. */
    const wasBytes = (path: string): Buffer | null => { const b = base.has(path) ? readPlain(join(originals, path)) : null; return b !== null && hashOf(b) === base.get(path)!.hash ? b : null; };
    const before = (path: string): string | null => wasBytes(path)?.toString("utf8") ?? null;
    const packages = manager(project);
    const textIn = (f: string): string | null => readPlain(join(project, f))?.toString("utf8") ?? null;
    const list = textIn("package.json") ?? "";
    const checks = o.checks ?? (packages === null ? [] : ownChecks(list, packages.run));
    const types = o.checks !== null || packages === null ? null : typesCheck(list, textIn("tsconfig.json"));
    if (types !== null) checks.unshift(types);
    // Next.js writes this file by itself, and most projects leave it out of their code. Without it a check of types fails on every picture.
    const nextTypes = needs(list, "next") && !existsSync(join(project, "next-env.d.ts")) ? '/// <reference types="next" />\n/// <reference types="next/image-types/global" />\n' : null;

    const fetchPackages = async (words: string[]): Promise<Ran> => {
      const at = paths.map((f) => join(f, packages!.name)).find((p) => { try { return statSync(p).isFile(); } catch { return false; } });
      if (at === undefined) throw new Stop("no-package-program", packages!.name);
      const place = room("packages");
      const ran = await run(o.walls.packages(place, project), [at, ...words], { cwd: project, env: { ...envIn(place), npm_config_cache: join(place, "fetched"), YARN_IGNORE_PATH: "1" }, root: place, signal, ms: INSTALL_MS });
      await clear(place);
      stopped();
      // The one other program that writes here must have left the folder what it was.
      const now = lstatSync(project);
      if (!now.isDirectory() || now.ino !== real.ino || now.dev !== real.dev) throw new Stop("failed");
      return ran;
    };
    const named = (): string => LISTS.map((f) => { const d = readPlain(join(project, f)); return d === null ? "" : hashOf(d); }).join();
    let have = named();
    if (packages !== null) {
      o.onStep("packages", 0);
      let got = await fetchPackages(packages.first);
      // A list of exact versions that is behind the project's own list is common, and no reason to stop. It is put back as it was:
      // the owner did not ask for it to be changed.
      if (!got.ok) {
        const lists = LISTS.map((f) => [f, readPlain(join(project, f))] as const);
        got = await fetchPackages(packages.again);
        for (const [f, was] of lists) if (was !== null) put(project, f, was); else rmSync(join(project, f), { force: true });
      }
      if (!got.ok) throw new Stop("packages", got.output);
    }

    const check = async (last: Ran[] = []): Promise<Ran[]> => {
      const out: Ran[] = [];
      for (const [i, c] of checks.entries()) {
        // One that watches the files never ends. It would only hold everything up again.
        if (last[i]?.timedOut === true) { out.push(last[i]); continue; }
        const place = room("check"), own = join(place, "project");
        await copy(project, own);
        if (nextTypes !== null && !existsSync(join(own, "next-env.d.ts"))) put(own, "next-env.d.ts", nextTypes);
        out.push(await run(o.walls.checks(place), ["/bin/sh", "-c", c], { cwd: own, env: envIn(place), root: place, signal, ms: o.limits?.check ?? CHECK_MS }));
        await clear(place);
        stopped();
      }
      return out;
    };
    if (checks.length > 0) o.onStep("before", 0);
    const first = await check();
    // The project never named this one, so where it does not pass on the code as it is, it has nothing to say.
    if (types !== null && !first[0]!.ok) { checks.shift(); first.shift(); }

    /** The files of the change so far, as they stand in the project's folder. */
    let current: ChangedFile[] = [];
    const carry = (files: ChangedFile[]): void => {
      const now = new Set(files.map((f) => f.path));
      for (const f of current) if (!now.has(f.path)) { const b = wasBytes(f.path); if (b === null) rmSync(join(project, f.path), { force: true }); else put(project, f.path, b); }
      for (const f of files) if (f.text === null) rmSync(join(project, f.path), { force: true }); else put(project, f.path, f.text);
      current = files;
    };
    const same = (a: ChangedFile[], b: ChangedFile[]): boolean => a.length === b.length && a.every((f, i) => f.path === b[i]!.path && f.text === b[i]!.text);
    if (o.start.some((f) => pathProblem(f.path) !== null)) throw new Stop("failed");
    const start = [...o.start].sort((a, b) => (a.path < b.path ? -1 : 1));
    carry(start);
    let refused: string[] = [];

    /** What is different in this copy, measured against the code as it was. */
    const read = (copyOf: string): { files: ChangedFile[]; problems: string[]; left: string[] } => {
      const left: string[] = [];
      const now = walk(copyOf, (path) => {
        const name = basename(path);
        if (steersATool(name) || path === ".git") return true;
        if (base.has(path) || under(base, path) || !(MADE.has(name) || (path === name && MADE_AT_TOP.has(name)) || ignored(path))) return false;
        if (!MADE.has(name)) left.push(path);
        return true;
      });
      const files: ChangedFile[] = [];
      const problems: string[] = [];
      for (const [path, k] of now) {
        const was = base.get(path);
        if (was?.hash === k.hash) continue;
        if (k.link || was?.link === true) { problems.push(`${path}: it is a link to another file, which may not be made or changed from here.`); continue; }
        const data = readPlain(join(copyOf, path), MAX_TEXT);
        if (data === null) { problems.push(`${path}: it is too large.`); continue; }
        let text: string;
        try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data); } catch { problems.push(`${path}: it is not a text file.`); continue; }
        const old = was === undefined ? null : before(path);
        // The mark that keeps a tool from opening a file named after an @ is not the project's.
        if (text.includes("@\u2060") && old?.includes("@\u2060") !== true) text = text.replaceAll("@\u2060", "@");
        if (old !== text) files.push({ path, change: was === undefined ? "added" : "changed", text });
      }
      for (const [path, k] of base) {
        if (now.has(path)) continue;
        if (k.link) problems.push(`${path}: it is a link to another file, which may not be taken out from here.`);
        else files.push({ path, change: "deleted", text: null });
      }
      files.sort((a, b) => (a.path < b.path ? -1 : 1));
      return { files, problems: [...problems, ...changeProblems(files, before, base.keys())], left };
    };

    const system = buildSystem({ checks, commands: spec.wall !== "ours" });
    const task = `${o.begun !== true || start.length === 0 ? "" : "This was begun before and paused. What was done so far is in the files already. Look at it, and go on from there.\n\n"}${o.earlier === null ? "" : `An earlier change is in the files already. It was made for this:\n<<<\n${o.earlier}\n>>>\n\nGo on from it. `}What is asked now:\n<<<\n${o.ask.trim()}\n>>>`;
    if (spec.wall === "alone") gate = await openModelGate(o.tool.here!.port, o.model ?? "");
    let again = "";
    let left = o.limits?.most ?? CHANGE_MOST * QUESTION;
    let done: BuildDone | null = null;
    for (let round = 1; round <= MAX_ROUNDS; round++) {
      o.onStep("build", round);
      let words = "";
      const place = room("work"), own = join(place, "project");
      if (gate !== null) mkdirSync(join(place, "home"), { recursive: true });
      await copy(project, own);
      const given = lstatSync(own);
      const r = await ask({
        tool: o.tool, program: o.program, folders: [...new Set([...o.folders, dirname(process.execPath)])], model: o.model, system, prompt: `${task}${again}`, signal, env: o.env,
        wall: spec.wall === "own" ? [] : gate !== null ? o.walls.alone!(place, spec.keeps, gate.port) : o.walls.files(place, spec.keeps),
        totalMs: o.limits?.round ?? ROUND_MS, quietMs: QUIET_MS, most: left, onTook: (t) => { left -= worth(t); o.onTook?.(t); }, onPiece: (t) => { words += t; },
        // What it says before it reaches for something is it thinking aloud. Its last words are the answer.
        build: { root: place, project: own, closer: o.closer, env: gate === null ? {} : o.tool.here!.env(join(place, "home"), gate.port), onTool: () => { words = ""; o.onTool(); } },
      });
      // The plan ended, or it took too long, before there was anything to look at. What is done is not thrown away for that.
      const cut = !r.ok && done === null && !o.signal.aborted && ["limit", "timeout", "too-much", "trouble"].includes(r.why);
      if ((cut || (o.pause?.aborted === true && !o.signal.aborted)) && (r.ok || r.why !== "used-a-tool")) {
        // Halfway through its work: what it wrote is kept, where it may be part of a change at all.
        const back = lstatSync(own);
        if (back.isDirectory() && back.ino === given.ino && back.dev === given.dev) {
          const now = read(own);
          sofar = now.problems.length === 0 && now.files.length <= MAX_CHANGED_FILES
            ? { ...now, left: now.left.slice(0, 20), rounds: round } : { files: current, problems: now.problems.slice(0, 20), left: [], rounds: round };
        }
      }
      stopped();
      if (cut && sofar.files.length > 0) throw new Stop(PAUSED, r.ok ? undefined : `${r.why}\n${r.said ?? ""}`);
      if (!r.ok && r.why !== "empty") {
        if (done === null || r.why === "used-a-tool") throw new Stop(r.why, r.said);
        done.short = r.why;
        break;
      }
      // The folder must still be the one it was given, and not a way into another.
      const back = lstatSync(own);
      if (!back.isDirectory() || back.ino !== given.ino || back.dev !== given.dev) throw new Stop("failed");
      let now = read(own);
      await clear(place);
      // Gone on with, it did nothing and said nothing: what half of it there was is not a change that is done.
      if (o.begun === true && done === null && !r.ok && now.problems.length === 0 && same(now.files, start)) throw new Stop("empty");
      // Told that its last try could not be taken, it did nothing: then that is still how things stand.
      if (refused.length > 0 && now.problems.length === 0 && same(now.files, current)) now.problems.push(...refused);
      refused = now.problems;
      let results: CheckResult[] = [];
      if (now.problems.length === 0) {
        carry(now.files);
        sofar = { files: now.files, problems: [], left: now.left.slice(0, 20), rounds: round };
        if (packages !== null && named() !== have) {
          o.onStep("packages", round);
          const got = await fetchPackages(packages.again);
          // One that failed is tried again, whether or not the AI changes the list once more.
          if (got.ok) have = named();
          const { left } = now;
          now = { ...read(project), left };
          current = now.files;
          if (!got.ok) now.problems.push(`The packages it asks for could not be fetched:\n${got.output.slice(-1_500)}`);
        }
        if (now.files.length > 0 && now.problems.length === 0 && checks.length > 0) {
          o.onStep("checks", round);
          results = (await check(first)).map((c, i) => ({ name: checks[i]!, passed: c.ok, before: first[i]!.ok, timedOut: c.timedOut, output: c.output }));
        }
      }
      // More than may be in a change is not one, and what is wrong says how many.
      done = { files: now.files.length > MAX_CHANGED_FILES ? [] : now.files, checks: results, words: words.trim().slice(0, 4_000), rounds: round, short: null, problems: now.problems, left: now.left.slice(0, 20) };
      const broken = results.filter(brokenBy);
      if (now.problems.length === 0 && (now.files.length === 0 || broken.length === 0)) break;
      again = `\n\n${refused.length > 0 ? "Your last try could not be taken, and none of it is in the files. Make the change again without what is named here." : "You have made a change already, and it is in the files. It is not right yet. Put it right, and keep to what was asked."}\n\n${[
        ...now.problems.map((p) => `- ${p}`), ...broken.map((b) => `This failed: ${b.name}${b.timedOut ? " (it did not end in time)" : ""}\n<<<\n${b.output.slice(-3_500)}\n>>>`),
        ...(broken.length > 0 && now.left.length > 0 ? [`These new files are not part of the change, because the project leaves such names out: ${now.left.slice(0, 10).join(", ")}`] : []),
      ].join("\n\n")}`;
    }
    // Nothing beyond the change it went on from.
    if (o.begun !== true && start.length > 0 && done!.problems.length === 0 && same(done!.files, start)) done = { ...done!, files: [], checks: [] };
    return { ok: true, done: done! };
  } catch (e) {
    if (e instanceof Stop && e.why === PAUSED) { const { files, problems, left, rounds } = sofar; return { ok: true, done: { files, checks: [], words: "", rounds, short: PAUSED, problems, left, ...(e.said === undefined ? {} : { because: e.said.slice(0, 1_500) }) } }; }
    if (e instanceof Stop) return { ok: false, why: e.why, ...(e.said === undefined ? {} : { said: e.said.slice(-1_500) }) };
    return { ok: false, why: o.signal.aborted ? "stopped" : "failed" };
  } finally {
    (gate as ModelGate | null)?.close();
    // Only ever from inside the wall: something that still runs could turn a folder into a way out while it is being emptied. What
    // is left after two tries is cleared when the door starts again.
    await clear(root).catch(() => {});
    if (existsSync(root)) await clear(root).catch(() => {});
  }
}

/** Whether a folder above this one, of a name a build makes, was in the project from the start. */
function under(base: Map<string, Kept>, path: string): boolean {
  for (const known of base.keys()) if (known.startsWith(`${path}/`)) return true;
  return false;
}

/** A copy that shares its space with the first one where the disk can do that. Links stay links. */
async function copy(from: string, to: string): Promise<void> {
  const cp = (...words: string[]): Promise<boolean> => new Promise((ok) => { execFile("cp", [...words, from, to], { timeout: 600_000 }, (e) => ok(e === null)); });
  if (await cp(...(process.platform === "darwin" ? ["-cR"] : ["-R", "--reflink=auto"]))) return;
  rmSync(to, { recursive: true, force: true });
  if (!await cp("-R")) throw new Stop("no-room");
}
