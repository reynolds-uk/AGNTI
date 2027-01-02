// A copy of the notes on another disk, every night, once the owner has said which disk. The copy beside the notes helps when a file is
// damaged, and this one when the whole disk is. AGNTI writes only in a folder of its own there, and takes away only its own files.
// The folder has a mark of this AGNTI in its name: another one, or the one on a computer that broke, may have copies on the same disk.
import { randomBytes } from "node:crypto";
import { accessSync, constants, lstatSync, mkdirSync, readdirSync, realpathSync, rmSync, statSync, statfsSync } from "node:fs";
import { homedir, platform, userInfo } from "node:os";
import { basename, join } from "node:path";
import { readPrivate, writePrivate } from "../ais/store.ts";

export const DISK_FOLDER = "AGNTI backups";
export const COPIES_KEPT = 14;
const HOUR = 60 * 60_000;
const OWN = /^record-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})\.sqlite$/;

export interface Disk { path: string; name: string; /** Bytes that are free on it. */ free: number }
export interface DiskState { /** The disk that was chosen. */ disk: string | null; name: string | null; here: boolean; lastAt: string | null; problem: string | null; copies: number }

/** Where a system puts the disks that are not its own. */
function places(): string[] {
  if (platform() === "darwin") return ["/Volumes"];
  let me = "";
  try { me = userInfo().username; } catch { /* no name */ }
  return [...(me === "" ? [] : [`/media/${me}`, `/run/media/${me}`]), "/mnt"];
}

/** The disks that are there, apart from the one the notes are on. */
export function disksHere(dataDir: string, roots: readonly string[] = places()): Disk[] {
  const own = statSync(dataDir).dev, home = (() => { try { return statSync(homedir()).dev; } catch { return own; } })();
  const found = roots.flatMap((root): Disk[] => {
    let names: string[] = [];
    try { names = readdirSync(root); } catch { return []; }
    return names.flatMap((name): Disk[] => {
      const path = join(root, name);
      try {
        // A link here leads to the computer's own disk, and one that only shares a name with a disk is not one.
        if (name.startsWith(".") || lstatSync(path).isSymbolicLink()) return [];
        const s = statSync(path);
        if (!s.isDirectory() || s.dev === own || s.dev === home || s.dev === statSync(root).dev) return [];
        accessSync(path, constants.W_OK);
        const room = statfsSync(path);
        return [{ path: realpathSync(path), name, free: Number(room.bavail) * Number(room.bsize) }];
      } catch { return []; }
    });
  });
  return found.slice(0, 20);
}

export interface DiskCopyDeps { dataDir: string; now: () => Date; busy: () => boolean; /** For the tests: the disks that are there. */ disks?: () => Disk[] }

export class DiskCopy {
  private readonly d: DiskCopyDeps;
  private readonly file: string;
  private chosen: string | null = null;
  private mark: string | null = null;
  private tried: number | null = null;
  private problem: string | null = null;

  constructor(d: DiskCopyDeps) {
    this.d = d;
    this.file = join(d.dataDir, "backups", "other-disk.json");
    try { const v = JSON.parse(readPrivate(this.file, 8_192)) as { version?: unknown; disk?: unknown; mark?: unknown }; if (v.version === 1) { if (typeof v.mark === "string" && /^[0-9a-f]{8}$/.test(v.mark)) this.mark = v.mark; if (typeof v.disk === "string" && v.disk.startsWith("/")) this.keep(v.disk); } } catch { /* None was chosen. */ }
  }

  /** The mark is made once, and stays when another disk is chosen. */
  private keep(disk: string | null): void {
    const mark = this.mark ?? randomBytes(4).toString("hex");
    if (this.mark === null || disk !== this.chosen) writePrivate(this.file, `${JSON.stringify({ version: 1, disk, mark })}\n`);
    this.mark = mark;
    this.chosen = disk;
  }

  disks(): Disk[] { return this.d.disks === undefined ? disksHere(this.d.dataDir) : this.d.disks(); }
  private folder(): string | null { return this.chosen === null || this.mark === null ? null : join(this.chosen, DISK_FOLDER, `from ${this.mark}`); }
  private copies(): { file: string; at: number }[] {
    const folder = this.folder();
    if (folder === null) return [];
    try { return readdirSync(folder).flatMap((file) => { const m = OWN.exec(file); return m === null ? [] : [{ file, at: new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])).getTime() }]; }).sort((a, b) => b.at - a.at); } catch { return []; }
  }
  state(disks: readonly Disk[] = this.disks()): DiskState {
    const all = this.copies(), last = all.find((c) => c.at <= this.d.now().getTime());
    return { disk: this.chosen, name: this.chosen === null ? null : basename(this.chosen), here: this.chosen !== null && disks.some((x) => x.path === this.chosen), lastAt: last === undefined ? null : new Date(last.at).toISOString(), problem: this.problem, copies: all.length };
  }

  /** Only a disk that is there can be chosen. Null stops it, and leaves the copies where they are. */
  choose(path: string | null): boolean {
    if (path !== null && !this.disks().some((x) => x.path === path)) return false;
    this.keep(path);
    this.problem = null;
    this.tried = null;
    return true;
  }

  /** Makes one now. What went wrong is kept in plain words, for the page. */
  async make(): Promise<boolean> {
    const folder = this.folder();
    if (folder === null) return false;
    const now = this.d.now();
    this.tried = now.getTime();
    // Looked for among the disks each time: with the disk away, its folder could be an ordinary one on the computer's own disk.
    if (!this.disks().some((x) => x.path === this.chosen)) { this.problem = "The disk isn't connected."; return false; }
    const last = this.copies()[0];
    // A second one in the same minute would have the same name, and hold the same.
    if (last !== undefined && now.getTime() >= last.at && now.getTime() - last.at < 60_000) return true;
    try {
      const { backupRecord } = await import("./backup-cli.ts");
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const made = backupRecord(this.d.dataDir, folder, now);
      if (!made.ok) { rmSync(made.file, { force: true }); this.problem = "The copy was not whole, so it was taken away again. The older ones are still there."; return false; }
      this.problem = null;
      for (const old of this.copies().filter((c) => c.at <= now.getTime()).slice(COPIES_KEPT)) rmSync(join(folder, old.file), { force: true });
      return true;
    } catch (e) {
      const code = (e as { code?: string } | null)?.code;
      this.problem = code === "EACCES" || code === "EPERM" ? "AGNTI may not write on that disk. On a Mac, allow it under System Settings, Privacy and Security, Files and Folders." : code === "ENOSPC" || /free space/.test(e instanceof Error ? e.message : "") ? "There is not enough room on that disk." : "The copy could not be made there.";
      return false;
    }
  }

  due(): boolean {
    if (this.chosen === null) return false;
    const now = this.d.now();
    if (this.tried !== null && now.getTime() >= this.tried && now.getTime() - this.tried < HOUR) return false;
    const last = this.copies().find((c) => c.at <= now.getTime());
    if (last === undefined) return true;
    const age = now.getTime() - last.at;
    return age >= 36 * HOUR || (age >= 20 * HOUR && now.getHours() >= 4 && now.getHours() < 7);
  }
  /** Called every minute. */
  async tick(): Promise<void> { if (this.due() && !this.d.busy()) await this.make(); }
}
