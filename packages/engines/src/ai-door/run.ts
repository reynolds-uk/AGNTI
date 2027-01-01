// Runs one tool for one question: an empty folder, a short list of environment names, the question on its input,
// and the whole family of programs it starts stopped when it ends, is stopped, goes quiet or reaches for a tool.
import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { accessSync, constants, lstatSync, mkdtempSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { failureOf, lineReader, plain, readStatus, saidBy, toolName } from "./readers.ts";
import type { AskFailure, SignedIn, Heard } from "./readers.ts";
import type { ToolSpec } from "./tools.ts";
import { worth } from "../../../shared/src/ai-use.ts";
import type { Took } from "../../../shared/src/ai-use.ts";

export const TOTAL_MS = 300_000;
export const QUIET_MS = 120_000;
export const WEB_TOTAL_MS = 900_000;
export const WEB_QUIET_MS = 300_000;
export const MAX_ANSWER = 200_000;
const MAX_LINE = 4_000_000;
const KEEP_ERRORS = 8_000;

/** Where the companies' own installers put their programs, on a Mac and on Linux. */
export function defaultFolders(home = homedir()): string[] {
  return [
    join(home, ".local", "bin"), join(home, ".opencode", "bin"), join(home, ".npm-global", "bin"), join(home, "bin"),
    "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin",
  ];
}

/** The settings a door is started with, as main.ts reads them. */
export function doorSettings(o: { port: number; password: string; tools: string; folders: string[]; wall?: string; closed?: string[] }): Record<string, string> {
  return {
    AGNTI_AI_DOOR_PORT: String(o.port), AGNTI_AI_DOOR_TOKEN_PATH: o.password, AGNTI_AI_DOOR_TOOLS: o.tools,
    AGNTI_AI_DOOR_FOLDERS: [...new Set(o.folders)].join(delimiter),
    ...(o.wall === undefined ? {} : { AGNTI_AI_DOOR_WALL: o.wall }), ...(o.closed === undefined ? {} : { AGNTI_AI_DOOR_CLOSED: o.closed.join(delimiter) }),
  };
}

export function findProgram(tool: ToolSpec, folders: string[]): string | null {
  for (const bin of tool.bins) {
    for (const path of isAbsolute(bin) ? [bin] : folders.map((f) => join(f, bin))) {
      try {
        accessSync(path, constants.X_OK);
        if (statSync(path).isFile()) return path;
      } catch { /* not here */ }
    }
  }
  return null;
}

/**
 * The environment a tool gets: who and where, and nothing else. A key left in the door's own environment is never
 * passed on, because a tool that finds one may bill it instead of using the owner's plan.
 */
export function toolEnv(tool: ToolSpec, folders: string[], tmp: string, base: Record<string, string | undefined> = process.env): Record<string, string> {
  // The last keeps Routes, where the owner has put it into these programs, from asking about a limit that AGNTI sees to itself.
  const out: Record<string, string> = { PATH: folders.join(delimiter), TMPDIR: tmp, LANG: "en_GB.UTF-8", NO_COLOR: "1", TERM: "dumb", ROUTES_LISTEN: "off" };
  for (const name of ["HOME", "USER", "LOGNAME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "HTTPS_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS"]) {
    const value = base[name];
    if (typeof value === "string" && value !== "") out[name] = value;
  }
  out.HOME ??= homedir();
  out.USER ??= userInfo().username;
  if (tool.tmpName !== undefined) out[tool.tmpName] = tmp;
  return { ...out, ...tool.env };
}

/** Its name without links, as a wall sees it. */
export const realName = (program: string): string => { try { return realpathSync(program); } catch { return program; } };

/**
 * Where a program itself is, for a wall of its own that lets nothing be read but what is named: it starts itself again inside that
 * wall. That is the folder called bin that is its own, or its package; anywhere else it is the one file, as anything can stand beside it.
 */
export function ownPlace(program: string, home = homedir()): string[] {
  let real: string;
  try { real = realpathSync(program); } catch { return []; }
  // One that comes as a package has its parts in packages of the same maker beside it.
  const pack = /^(.*\/node_modules\/(?:@[^/]+|[^/@][^/]*))\//.exec(real)?.[1];
  if (pack !== undefined) return [pack];
  const shared = [join(home, "bin"), join(home, ".local", "bin"), join(home, ".npm-global", "bin"), "/usr/local/bin", "/opt/homebrew/bin", "/usr/bin", "/bin"].flatMap((p) => { try { return [p, realpathSync(p)]; } catch { return [p]; } });
  return [basename(dirname(real)) === "bin" && !shared.includes(dirname(real)) ? dirname(real) : real];
}

/** The programs in a list from `lsof -Fpn` that work in `folder` or below it. */
export function workingIn(folder: string, listed: string): number[] {
  const found = new Set<number>();
  let pid = 0;
  for (const line of listed.split("\n")) {
    if (line.startsWith("p")) pid = Number.parseInt(line.slice(1), 10);
    else if (line.startsWith("n") && pid > 1 && (line.slice(1) === folder || line.startsWith(`n${folder}/`))) found.add(pid);
  }
  return [...found];
}

/** Every program that works in this folder, whatever started it and whatever it shows of itself. */
function atWorkIn(folder: string): number[] {
  try {
    const real = realpathSync(folder);
    if (process.platform !== "linux") {
      const r = spawnSync("/usr/sbin/lsof", ["-w", "-n", "-P", "-a", "-u", String(process.getuid?.() ?? 0), "-d", "cwd", "-Fpn"], { encoding: "utf8", maxBuffer: 32_000_000, timeout: 5_000 });
      return workingIn(real, r.stdout ?? "");
    }
    return readdirSync("/proc").filter((name) => /^\d+$/.test(name)).filter((pid) => {
      try { const at = readlinkSync(`/proc/${pid}/cwd`); return at === real || at.startsWith(`${real}/`); } catch { return false; }
    }).map(Number);
  } catch { return []; }
}

const PS = ["-axo", "pid=,ppid=,lstart="];
const LOOK_MS = 1_000;

/**
 * A program and everything it starts. A helper that leaves its parent's group outlives a stop of the group, so the family is
 * looked up while it runs, by who started whom. Each is known by its number and the moment it began: a number used again by
 * a stranger is not a member.
 */
export class Family {
  private readonly child: ChildProcess;
  private readonly known = new Map<number, string>();
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly folder: string | null;
  private looking = false;

  /** `folder` is the run's own temporary folder, named in the environment of everything the run starts. */
  constructor(child: ChildProcess, folder: string | null = null) {
    this.child = child;
    this.folder = folder;
    this.timer = setInterval(() => {
      if (this.looking) return;
      this.looking = true;
      execFile("ps", PS, { maxBuffer: 4_000_000, timeout: 5_000 }, (e, out) => { this.looking = false; if (!e) this.learn(out); });
    }, LOOK_MS);
    this.timer.unref();
  }

  private learn(out: string): Map<number, string> {
    const all = new Map<number, { parent: number; began: string }>();
    for (const line of out.split("\n")) {
      const m = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
      if (m) all.set(Number(m[1]), { parent: Number(m[2]), began: m[3] });
    }
    const root = this.child.pid;
    const member = (pid: number): boolean => pid === root || (this.known.has(pid) && this.known.get(pid) === all.get(pid)?.began);
    for (let grew = true; grew;) {
      grew = false;
      for (const [pid, p] of all) if (pid > 1 && pid !== root && !member(pid) && member(p.parent)) { this.known.set(pid, p.began); grew = true; }
    }
    return new Map([...all].map(([pid, p]) => [pid, p.began]));
  }

  /**
   * Those with this run's own folder in their environment, and those that work in it, whoever started them. macOS shows
   * nobody the environment of its own programs, such as a shell, so the folder they work in is what gives them away there.
   */
  private marked(): number[] {
    return this.folder === null ? [] : [...new Set([...this.named(this.folder), ...atWorkIn(this.folder)])].filter((pid) => pid !== process.pid);
  }

  private named(folder: string): number[] {
    try {
      const out = execFileSync("ps", process.platform === "darwin" ? ["-axEww", "-o", "pid=,command="] : ["axeww", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 32_000_000, timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] });
      const mark = ` TMPDIR=${folder}`;
      return out.split("\n").filter((l) => l.includes(`${mark} `) || l.trimEnd().endsWith(mark)).map((l) => Number.parseInt(l, 10)).filter((pid) => pid > 1 && pid !== process.pid);
    } catch { return []; }
  }

  /** Ends all of them, now. */
  stop(): void {
    clearInterval(this.timer);
    const root = this.child.pid;
    if (root === undefined) return;
    let now: Map<number, string> | null = null;
    try { now = this.learn(execFileSync("ps", PS, { encoding: "utf8", maxBuffer: 4_000_000, timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] })); } catch { /* the group is still stopped below */ }
    try { process.kill(-root, "SIGKILL"); } catch { /* already gone */ }
    if (this.child.exitCode === null && this.child.signalCode === null) try { this.child.kill("SIGKILL"); } catch { /* already gone */ }
    for (const [pid, began] of this.known) if (now?.get(pid) === began) try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
    this.known.clear();
    for (const pid of this.marked()) try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
  }
}

