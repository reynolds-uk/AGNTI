// Turns the sound of the recordings into words, while it still comes in and after. A recording that is being made comes
// before one that is over, and each has its turn, so that a long file does not keep a meeting waiting.
import { BYTES_A_SECOND, paragraphsOf } from "../../../../packages/shared/src/recording.ts";
import type { Paragraph } from "../../../../packages/shared/src/recording.ts";
import type { Hearing, SpeechPart, Word } from "./adapters/speech.ts";
import type { RecordingStore } from "./store.ts";

/** What is listened to in one turn. */
const TURN = 5 * BYTES_A_SECOND;
/** With no sound for this long the recording is taken to be over: the phone went off, or the page was closed. */
export const SILENT_MS = 10 * 60_000;
const TRIES = 2;
export const NOT_HEARD = "The words could not be made from this recording. The sound is still here, so you can try again.";

export interface ListenerDeps {
  store: RecordingStore; speech: SpeechPart; now: () => Date;
  /** Names that are likely to be said, to spell them right. */
  hints: (id: string) => string;
  /** Called when all of a recording is words. */
  heard: (id: string) => void;
  log?: (line: string) => void;
}
interface Open { hearing: Hearing; at: number; words: Word[] }

export class Listener {
  private readonly d: ListenerDeps;
  private readonly open = new Map<string, Open>();
  /** When sound last came in, for those that are still being made. */
  private readonly came = new Map<string, number>();
  private readonly failed = new Map<string, number>();
  private going: Promise<void> | null = null;
  private again = false;
  private stopping = false;

  constructor(d: ListenerDeps) { this.d = d; }
  get speech(): SpeechPart { return this.d.speech; }

  /** Sound came in, or something else changed: listens on, if it is not listening already. */
  wake(id?: string): void {
    if (id !== undefined) this.came.set(id, this.d.now().getTime());
    if (this.stopping) return;
    this.again = true;
    this.going ??= this.go().finally(() => { this.going = null; if (this.again && !this.stopping) this.wake(); });
  }
  /** For tests, and before AGNTI ends: until there is nothing to do for now. */
  async settled(): Promise<void> { while (this.going !== null) await this.going; }

  /** The words so far, and how many seconds of it they are. */
  soFar(id: string): { paragraphs: Paragraph[]; heard: number } { const o = this.open.get(id); return o === undefined ? { paragraphs: [], heard: 0 } : { paragraphs: paragraphsOf(o.words), heard: o.at / BYTES_A_SECOND }; }

  /** Ends those that no sound came to for a while. Called now and then. */
  silent(): void {
    const now = this.d.now().getTime();
    for (const id of this.d.store.unheard()) {
      if (this.d.store.get(id)?.endedAt !== null) continue;
      const last = this.came.get(id);
      // After a start nobody knows when the last of it came. It gets the same time again.
      if (last === undefined) { this.came.set(id, now); continue; }
      if (now - last >= SILENT_MS) { this.came.delete(id); this.d.store.ended(id, false); this.wake(); }
    }
  }
  /** Is listened to no further: it was deleted, or its words are to be made anew. */
  forget(id: string): void { this.open.get(id)?.hearing.drop(); this.open.delete(id); this.came.delete(id); this.failed.delete(id); }

  private async go(): Promise<void> {
    while (this.again && !this.stopping) {
      this.again = false;
      // Those that are still being made, first.
      const all = this.d.store.unheard().map((id) => this.d.store.get(id)!).sort((a, b) => Number(a.endedAt !== null) - Number(b.endedAt !== null));
      for (const r of all) {
        if (this.stopping) return;
        if (!this.d.speech.ready(r.language)) continue;
        // Again, so that one that came in meanwhile is not kept waiting for the whole of a long one.
        if (await this.turn(r.id)) this.again = true;
      }
    }
  }

  /** One turn with one recording. True when there is more to do for it now. */
  private async turn(id: string): Promise<boolean> {
    const { store, speech } = this.d;
    try {
      const r = store.get(id);
      if (r === null || r.heardAt !== null) return false;
      const size = store.size(id);
      let o = this.open.get(id);
      if (o === undefined) {
        if (size === 0 && r.endedAt === null) return false;
        o = { hearing: await speech.open(r.language, this.d.hints(id)), at: 0, words: [] };
        this.open.set(id, o);
      }
      const left = size - o.at;
      // While it is being made it waits for a full turn, which costs less than many small ones.
      if (left >= TURN || (left > 0 && r.endedAt !== null)) {
        const sound = store.read(id, o.at, Math.min(TURN, left));
        if (sound.length === 0) throw new Error("the sound could not be read");
        const words = await o.hearing.hear(sound);
        if (this.open.get(id) !== o) return true;
        o.words.push(...words);
        o.at += sound.length;
        return o.at < size || r.endedAt !== null;
      }
      if (r.endedAt === null) return false;
      const words = size === 0 ? [] : await o.hearing.end();
      if (this.open.get(id) !== o) return true;
      if (size === 0) o.hearing.drop();
      this.open.delete(id); this.failed.delete(id); this.came.delete(id);
      store.heard(id, paragraphsOf([...o.words, ...words]));
      this.d.heard(id);
      return false;
    } catch (e) {
      if (this.stopping) return false;
      this.open.get(id)?.hearing.drop();
      this.open.delete(id);
      const n = (this.failed.get(id) ?? 0) + 1;
      this.failed.set(id, n);
      // Never what was said.
      this.d.log?.(`a recording could not be listened to: ${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`);
      // The language may just have gone, and then it waits until it is there again.
      if (n < TRIES || !speech.ready(store.get(id)?.language ?? "")) return n < TRIES;
      this.failed.delete(id);
      // One that is still being made goes on being kept. Its words are tried again when it is over.
      if (store.get(id)?.endedAt !== null) store.wrong(id, NOT_HEARD);
      return false;
    }
  }

  async close(): Promise<void> { this.stopping = true; await this.d.speech.close(); await this.going?.catch(() => {}); }
}
