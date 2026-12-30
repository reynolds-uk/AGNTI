// Reads the mailboxes again and again: every ten minutes, less often one that fails, and never again one whose password was
// refused, because many mail servers lock an account after a few of those. What was read last stays.
import { createHash } from "node:crypto";
import { MailError, REFUSED_NOW, mailWords } from "./errors.ts";
import { REAL_MAIL_NET } from "./net.ts";
import type { MailNet } from "./net.ts";
import { NEW_READ } from "./store.ts";
import type { MailStore, Mailbox } from "./store.ts";
import { tryDoor, visit } from "./visit.ts";

const EVERY_MS = 10 * 60_000;
const MOST_WAIT_MS = 2 * 60 * 60_000;
/** While words of mails are still to come, the next visit is soon. */
const SOON_MS = 60_000;
const VISIT_MS = 5 * 60_000;
const DAY_MS = 86_400_000;
const DOOR_MS = 60_000;

export interface ReaderDeps { store: MailStore; net?: MailNet; now: () => Date }

export class MailReader {
  private readonly d: ReaderDeps;
  readonly net: MailNet;
  private readonly reading = new Map<string, { control: AbortController; done: Promise<void> }>();
  private readonly ending = new AbortController();
  private round: Promise<void> | null = null;
  /** The passwords that were refused since AGNTI was started, as marks that can't be turned back. */
  private readonly refused = new Set<string>();

  constructor(d: ReaderDeps) { this.d = d; this.net = d.net ?? REAL_MAIL_NET; }

  isReading(id: string): boolean { return this.reading.has(id); }

  /** Whether a mailbox lets the owner in with this password. Null when it does, else why not. The same one is not said twice when it was refused. */
  async knock(door: Pick<Mailbox, "user" | "host" | "port">, password: string): Promise<string | null> {
    const mark = createHash("sha256").update(JSON.stringify([door.host, door.user, password])).digest("base64");
    if (this.refused.has(mark)) return REFUSED_NOW;
    try { await tryDoor(this.net, door, password, AbortSignal.any([this.ending.signal, AbortSignal.timeout(DOOR_MS)])); return null; } catch (e) {
      if (!(e instanceof MailError) || e.why !== "refused") return mailWords(e);
      if (this.refused.size < 1_000) this.refused.add(mark);
      return REFUSED_NOW;
    }
  }

  /** Reads one now. When it is being read already, that is waited for instead. */
  read(id: string): Promise<void> {
    const at = this.reading.get(id);
    if (at !== undefined) return at.done;
    if (this.ending.signal.aborted || this.d.store.get(id) === null || this.d.store.how(id).refused) return Promise.resolve();
    const control = new AbortController();
    const done = this.once(id, AbortSignal.any([control.signal, this.ending.signal])).catch(() => { console.error("what was read from a mailbox could not be kept"); }).finally(() => { this.reading.delete(id); });
    this.reading.set(id, { control, done });
    return done;
  }

  private async once(id: string, halt: AbortSignal): Promise<void> {
    const { store } = this.d, box = store.get(id)!, was = store.how(id), now = this.d.now(), at = now.toISOString(), slow = AbortSignal.timeout(VISIT_MS);
    // Read while the clock was days ahead: what was too old by that clock was put out, and its number is passed. All is read again.
    const read = was.readAt !== null && Date.parse(was.readAt) - now.getTime() > DAY_MS ? NEW_READ : store.read(id);
    // Written down before it begins: should AGNTI be ended in the middle of it, it does not begin the same again at once.
    store.keepHow(id, { ...was, triedAt: at, fails: was.fails + 1 });
    try {
      const password = store.password(id);
      if (password === null) throw new MailError("no-password");
      const got = await visit(this.net, { box, password, was: read, now, signal: AbortSignal.any([halt, slow]) });
      if (halt.aborted) { store.keepHow(id, was); return; }
      store.keepRead(id, got.read);
      if (got.failed !== null) throw got.failed;
      store.keepHow(id, { triedAt: at, readAt: at, problem: null, fails: 0, refused: false, more: got.more });
    } catch (e) {
      if (halt.aborted) { store.keepHow(id, was); return; }
      const why = slow.aborted ? new MailError("slow") : e;
      store.keepHow(id, { ...was, triedAt: at, problem: mailWords(why), fails: was.fails + 1, refused: why instanceof MailError && why.why === "refused" });
    }
  }

  private due(id: string): boolean {
    const { triedAt, fails, refused, more } = this.d.store.how(id);
    if (refused) return false;
    if (triedAt === null) return true;
    const gone = this.d.now().getTime() - Date.parse(triedAt);
    // Below nought the clock was put back.
    return !(gone >= 0 && gone < (fails === 0 && more ? SOON_MS : Math.min(MOST_WAIT_MS, EVERY_MS * 2 ** Math.min(fails, 10))));
  }

  /** Called every minute: reads the ones whose time has come, one after another. */
  tick(): void {
    if (this.round !== null || this.ending.signal.aborted) return;
    const due = this.d.store.list().filter((b) => this.due(b.id));
    if (due.length === 0) return;
    this.round = (async () => { for (const { id } of due) await this.read(id); })().finally(() => { this.round = null; });
  }

  /** Tries a new password for a mailbox, in the place of a reading: there are never two at once. */
  async knockAgain(id: string, door: Pick<Mailbox, "user" | "host" | "port">, password: string): Promise<string | null> {
    for (let r = this.reading.get(id); r !== undefined; r = this.reading.get(id)) { r.control.abort(); await r.done; }
    const work = this.knock(door, password);
    this.reading.set(id, { control: new AbortController(), done: work.then(() => { this.reading.delete(id); }) });
    return await work;
  }

  /** Stops reading one that is taken away. */
  halt(id: string): void { this.reading.get(id)?.control.abort(); }
  stop(): void { this.ending.abort(); }
  async settled(): Promise<void> { await this.round; await Promise.all([...this.reading.values()].map((r) => r.done)); }
}
