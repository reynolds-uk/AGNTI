// R4: one job per job user at a time. A user whose stop was not verified is kept out of the pool.
export class UserPool {
  private free: string[];
  private busy = new Map<string, string>();
  private held = new Set<string>();

  constructor(users: string[]) {
    this.free = [...users];
  }

  lease(jobId: string): string | null {
    const user = this.free.shift();
    if (!user) return null;
    this.busy.set(user, jobId);
    return user;
  }

  /** After a verified stop the user goes back; after a failed one it is held until a person looks. */
  release(user: string, stopVerified: boolean): void {
    if (!this.busy.delete(user)) return;
    if (stopVerified) this.free.push(user);
    else this.held.add(user);
  }

  get state() {
    return { free: [...this.free], busy: [...this.busy.keys()], held: [...this.held] };
  }
}
