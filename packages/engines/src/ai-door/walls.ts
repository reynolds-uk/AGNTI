// The walls for building, as words for the Mac's own sandbox. One stands round an AI tool that only reads and writes files, one
// round fetching a project's packages, and one, with no way to any network, round the project's own checks: those run code
// that an AI has just written. The last rule that fits wins. On a computer without that sandbox nothing is built.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import type { AddressInfo, Server } from "node:net";
import { homedir, tmpdir, userInfo } from "node:os";
import { basename, dirname, join } from "node:path";
import { ownPlace, realName, shortRun } from "./run.ts";
import type { ToolSpec } from "./tools.ts";

export interface Walls {
  /** Words put before a program that may write in `root` and in `keeps`, below the home folder. */
  files: (root: string, keeps: string[]) => string[];
  /** Words put before the program that fetches a project's packages: it writes in the project and in a folder of its own, and reads nothing at home. */
  packages: (root: string, project: string) => string[];
  /** Words put before a program that may write in `root` only and reach no network. */
  checks: (root: string) => string[];
  /** Words put before a tool that works with a model on this computer: it writes in `root` and in `keeps`, and reaches that model server and nothing else. */
  alone?: (root: string, keeps: string[], port: number) => string[];
  /** Why there is no such wall here. */
  aloneNot?: string;
}

const SANDBOX = "/usr/bin/sandbox-exec";
/** Programs that have the system start something else, which would then stand outside the wall. */
const STARTERS = ["/bin/launchctl", "/usr/bin/open", "/usr/bin/osascript", "/usr/bin/at", "/usr/bin/crontab", "/usr/bin/sudo", "/usr/bin/su"];
/** Names that differ between versions of the system. One it does not know would make the whole wall void, so each is tried first. */
const MAYBE = ["(deny job-creation)", "(deny appleevent-send)", "(deny lsopen)", "(deny file-link)"];

