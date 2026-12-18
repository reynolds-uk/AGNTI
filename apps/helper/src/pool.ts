import { appendFileSync, readFileSync } from "node:fs";

// R4: one job per job user at a time. A user whose stop was not verified is kept out of the pool.
export class UserPool {
  private free: string[];
  private busy = new Map<string, string>();
  private held = new Set<string>();
  private heldFile?: string;

  constructor(users: string[], heldFile?: string) {
    this.heldFile = heldFile;
    const heldNames = heldFile ? readHeldFile(heldFile) : [];
    for (const name of heldNames) this.held.add(name);
    this.free = users.filter((user) => !this.held.has(user));
  }

  lease(jobId: string): string | null {
    const user = this.free.shift();
    if (!user) return null;
    this.busy.set(user, jobId);
    return user;
  }

  /** Holds a user that is not leased (a job left from before a restart whose stop was not verified). */
  hold(user: string): void {
    if (this.held.has(user)) return;
    this.free = this.free.filter((u) => u !== user);
    this.held.add(user);
    if (this.heldFile) appendFileSync(this.heldFile, `${user}\n`, { mode: 0o600 });
  }

  /** After a verified stop the user goes back; after a failed one it is held until a person looks. */
  release(user: string, stopVerified: boolean): void {
    if (!this.busy.delete(user)) return;
    if (stopVerified) this.free.push(user);
    else {
      this.held.add(user);
      if (this.heldFile) appendFileSync(this.heldFile, `${user}\n`, { mode: 0o600 });
    }
  }

  get state() {
    return { free: [...this.free], busy: [...this.busy.keys()], held: [...this.held] };
  }
}

function readHeldFile(path: string): string[] {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    if ((err as { code?: string }).code === "ENOENT") return [];
    throw err;
  }
  return text.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
}
