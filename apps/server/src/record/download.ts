// "Download everything": one .zip file with what the export command writes as notes, made when the owner asks and sent at once.
// It stands in the data folder only while it is made. Before its first byte is sent its name is taken away, so it is gone
// as soon as the sending ends, however that ends.
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { closeSync, createReadStream, openSync, rmSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { dayKey } from "../../../../packages/shared/src/day.ts";

export interface MadeFile { bytes: number; notes: number; chats: number; /** Confidential notes. */ leftOut: number }

const MAKER = fileURLToPath(new URL("./download-make.ts", import.meta.url));
const PART = "download.zip.part";
const LONGEST_MS = 10 * 60_000;
/** A phone that has gone without a word must not keep the next download waiting. */
const SILENT_MS = 60_000;
const GRACE_MS = 2_000;

const BUSY = "A file is being made or fetched already, perhaps on another device. Wait until that is done, then try again.";
const FAILED = "The file could not be made. Nothing in AGNTI was changed. Try again.";
const WHY: Record<string, { status: number; error: string }> = {
  "too-large": { status: 413, error: "All of it together is more than 4 GB, too much for one file. Use the command under this button instead." },
  ENOSPC: { status: 507, error: "The computer AGNTI runs on has no room left for the file. Make room and try again." },
  memory: { status: 507, error: "There is more than this computer can put in one file at a time. Use the command under this button instead." },
  EACCES: { status: 507, error: "AGNTI can't write in its data folder, so the file could not be made. Look whether the disk is there, and who the folder belongs to." },
};
WHY.EDQUOT = WHY.ENOSPC!;
WHY.EPERM = WHY.EROFS = WHY.EACCES!;

export class Downloads {
  private readonly dataDir: string;
  private readonly file: string;
  private readonly maker: string;
  private busy: Promise<void> | null = null;
  private child: ChildProcess | null = null;
  private making: Promise<unknown> | null = null;

  /** `maker` is another program in tests only. */
  constructor(dataDir: string, maker: string = MAKER) {
    this.dataDir = dataDir;
    this.file = join(dataDir, PART);
    this.maker = maker;
    // Left by an AGNTI that was ended while it was made.
    try { this.clear(); } catch { /* Said when one is asked for. */ }
  }

  /** Answers the request with the file, or with words on why there is none. */
  async send(res: ServerResponse, ask: { confidential: boolean; now: Date; headers: Record<string, string> }): Promise<void> {
    const refuse = (status: number, error: string): void => {
      if (res.headersSent || res.destroyed) return;
      res.writeHead(status, { ...ask.headers, "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error }));
    };
    // One that was stopped, or whose last byte has just gone, is over in a moment.
    if (this.busy !== null) await Promise.race([this.busy, new Promise((ok) => { setTimeout(ok, GRACE_MS).unref(); })]);
    if (this.busy !== null) return refuse(409, BUSY);
    if (res.destroyed) return;
    this.busy = this.makeAndSend(res, ask, refuse).catch((e: unknown) => {
      console.error(`The download was not sent: ${e instanceof Error ? e.message : "not known why"}`);
      refuse(500, FAILED);
    }).finally(() => { this.busy = null; });
    return this.busy;
  }

  /** Ends the making, and waits until it has ended. A sending ends with its line. */
  async stop(): Promise<void> {
    this.child?.kill("SIGKILL");
    await this.making;
  }

  private async makeAndSend(res: ServerResponse, ask: { confidential: boolean; now: Date; headers: Record<string, string> }, refuse: (status: number, error: string) => void): Promise<void> {
    const name = `agnti-${dayKey(ask.now)}`;
    const gone = (): void => { void this.stop(); };
    res.once("close", gone);
    let fd: number | null = null;
    try {
      this.clear();
      const making = this.make(name, ask.now, ask.confidential);
      this.making = making;
      const said = await making;
      if (res.destroyed) return;
      if (said.made === undefined) {
        // The words are the disk's or the database's own, and may name a folder. They are for the log.
        console.error(`The file of everything was not made: ${said.words || said.why || "it was ended"}`);
        const why = WHY[said.why ?? ""] ?? { status: 500, error: FAILED };
        return refuse(why.status, why.error);
      }
      const { bytes, notes, chats, leftOut } = said.made;
      fd = openSync(this.file, "r");
      this.clear();
      res.writeHead(200, {
        ...ask.headers, "Content-Type": "application/zip", "Content-Length": bytes, "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="${name}.zip"`, "X-AGNTI-Holds": JSON.stringify({ notes, chats, leftOut }),
      });
      res.setTimeout(SILENT_MS, () => res.destroy());
      const file = createReadStream("", { fd });
      fd = null;
      await pipeline(file, res).catch(() => { /* The line dropped, or it was stopped on the phone, which says so itself. */ });
    } finally {
      res.off("close", gone);
      if (fd !== null) closeSync(fd);
      this.clear();
    }
  }

  private clear(): void { rmSync(this.file, { force: true }); }

  private make(name: string, now: Date, confidential: boolean): Promise<{ made?: MadeFile; why?: string; words?: string }> {
    return new Promise((ok) => {
      // It is told the time zone, for the days in the notes, and nothing else that AGNTI was started with.
      const env = process.env.TZ === undefined ? {} : { TZ: process.env.TZ };
      const child = spawn(process.execPath, ["--max-old-space-size=1024", this.maker, this.dataDir, this.file, name, now.toISOString(), confidential ? "with-confidential" : "without"],
        { env, stdio: ["ignore", "pipe", "ignore"], timeout: LONGEST_MS, killSignal: "SIGKILL" });
      this.child = child;
      let said = "";
      child.stdout!.setEncoding("utf8").on("data", (t: string) => { said += t; });
      child.once("error", (e) => { this.child = null; ok({ words: e.message }); });
      child.once("close", (_code, signal) => {
        this.child = null;
        try { ok(JSON.parse(said) as { made?: MadeFile; why?: string; words?: string }); } catch { ok(signal === "SIGABRT" ? { why: "memory" } : {}); }
      });
    });
  }
}
