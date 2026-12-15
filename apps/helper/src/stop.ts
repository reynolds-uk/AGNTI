// R4: "stopped" means all four: no process, no socket, no file outside the job folder, home deleted.
import type { HelperConfig } from "./config.ts";
import type { System } from "./system.ts";

export interface StopReport {
  verified: boolean;
  tookMs: number;
  points: { processes: boolean; sockets: boolean; filesOutside: boolean; homeDeleted: boolean };
  left: string[];
}

export async function verifiedStop(c: HelperConfig, sys: System, user: string, uid: number, jobDir: string): Promise<StopReport> {
  const p = (cmd: string, args: string[]) => sys.run(c.privileged[0], [...c.privileged.slice(1), cmd, ...args], { timeoutMs: 5000 });
  const started = sys.now();

  // Kill everything the user owns, then end the user's launchd session (it holds distnoted and its kind).
  await p("/usr/bin/pkill", ["-KILL", "-U", String(uid)]);
  await p("/bin/launchctl", ["bootout", `user/${uid}`]);
  await p("/bin/rm", ["-rf", "--", `${jobDir}/home`]);

  let points = { processes: false, sockets: false, filesOutside: false, homeDeleted: false };
  const left: string[] = [];
  for (;;) {
    left.length = 0;
    const procs = await p("/usr/bin/pgrep", ["-U", String(uid), "-l"]);
    // pgrep: exit 1 means none found; anything else (2, 3, no exit) is a broken check, not a clean one.
    const noProcs = procs.code === 1 && procs.stdout.trim() === "";
    if (!noProcs) left.push(`process: ${procs.stdout.trim() || procs.stderr.trim() || "check failed"}`);

    const socks = await p("/usr/sbin/lsof", ["-nP", "-a", "-u", String(uid), "-i"]);
    const noSocks = socks.code === 1 && socks.stdout.trim() === "";
    if (!noSocks) left.push(`socket: ${socks.stdout.split("\n").slice(1, 3).join("; ") || socks.stderr.trim() || "check failed"}`);

    const sweep = await p("/usr/bin/find", [...c.sweepRoots, "-xdev", "-user", String(uid), "!", "-path", `${jobDir}/*`, "!", "-path", jobDir, "-print"]);
    const files = sweep.stdout.split("\n").filter(Boolean);
    // find exits 1 when some folders cannot be read; as root that should not happen, so it counts as broken.
    const noFiles = sweep.code === 0 && files.length === 0;
    if (!noFiles) left.push(`file: ${files.slice(0, 3).join(", ") || sweep.stderr.trim() || "check failed"}`);

    const home = await p("/bin/test", ["-e", `${jobDir}/home`]);
    const homeGone = home.code === 1;
    if (!homeGone) left.push("home: still there");

    points = { processes: noProcs, sockets: noSocks, filesOutside: noFiles, homeDeleted: homeGone };
    const verified = noProcs && noSocks && noFiles && homeGone;
    const took = sys.now() - started;
    if (verified || took >= c.stopWithinMs) return { verified, tookMs: took, points, left: [...left] };
    if (!noProcs) await p("/usr/bin/pkill", ["-KILL", "-U", String(uid)]);
    await sys.sleep(250);
  }
}