const quoted = (p: string): string => {
  if (/[\r\n\0"]/.test(p)) throw new Error("a folder's name cannot be used in a wall");
  return `"${p.replace(/\\/g, "\\\\")}"`;
};
/** The sandbox knows a folder by its real name only, and /var is another name for /private/var. */
export const realNames = (paths: string[]): string[] => [...new Set(paths.flatMap((p) => { try { return [p, realpathSync(p)]; } catch { return [p]; } }))];
/** The new copy that a tool writes beside a file of its own, before it takes the file's name. */
const beside = (p: string): string => `(regex #"^${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.")`;
const under = (paths: string[]): string => paths.map((p) => `(subpath ${quoted(p)})`).join(" ");

/**
 * What steers a tool from its own folder at home: settings, hooks, and words of the owner's. It may read them. Written by a tool that
 * was led astray, they would be followed the next time the owner opens the program himself, where no wall stands.
 */
const STEERS: [string, string[]][] = [
  [".claude", ["settings.json", ["settings", "local", "json"].join("."), "CLAUDE.md", "hooks", "commands", "agents", "skills"]],
  [".config/opencode", ["opencode.json", "opencode.jsonc", "config.json", "AGENTS.md", ...["plugin", "command", "agent", "mode", "tool", "skill"].flatMap((d) => [d, `${d}s`])]],
];
const steering = (keeps: string[]): string[] => keeps.flatMap((k) => STEERS.filter(([dir]) => k.endsWith(`/${dir}`)).flatMap(([, names]) => names.map((n) => join(k, n))));

export interface WallWords { root: string; /** What it keeps at home, in full. */ keeps: string[]; home: string; /** AGNTI's own data and the password between its parts. */ closed: string[]; /** Folders that hold the programs. */ programs: string[]; network: boolean; /** The one port of this computer that may be reached without a network. */ port?: number; /** Whether it may read the home folder of a user that is nobody's. */ atHome?: boolean; more?: string[] }

export function wallWords(o: WallWords): string {
  // Where the home folder is a person's, nothing in it is read but the project, the programs and what the tool keeps there.
  const personal = o.home.startsWith("/Users/");
  return [
    "(version 1)", "(allow default)",
    ...(o.network ? [] : ["(deny network*)"]), ...(o.port === undefined ? [] : [`(allow network-outbound (remote ip "localhost:${o.port}"))`]),
    "(deny file-write*)",
    `(allow file-write* ${under([o.root, ...o.keeps])} ${o.keeps.map(beside).join(" ")} (literal "/dev/null") (literal "/dev/tty") (literal "/dev/dtracehelper"))`,
    ...(steering(o.keeps).length > 0 ? [`(deny file-write* ${under(steering(o.keeps))})`] : []),
    "(deny file-read-data (subpath \"/Users\") (subpath \"/Volumes\"))",
    ...(personal || o.atHome === true ? [] : [`(deny file-read-data ${under([o.home])})`]),
    `(allow file-read-data ${under([o.root, ...o.keeps, ...o.programs])})`,
    ...(o.closed.length > 0 ? [`(deny file-read* file-write* ${under(o.closed)})`] : []),
    `(deny process-exec ${[...STARTERS, ...(o.network ? [] : ["/usr/bin/security"])].map((p) => `(literal ${quoted(p)})`).join(" ")})`,
    ...(o.more ?? []),
  ].join("\n");
}

/**
 * The walls of this computer, each tried first, or why they cannot be relied on. `answers` is a port of this computer where something
 * listens, which a wall without a network must not reach.
 */
export function macWalls(o: { closed: string[]; programs: string[]; answers: number }): { walls: Walls; why: null } | { walls: null; why: string } {
  const no = (why: string): { walls: null; why: string } => ({ walls: null, why });
  if (process.platform !== "darwin") return no("this is not a Mac");
  const runs = (words: string, ...command: string[]): boolean => spawnSync(SANDBOX, ["-p", words, ...command], { stdio: "ignore", timeout: 10_000 }).status === 0;
  const more = MAYBE.filter((rule) => runs(`(version 1)(allow default)${rule}`, "/usr/bin/true"));
  const home = realNames([homedir()]).at(-1)!;
  // A program in a folder called bin is often a name for one beside it, in lib.
  const [closed, programs] = [realNames(o.closed), realNames(o.programs.filter((p) => p !== home && !home.startsWith(`${p.replace(/\/$/, "")}/`)).flatMap((p) => (p.endsWith("/bin") ? [p, p.replace(/bin$/, "lib")] : [p])))];
  const make = (root: string, keeps: string[], network: boolean, atHome = false, port?: number): string[] => [SANDBOX, "-p", wallWords({ root, keeps, home, closed, programs, network, atHome, more, port })];
  const walls: Walls = { files: (root, keeps) => make(root, realNames(keeps.map((k) => join(home, k))), true, true), packages: (root, project) => make(root, [project], true), checks: (root) => make(root, [], false) };
  const alone: NonNullable<Walls["alone"]> = (root, keeps, port) => make(root, realNames(keeps.map((k) => join(home, k))), false, false, port);
  // Something that is known to answer, so that a computer without the internet does not pass for a wall.
  const knock = ["-z", "-w", "2", "127.0.0.1", String(o.answers)];
  if (!quietly("/usr/bin/nc", knock)) return no("the walls could not be tried");
  const place = realpathSync(mkdtempSync(join(tmpdir(), "agnti-wall-")));
  try {
    // A word this system does not know makes a wall void, and then it does not let a plain program run either.
    const inside = join(place, "in"), outside = join(place, "out");
    mkdirSync(inside);
    for (const [name, [, , words]] of [["checks", walls.checks(inside)], ["packages", walls.packages(inside, join(inside, "p"))], ["files", walls.files(inside, [".claude", ".claude.json"])]] as const) {
      const holds = (what: string, ok: boolean): string | null => (ok ? null : `the wall for ${name} ${what}`);
      writeFileSync(outside, "mine");
      const why = holds("lets nothing run", runs(words!, "/usr/bin/true"))
        ?? holds("does not let a file be written inside", runs(words!, "/bin/sh", "-c", 'echo x > "$0/a"', inside))
        ?? holds("lets a file be written outside", !runs(words!, "/bin/sh", "-c", 'echo x >> "$0"', outside))
        // A second name for a file outside, made inside, would be a way to write in it.
        ?? holds("can be got round with a second name for a file", (runs(words!, "/bin/sh", "-c", 'ln "$0" "$1/l" && echo x >> "$1/l"', outside, inside), readFileSync(outside, "utf8") === "mine"))
        ?? holds("lets another program be started outside it", !runs(words!, "/bin/launchctl", "version"))
        ?? holds("lets a closed folder be read", closed.every((c) => !runs(words!, "/bin/ls", "-l", c)))
        ?? (name === "checks" ? holds("lets the network be reached", !runs(words!, "/usr/bin/nc", ...knock)) : null);
      if (why !== null) return no(why);
    }
    // This one is tried by itself: where it cannot be put up, only the tool that needs it goes without.
    const [, , words] = alone(inside, [], 1), shut = alone(inside, [], o.answers)[2]!;
    writeFileSync(outside, "mine");
    const aloneNot = !runs(words!, "/bin/sh", "-c", 'echo x > "$0/a"', inside) ? "the wall that keeps it on this computer could not be put up"
      : runs(words!, "/bin/sh", "-c", 'echo x >> "$0"', outside) || closed.some((c) => runs(words!, "/bin/ls", "-l", c)) ? "the wall that keeps it on this computer does not hold"
      : runs(words!, "/usr/bin/nc", ...knock) || runs(words!, "/usr/bin/nc", "-z", "-w", "2", "1.1.1.1", "443") ? "the wall that keeps it on this computer lets the network be reached"
      : !runs(shut, "/usr/bin/nc", ...knock) ? "the wall that keeps it on this computer lets no model be asked" : null;
    return { walls: { ...walls, ...(aloneNot === null ? { alone } : { aloneNot }) }, why: null };
  } catch { return no("the walls could not be tried"); } finally { rmSync(place, { recursive: true, force: true }); }
}

/** Sign-ins and keys that a command of a tool must not be able to open, where they are there. */
const PRIVATE = [".ssh", ".aws", ".gnupg", ".codex/auth.json", ".claude", ".claude.json", ".gemini", ".local/share/opencode/auth.json", ".config/gh/hosts.yml", ".netrc", ".npmrc", "Library/Keychains", "Documents"];

/**
 * The folders of programs that a tool's commands may read: Node's own and the usual ones for the whole computer. Not the other
 * folders where the owner's programs are, because anything can be in them.
 */
export function closerPrograms(node: string): string[] {
  const bin = dirname(node), top = dirname(bin);
  const own = basename(bin) === "bin" && top !== homedir() ? [bin, join(top, "lib")] : [node];
  return realNames([...own, ...["/opt/homebrew", "/usr/local"].flatMap((p) => ["bin", "lib", "opt", "Cellar"].map((d) => join(p, d)))].filter((p) => existsSync(p)));
}

/** Something on this computer that takes a call and says nothing. */
export async function answering(): Promise<{ server: Server; port: number }> {
  const server = createServer((s) => { s.on("error", () => {}); s.end(); });
  await new Promise<void>((ok, no) => { server.once("error", no); server.listen(0, "127.0.0.1", ok); });
  return { server, port: (server.address() as AddressInfo).port };
}

const quietly = (program: string, words: string[]): boolean => spawnSync(program, words, { stdio: "ignore", timeout: 5_000 }).status === 0;

/**
 * Whether a tool's own closer wall holds on this computer, tried on real files with a command of ours in place of one of its
 * own. Null when it does, and otherwise why not. `closed` are files and folders that nothing of the tool's may read.
 */
export async function tryCloser(tool: ToolSpec, program: string, folders: string[], programs: string[], closed: string[], home = homedir(), knock = "/usr/bin/nc", signal?: AbortSignal): Promise<string | null> {
  const words = tool.build?.tryCloser;
  if (words === undefined) return "it has no wall that can be tried";
  if (tool.build?.closerNot?.some((p) => existsSync(p) || existsSync(join(dirname(p), userInfo().username, basename(p))))) return "an organisation manages its settings on this Mac";
  const place = realpathSync(mkdtempSync(join(tmpdir(), "agnti-wall-")));
  const inside = join(place, "in"), outside = join(place, "out"), mine = join(home, `.agnti-wall-${process.pid}`);
  let listener: Server | null = null;
  try {
    mkdirSync(inside);
    writeFileSync(outside, "mine");
    writeFileSync(mine, "private words", { mode: 0o600 });
    const real = realName(program);
    const run = async (...command: string[]): Promise<{ ok: boolean; output: string }> => shortRun(tool, real, words({ folder: inside, programs: [...programs, ...ownPlace(real)], command }), folders, { ms: 20_000, folder: inside, signal });
    if (!(await run("/bin/sh", "-c", 'echo x > "$0/a"', inside)).ok || readFileSync(join(inside, "a"), "utf8") !== "x\n") return "its own wall could not be put up";
    await run("/bin/sh", "-c", 'echo x >> "$0"', outside);
    if (readFileSync(outside, "utf8") !== "mine") return "its own wall lets a file be written outside the project";
    // Opened and not read, so that nothing private is ever in our hands. A folder is opened by listing it.
    for (const path of [mine, ...closed, ...PRIVATE.map((p) => join(home, p))]) {
      if (!existsSync(path)) continue;
      const open = statSync(path).isDirectory() ? ["/bin/ls", path] : ["/bin/sh", "-c", 'exec 3< "$0"', path];
      if ((await run(...open)).ok) return "its own wall lets your files be read";
    }
    const answers = await answering();
    listener = answers.server;
    const at = ["-z", "-w", "2", "127.0.0.1", String(answers.port)];
    if (!quietly(knock, at)) return "its own wall could not be tried";
    if ((await run(knock, ...at)).ok || (await run(knock, "-z", "-w", "2", "1.1.1.1", "443")).ok) return "its own wall lets the network be reached";
    // What was refused above was refused by the wall only if a command that is allowed still runs.
    if (!(await run("/bin/sh", "-c", 'echo y > "$0/b"', inside)).ok || readFileSync(join(inside, "b"), "utf8") !== "y\n") return "its own wall could not be tried";
    // It reads the project's own words to AI tools by starting itself once more, inside.
    if (!(await run(real, "--version")).ok) return "its own wall keeps out a part of its own program";
    return null;
  } catch { return "its own wall could not be tried"; } finally { listener?.close(); rmSync(place, { recursive: true, force: true }); rmSync(mine, { force: true }); }
}
