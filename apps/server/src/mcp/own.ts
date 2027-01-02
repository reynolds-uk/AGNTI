// Whether other AI apps may read the notes, as the owner chooses it in the app. AGNTI makes the key itself, says it once, and keeps
// only its mark: nobody can read the key from a file, and an app that lost it is given a new one. Whoever set it in the settings
// file, as it was done before, changes it there, and the page says so.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { readPrivate, writePrivate } from "../ais/store.ts";
import { mcpSettings, tokenMatches } from "./gate.ts";
import type { McpOffers } from "./tools.ts";

export const OFFERS: readonly McpOffers[] = ["work", "personal", "all"];
interface Kept { on: boolean; offers: McpOffers; mark: string | null }
const OFF: Kept = { on: false, offers: "work", mark: null };
const markOf = (key: string): string => createHash("sha256").update(key, "utf8").digest("hex");

export class OtherApps {
  private readonly path: string;
  private readonly env: Record<string, string | undefined>;
  private kept: Kept = OFF;
  /** Set where AGNTI runs, in the settings file. The app then shows it and doesn't change it. */
  readonly byFile: boolean;
  private readonly file: ReturnType<typeof mcpSettings>;

  constructor(dataDir: string, env: Record<string, string | undefined>) {
    this.path = join(dataDir, "other-apps", "choice.json");
    this.env = env;
    this.byFile = (env.AGNTI_MCP ?? "").trim() !== "";
    this.file = mcpSettings(this.env);
    try {
      const v = JSON.parse(readPrivate(this.path, 4_096)) as Partial<Kept> & { version?: unknown };
      // What can't be read for sure lets nobody in.
      if (v.version === 1 && v.on === true && OFFERS.includes(v.offers as McpOffers) && typeof v.mark === "string" && /^[0-9a-f]{64}$/.test(v.mark)) this.kept = { on: true, offers: v.offers as McpOffers, mark: v.mark };
    } catch { /* Never turned on. */ }
  }

  get on(): boolean { return this.byFile ? this.file.on : this.kept.on; }
  /** Why it is off, in plain words; null when it is on. */
  get reason(): string | null { return this.byFile ? this.file.reason : this.kept.on ? null : "switched off"; }
  get offers(): McpOffers { return this.byFile ? this.file.offers : this.kept.offers; }

  matches(header: unknown): boolean {
    if (!this.on) return false;
    if (this.byFile) return tokenMatches(header, this.file.token);
    const key = typeof header === "string" ? /^Bearer ([^\s]{1,200})$/.exec(header)?.[1] : undefined;
    return key !== undefined && this.kept.mark !== null && timingSafeEqual(Buffer.from(markOf(key), "hex"), Buffer.from(this.kept.mark, "hex"));
  }

  private keep(next: Kept): void { writePrivate(this.path, `${JSON.stringify({ version: 1, ...next })}\n`); this.kept = next; }
  /** Turns it on, or makes a new key when it is on already. The one before stops working. */
  newKey(offers: McpOffers = this.kept.offers): string {
    const key = `agnti_${randomBytes(32).toString("base64url")}`;
    this.keep({ on: true, offers, mark: markOf(key) });
    return key;
  }
  offer(offers: McpOffers): void { if (this.kept.on) this.keep({ ...this.kept, offers }); }
  /** Off is off for every app: the key goes too. */
  turnOff(): void { this.keep({ ...OFF, offers: this.kept.offers }); }
}
