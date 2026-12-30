// A note is saved once, however often it is sent. The device makes a number for each save and sends it again with a second try,
// after a reply that was lost on the way.
// Held in memory for a day: nothing of it is worth a place in the record.
import { createHash } from "node:crypto";

const KEEP_MS = 24 * 60 * 60 * 1000;
const MOST = 1000;
const ID = /^[A-Za-z0-9-]{8,64}$/;

export class SavedOnce {
  private readonly saved = new Map<string, { what: string; words: string; item: number; at: number }>();
  private readonly now: () => number;
  constructor(now: () => number = Date.now) { this.now = now; }

  /** What was sent, without its words. */
  private static print(body: unknown): string {
    return createHash("sha256").update(JSON.stringify(body)).digest("hex");
  }

  /** The item this very save made before, or null. Other words under the same number are another note. */
  find(id: unknown, body: unknown): number | null {
    const one = this.known(id);
    return one !== null && one.what === SavedOnce.print(body) ? one.item : null;
  }

  /** The item that this save made from the same words before anything else about it was changed, such as whether it is confidential. */
  sameWords(id: unknown, text: string): number | null {
    const one = this.known(id);
    return one !== null && one.words === SavedOnce.print(text) ? one.item : null;
  }

  private known(id: unknown) {
    const one = typeof id === "string" ? this.saved.get(id) : undefined;
    return one !== undefined && this.now() - one.at < KEEP_MS ? one : null;
  }

  keep(id: unknown, body: unknown, item: number, text = ""): void {
    if (typeof id !== "string" || !ID.test(id)) return;
    this.saved.delete(id);
    this.saved.set(id, { what: SavedOnce.print(body), words: SavedOnce.print(text), item, at: this.now() });
    if (this.saved.size > MOST) this.saved.delete(this.saved.keys().next().value!);
  }
}