/** Lets go of a program's pipes. A helper that still holds the other end can then keep nobody waiting. */
function letGo(child: ChildProcess): void {
  for (const pipe of [child.stdin, child.stdout, child.stderr]) pipe?.destroy();
}

/**
 * Several of these tools open a file named after an @ and send it to their company, whatever their other switches say. A
 * mark that is not seen is put after each such @. An address such as me@example.com is left as it is.
 */
export function noFileMarks(text: string): string {
  return text.replace(/(?<![A-Za-z0-9._%+-])@|@(?=[/~.\\"'])/g, "@\u2060");
}

/**
 * Clears what a door that was killed left behind: a run's folder can hold a picture. Each folder names the door it belongs
 * to, so one that is still open keeps its own.
 */
export function clearLeftovers(root = tmpdir()): number {
  let cleared = 0;
  let names: string[] = [];
  try { names = readdirSync(root); } catch { return 0; }
  for (const name of names) {
    const door = Number(/^agnti-(?:ask|build)-(\d+)-/.exec(name)?.[1] ?? 0);
    if (door === 0 || door === process.pid) continue;
    try { process.kill(door, 0); continue; } catch (e) { if ((e as { code?: string }).code !== "ESRCH") continue; }
    const folder = join(root, name);
    try {
      const info = lstatSync(folder);
      if (!info.isDirectory() || info.uid !== process.getuid?.()) continue;
      for (const pid of atWorkIn(folder)) if (pid !== process.pid) try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
      rmSync(folder, { recursive: true, force: true });
      cleared += 1;
    } catch { /* gone meanwhile */ }
  }
  return cleared;
}

/** A picture handed to a tool. `data` is base64. */
export interface DoorPicture { type: "image/jpeg" | "image/png" | "image/webp"; data: string }
const ENDING: Record<DoorPicture["type"], string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export interface AskOptions {
  tool: ToolSpec;
  program: string;
  folders: string[];
  model: string | null;
  system: string;
  prompt: string;
  pictures?: DoorPicture[];
  /** Look things up on the web as it is now. That takes longer, so more time is given. */
  web?: boolean;
  onPiece: (text: string) => void;
  /** What it took, each time it says so. */
  onTook?: (took: Took) => void;
  /** It is stopped when it has taken more than this. Only some tools say so while they work. */
  most?: number;
  signal?: AbortSignal;
  totalMs?: number;
  quietMs?: number;
  env?: Record<string, string | undefined>;
  /** Words put before the program: the system's own wall round it. */
  wall?: string[];
  /** For a change to a project: the folder it works in, and one round that for its temporary files. Its own tools are then expected. */
  build?: { root: string; project: string; closer?: string[]; /** What this one build needs beside what every build of the tool does. */ env?: Record<string, string>; /** It is only asked about the project, and changes nothing. */ reads?: true; onTool: (name: string) => void };
}

export type AskResult = { ok: true } | { ok: false; why: AskFailure | "stopped"; /** The tool's own words. */ said?: string };

/** What is written to the tool. A tool that takes its instructions in its words is given the question alone. */
export function toolInput(tool: ToolSpec, system: string, prompt: string, pictures: DoorPicture[] = []): string {
  const text = noFileMarks(`${tool.first === undefined ? "" : `${tool.first}\n\n`}${tool.systemInArgs ? prompt : `${system}\n\n${prompt}`}`);
  if (tool.pictures === "input" && pictures.length > 0) {
    const content = [{ type: "text", text }, ...pictures.map((p) => ({ type: "image", source: { type: "base64", media_type: p.type, data: p.data } }))];
    return `${JSON.stringify({ type: "user", message: { role: "user", content }, parent_tool_use_id: null })}\n`;
  }
  return tool.input === "json-event" ? `${JSON.stringify({ event: "user", message: { content: text } })}\n` : text;
}

export function ask(o: AskOptions): Promise<AskResult> {
  return new Promise((resolve) => {
    if (o.signal?.aborted) { resolve({ ok: false, why: "stopped" }); return; }
    const folder = o.build?.root ?? mkdtempSync(join(tmpdir(), `agnti-ask-${process.pid}-`));
    // A project's folder belongs to whoever made it.
    const tidy = (): void => { if (o.build === undefined) try { rmSync(folder, { recursive: true, force: true }); } catch { /* the system clears its own temporary folder */ } };
    let child: ChildProcess;
    try {
      const pictures = o.pictures ?? [];
      // The folder is empty but for these, and goes away with them.
      const named = o.tool.pictures === null ? [] : pictures.map((p, i) => join(folder, `picture-${i + 1}.${ENDING[p.type]}`));
      if (o.tool.pictures === "files") named.forEach((path, i) => writeFileSync(path, Buffer.from(pictures[i]!.data, "base64"), { mode: 0o600 }));
      if (o.build !== undefined && o.tool.build === undefined) throw new Error("it does not build");
      const work = o.build?.reads === true ? o.tool.build!.reads ?? o.tool.build! : o.tool.build;
      const words = o.build === undefined ? o.tool.ask({ model: o.model, system: o.system, pictures: named, web: o.web ?? false }) : work!.words({ model: o.model, system: o.system, closer: o.build.closer === undefined ? undefined : [...o.build.closer, ...ownPlace(o.program)] });
      // Behind a wall of its own it starts itself again by the name it was started with, so that is its real one.
      const [program, ...argv] = [...(o.wall ?? []), o.build?.closer === undefined ? o.program : realName(o.program), ...words];
      child = spawn(program!, argv, {
        cwd: o.build?.project ?? folder, env: { ...toolEnv(o.tool, o.folders, folder, o.env), ...(o.build === undefined ? {} : { ...work!.env, ...o.build.env }) }, stdio: ["pipe", "pipe", "pipe"], detached: true,
      });
    } catch {
      // Refused before it began, for example while the tool is being updated.
      tidy();
      resolve({ ok: false, why: "failed" });
      return;
    }
    const family = new Family(child, folder);
    let over: AskResult | null = null;
    let closed = false;
    let chars = 0;
    let taken = 0;
    let errors = "";
    let opens = 0;
    let again = "";
    // One that was still trying when its time was over says why, where that is plain.
    const late = (): AskResult => { const why = again === "" ? "failed" : failureOf(again); return why === "failed" ? { ok: false, why: "timeout" } : failure(again); };
    let buffer = "";
    let finished = false;
    const read = lineReader(o.tool.reader);
    const decoder = new TextDecoder();

    // Once it is settled nothing more is waited for: not the program's end, and not a pipe that something still holds.
    const settle = (result: AskResult): void => { if (over !== null) return; over = result; end(null); };
    const total = setTimeout(() => settle(late()), o.totalMs ?? (o.web === true ? WEB_TOTAL_MS : TOTAL_MS));
    let quiet: ReturnType<typeof setTimeout>;
    const heard = (): void => {
      clearTimeout(quiet);
      quiet = setTimeout(() => settle(late()), o.quietMs ?? (o.web === true ? WEB_QUIET_MS : QUIET_MS));
    };
    // What it gives as its reason is what counts. The rest it prints is noise, and a number in it can look like a reason.
    const failure = (words: string): AskResult => {
      const said = saidBy(words) ?? saidBy(errors.trim().split("\n").at(-1) ?? ""), heardAs = failureOf(words.trim() === "" ? errors : words), why = heardAs === "failed" && opens > 0 ? "limit" : heardAs;
      // The moment itself stands behind the words, where it is known: words name it by a clock that may be another one's.
      const when = why === "limit" && opens > 0 && opens < 1e11 ? `(again at ${new Date(opens * 1000).toISOString()})` : null;
      const all = [said, when].filter((x) => x !== null).join(" ");
      return { ok: false, why, ...(all === "" ? {} : { said: all }) };
    };
    const onAbort = (): void => settle({ ok: false, why: "stopped" });

    const take = (line: string): void => { if (over === null && !finished) hear(read(line)); };
    const hear = (news: Heard[]): void => {
      const ends = news.some((h) => h.kind === "done");
      for (const h of news) {
        if (h.kind === "piece") {
          const text = h.text.slice(0, MAX_ANSWER - chars);
          chars += text.length;
          if (text !== "") o.onPiece(text);
          if (chars >= MAX_ANSWER) { finished = true; settle({ ok: true }); return; }
        } else if (h.kind === "took") {
          o.onTook?.(h.took);
          taken += worth(h.took);
          // Some say it only with the end. What is finished has been paid for, and is kept.
          if (!ends && taken > (o.most ?? Infinity)) { settle({ ok: false, why: "too-much" }); return; }
        } else if (h.kind === "searched") {
          // With the work on a project, the same names are how it runs a command behind its wall.
          if (o.build !== undefined && (h.tool === "exec" || h.tool === "wait")) { o.build.onTool(h.tool); continue; }
          // It was told not to. What it looked for may hold what it was given.
          if (o.web !== true) { settle({ ok: false, why: "used-a-tool", said: toolName(h.tool ?? "web_search") }); return; }
        } else if (h.kind === "reached") {
          const builds = o.tool.build;
          if (o.build === undefined || (h.refused !== true && (builds!.never.includes(h.tool) || builds!.only?.includes(h.tool) === false))) { settle({ ok: false, why: "used-a-tool", said: toolName(h.tool) }); return; }
          o.build.onTool(h.tool);
        }
        else if (h.kind === "again") again = h.words;
        else if (h.kind === "opens") opens = h.at;
        // AGNTI promises that an AI from a plan costs nothing beside the plan.
        else if (h.kind === "paid") { settle(failure("The usage limit of the plan is reached, and what comes now is charged beside it, so AGNTI stopped")); return; }
        else if (h.kind === "failed") { settle(failure(h.words)); return; }
        else if (h.kind === "done") { finished = true; settle(chars > 0 ? { ok: true } : { ok: false, why: "empty" }); return; }
      }
    };

    function end(code: number | null): void {
      if (closed) return;
      if (over === null) {
        const rest = buffer + decoder.decode();
        buffer = "";
        if (rest !== "") take(rest);
        if (code === 0 && over === null && !finished) hear(read.rest?.() ?? []);
        if (closed) return;
      }
      closed = true;
      clearTimeout(total);
      clearTimeout(quiet);
      o.signal?.removeEventListener("abort", onAbort);
      family.stop();
      letGo(child);
      tidy();
      if (over === null) over = code === 0 && chars > 0 ? { ok: true } : code === 0 ? { ok: false, why: "empty" } : failure("");
      resolve(over);
    }

    heard();
    o.signal?.addEventListener("abort", onAbort, { once: true });
    child.on("error", () => end(1));
    child.stdin!.on("error", () => { /* the program ended before it read everything; its end says why */ });
    child.stdout!.on("data", (chunk: Buffer) => {
      heard();
      buffer += decoder.decode(chunk, { stream: true });
      let at: number;
      while ((at = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 1);
        take(line);
      }
      if (buffer.length > MAX_LINE) settle({ ok: false, why: "failed" });
    });
    child.stderr!.on("data", (chunk: Buffer) => {
      heard();
      if (errors.length < KEEP_ERRORS) errors += plain(chunk.toString("utf8")).slice(0, KEEP_ERRORS - errors.length);
    });
    child.on("close", end);
    // What it printed last may still be on its way when it ends; a helper that holds the pipe is not waited for.
    child.on("exit", (code) => { setTimeout(() => end(code), 1_000).unref(); });
    child.stdin!.end(toolInput(o.tool, o.system, o.prompt, o.pictures));
  });
}

/** `wall` stands before the program. `signal` ends it early. */
export interface Short { wall?: string[]; signal?: AbortSignal }

/** `output` is all that it printed, `said` only what it gave as its answer, and `aside` what it said beside that. `late` when it was ended because it took too long; `code` is what it ended with by itself. */
export interface Shortly { ok: boolean; output: string; said: string; aside: string; late: boolean; code: number | null }
const NOTHING: Shortly = { ok: false, output: "", said: "", aside: "", late: false, code: null };

/** Runs one of the tool's own short commands and gives what it printed. */
export function shortRun(tool: ToolSpec, program: string, argv: string[], folders: string[], o: Short & { ms?: number; folder?: string } = {}): Promise<Shortly> {
  return new Promise((resolve) => {
    const { wall = [], signal } = o;
    if (signal?.aborted) { resolve(NOTHING); return; }
    // A folder of its own is what a helper is known by that goes on after the command has ended.
    const tmp = o.folder ?? mkdtempSync(join(tmpdir(), `agnti-ask-${process.pid}-`));
    const tidy = (): void => { if (o.folder === undefined) try { rmSync(tmp, { recursive: true, force: true }); } catch { /* the system clears its own temporary folder */ } };
    let child: ChildProcess;
    const [first, ...rest] = [...wall, program, ...argv];
    try { child = spawn(first!, rest, { cwd: tmp, env: toolEnv(tool, folders, tmp), stdio: ["ignore", "pipe", "pipe"], detached: true }); } catch { tidy(); resolve(NOTHING); return; }
    const family = new Family(child, tmp);
    let output = "", said = "", aside = "", late = false;
    const add = (chunk: Buffer): string => { const text = chunk.toString("utf8"); if (output.length < 100_000) output += text; return text; };
    const timer = setTimeout(() => { late = true; end(false); }, o.ms ?? 15_000);
    const stopped = (): void => end(false);
    signal?.addEventListener("abort", stopped, { once: true });
    child.stdout!.on("data", (chunk: Buffer) => { const text = add(chunk); if (said.length < 100_000) said += text; });
    child.stderr!.on("data", (chunk: Buffer) => { const text = add(chunk); if (aside.length < 10_000) aside += text; });
    let told = false;
    function end(ok: boolean, code: number | null = null): void { if (told) return; told = true; clearTimeout(timer); signal?.removeEventListener("abort", stopped); family.stop(); letGo(child); tidy(); resolve({ ok, output, said, aside, late, code }); }
    child.on("error", () => end(false));
    child.on("close", (code) => end(code === 0, code));
    child.on("exit", (code) => { setTimeout(() => end(code === 0, code), 500).unref(); });
  });
}

export async function signedIn(tool: ToolSpec, program: string, folders: string[], o: Short = {}): Promise<SignedIn> {
  if (tool.status === null) return { signedIn: null, billed: null, plan: null };
  const { ok, output } = await shortRun(tool, program, tool.status.argv, folders, o);
  return readStatus(tool.status.reader, output, ok);
}

/** The models of the owner's plan, as the tool lists them. There are none while nobody is signed in to it. */
export async function planModels(tool: ToolSpec, program: string, folders: string[], o: Short = {}): Promise<string[]> {
  if (tool.planOnly === undefined) return [];
  const { ok, output } = await shortRun(tool, program, tool.planOnly.list, folders, { ...o, ms: 9_000 });
  const { models } = tool.planOnly;
  return ok ? [...new Set(plain(output.replace(/\r?\n/g, " ")).split(/\s+/).filter((m) => m.startsWith(models) && /^[\w./:-]{1,100}$/.test(m)))].slice(0, 50) : [];
}

/** Links as a terminal hides them behind other words, which would run into the words after them. */
const HIDDEN_LINK = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;

/** The company's own address in what a tool printed, once the whole of it is there. */
export function readSignInPage(output: string, hosts: string[]): string | null {
  for (const m of plain(output.replace(HIDDEN_LINK, "")).matchAll(/https:\/\/[^\s"'<>]+(?=\s)/g)) {
    try {
      const u = new URL(m[0]);
      if (hosts.includes(u.hostname) && u.username === "" && u.port === "" && u.href.length <= 4_000) return u.href;
    } catch { /* not an address */ }
  }
  return null;
}
/** What a company's page gives to be pasted back: one word, with none of the marks that a shell or a terminal reads. */
export const PASTED = /^[A-Za-z0-9._~#%&=?/:+-]{4,2000}$/;

/** The models of the server on this computer, without those that answer from a company's, and those that can't answer. */
export async function modelsHere(port: number, signal?: AbortSignal): Promise<string[]> {
  const late = AbortSignal.timeout(2_000);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/v1/models`, { redirect: "error", signal: signal === undefined ? late : AbortSignal.any([signal, late]) });
    const v = await res.json() as { data?: { id?: unknown }[] };
    return res.ok && Array.isArray(v.data) ? v.data.flatMap((m) => (typeof m.id === "string" && /^[\w./:-]{1,100}$/.test(m.id) && !/(?:^|[:/_-])cloud$/i.test(m.id) && !/embed|rerank/i.test(m.id) ? [m.id] : [])).slice(0, 50) : [];
  } catch { return []; }
}

export interface SignInCode { url: string; code: string }

/** The address and the short code in what a tool printed, only when the address is one of the company's own. */
export function readSignInCode(output: string, hosts: string[]): SignInCode | null {
  const text = plain(output);
  let url: string | null = null;
  for (const m of text.matchAll(/https:\/\/[^\s"'<>]+/g)) {
    try {
      const u = new URL(m[0]);
      if (hosts.includes(u.hostname) && u.username === "" && u.port === "") { url = u.href; break; }
    } catch { /* not an address */ }
  }
  const code = /(?:^|\s)([A-Z0-9]{4}-[A-Z0-9]{4,5})(?=\s|$)/m.exec(text)?.[1];
  return url !== null && code !== undefined ? { url, code } : null;
}
