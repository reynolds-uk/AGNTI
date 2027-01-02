// A copy of the record every night, made by AGNTI itself beside it. It helps when the record is damaged or something was lost in
// it. It does not help when the disk is gone: for that the owner keeps a backup elsewhere, and System shows the two apart.
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { basename, join } from "node:path";

/** How many are kept. Only files with the name that is given here, in this folder, are ever taken away. */
export const NIGHTS_KEPT = 7;
const HOUR = 60 * 60_000;
const OWN = /^nightly-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})\.sqlite$/;
const folderOf = (dataDir: string): string => join(dataDir, "backups");

/** The ones that are there with the time in their names, the newest first. */
function nights(dataDir: string): { file: string; at: number }[] {
  let names: string[] = [];
  try { names = readdirSync(folderOf(dataDir)); } catch { /* None was made yet. */ }
  return names.flatMap((file) => { const m = OWN.exec(file); return m === null ? [] : [{ file, at: new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])).getTime() }]; }).sort((a, b) => b.at - a.at);
}

/** When the last one was made. One from after now was made while the clock was wrong. */
export function lastNightly(dataDir: string, now: number): string | null {
  const last = nights(dataDir).find((n) => n.at <= now);
  return last === undefined ? null : new Date(last.at).toISOString();
}

export interface NightlyDeps { dataDir: string; now: () => Date; /** An answer is being written, which this would hold up. */ busy: () => boolean; /** When the record was begun, as its file says. */ begun?: () => number }

const begunAt = (dataDir: string): number => { const s = statSync(join(dataDir, "record.sqlite")); return s.birthtimeMs || s.ctimeMs; };

export class NightlyBackup {
  private readonly d: NightlyDeps;
  private tried: number | null = null;

  constructor(d: NightlyDeps) { this.d = d; }

  /** Early in the morning, or at any hour when the last is a day and a half old: a computer can be asleep every night, or off. */
  due(): boolean {
    const now = this.d.now(), last = lastNightly(this.d.dataDir, now.getTime());
    // One that did not work is not tried again every minute.
    if (this.tried !== null && now.getTime() >= this.tried && now.getTime() - this.tried < HOUR) return false;
    const early = now.getHours() >= 4 && now.getHours() < 7;
    if (last !== null) { const age = now.getTime() - Date.parse(last); return age >= 36 * HOUR || (age >= 20 * HOUR && early); }
    // The first: by the age of the record, and not by when AGNTI was started, which may be every morning.
    try { return early || now.getTime() - (this.d.begun?.() ?? begunAt(this.d.dataDir)) >= 24 * HOUR; } catch { return false; }
  }

  /** Called every minute. Gives the name of the copy it made. */
  async tick(): Promise<string | null> {
    return !this.due() || this.d.busy() ? null : this.make();
  }

  /** How many there are. */
  count(): number { return nights(this.d.dataDir).length; }

  /** Makes one now, and takes the oldest away. */
  async make(): Promise<string> {
    const { dataDir } = this.d, now = this.d.now(), folder = folderOf(dataDir);
    // A second one in the same minute would have the same name, and hold the same.
    const same = nights(dataDir).find((n) => n.at <= now.getTime() && now.getTime() - n.at < 60_000);
    if (same !== undefined) return same.file;
    this.tried = now.getTime();
    const { backupRecord } = await import("./backup-cli.ts");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const made = backupRecord(dataDir, folder, now, "nightly");
    const file = basename(made.file);
    if (!made.ok) {
      // Nobody should come to rely on it, and the older ones stay.
      rmSync(made.file, { force: true });
      throw new Error("The copy was not whole. Your notes may be damaged: see Restore in the guide's page on backups");
    }
    // Those from after now were made while the clock was wrong, or it is wrong now. They go when there are enough others.
    const others = nights(dataDir).filter((n) => n.file !== file), before = others.filter((n) => n.at <= now.getTime());
    const old = before.slice(NIGHTS_KEPT - 1), ahead = before.length < NIGHTS_KEPT - 1 ? [] : others.filter((n) => n.at > now.getTime());
    for (const n of [...old, ...ahead]) rmSync(join(folder, n.file), { force: true });
    return file;
  }
}
