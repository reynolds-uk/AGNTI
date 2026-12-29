// The walls for building, as words for the Mac's own sandbox. One stands round an AI tool that only reads and writes files, one
// round fetching a project's packages, and one, with no way to any network, round the project's own checks: those run code
// that an AI has just written. The last rule that fits wins. On a computer without that sandbox nothing is built.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

export interface Walls {
  /** Words put before a program that may write in `root` and in `keeps`, below the home folder. */
  files: (root: string, keeps: string[]) => string[];
  /** Words put before the program that fetches a project's packages: it writes in the project and in a folder of its own, and reads nothing at home. */
  packages: (root: string, project: string) => string[];
  /** Words put before a program that may write in `root` only and reach no network. */
  checks: (root: string) => string[];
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

export interface WallWords { root: string; /** What it keeps at home, in full. */ keeps: string[]; home: string; /** AGNTI's own data and the password between its parts. */ closed: string[]; /** Folders that hold the programs. */ programs: string[]; network: boolean; /** Whether it may read the home folder of a user that is nobody's. */ atHome?: boolean; more?: string[] }

export function wallWords(o: WallWords): string {
  // Where the home folder is a person's, nothing in it is read but the project, the programs and what the tool keeps there.
  const personal = o.home.startsWith("/Users/");
  return [
    "(version 1)", "(allow default)",
    ...(o.network ? [] : ["(deny network*)"]),
    "(deny file-write*)",
    `(allow file-write* ${under([o.root, ...o.keeps])} ${o.keeps.map(beside).join(" ")} (literal "/dev/null") (literal "/dev/tty") (literal "/dev/dtracehelper"))`,
    "(deny file-read-data (subpath \"/Users\") (subpath \"/Volumes\"))",
    ...(personal || o.atHome === true ? [] : [`(deny file-read-data ${under([o.home])})`]),
    `(allow file-read-data ${under([o.root, ...o.keeps, ...o.programs])})`,
    ...(o.closed.length > 0 ? [`(deny file-read* file-write* ${under(o.closed)})`] : []),
    `(deny process-exec ${[...STARTERS, ...(o.network ? [] : ["/usr/bin/security"])].map((p) => `(literal ${quoted(p)})`).join(" ")})`,
    ...(o.more ?? []),
  ].join("\n");
}

/** The walls of this computer, each tried first, or why they cannot be relied on. */
export function macWalls(o: { closed: string[]; programs: string[] }): { walls: Walls; why: null } | { walls: null; why: string } {
  const no = (why: string): { walls: null; why: string } => ({ walls: null, why });
  if (process.platform !== "darwin") return no("this is not a Mac");
  const runs = (words: string, ...command: string[]): boolean => spawnSync(SANDBOX, ["-p", words, ...command], { stdio: "ignore", timeout: 10_000 }).status === 0;
  const more = MAYBE.filter((rule) => runs(`(version 1)(allow default)${rule}`, "/usr/bin/true"));
  const home = realNames([homedir()]).at(-1)!;
  // A program in a folder called bin is often a name for one beside it, in lib.
  const [closed, programs] = [realNames(o.closed), realNames(o.programs.flatMap((p) => (p.endsWith("/bin") ? [p, p.replace(/bin$/, "lib")] : [p])))];
  const make = (root: string, keeps: string[], network: boolean, atHome = false): string[] => [SANDBOX, "-p", wallWords({ root, keeps, home, closed, programs, network, atHome, more })];
  const walls: Walls = { files: (root, keeps) => make(root, realNames(keeps.map((k) => join(home, k))), true, true), packages: (root, project) => make(root, [project], true), checks: (root) => make(root, [], false) };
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
        ?? (name === "checks" ? holds("lets the network be reached", !runs(words!, "/usr/bin/nc", "-z", "-w", "2", "1.1.1.1", "443")) : null);
      if (why !== null) return no(why);
    }
    return { walls, why: null };
  } catch { return no("the walls could not be tried"); } finally { rmSync(place, { recursive: true, force: true }); }
}
