// One key per job. The key itself is shown once, at minting; only its hash is kept.
// Money is reserved before a request is forwarded and settled after.
// Reservation and the budget check happen in one synchronous step, so requests
// that arrive together cannot pass the cap between them.
import { randomBytes, createHash } from "node:crypto";

export interface KeySpec {
  jobId: string;
  budget: number;           // pence
  models: string[];
  expiresAt: string;        // ISO 8601
  maxTokensPerRequest: number;
}

export interface KeyState extends KeySpec {
  id: string;
  reserved: number;         // pence held for requests in flight
  spent: number;            // pence settled
  requests: number;
  closed: boolean;
}

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export class Keys {
  private byHash = new Map<string, KeyState>();
  private byId = new Map<string, KeyState>();
  private now: () => number;
  constructor(now: () => number = Date.now) { this.now = now; }

  mint(spec: KeySpec): { id: string; token: string } {
    if (!/^[a-z0-9][a-z0-9-]{7,63}$/.test(spec.jobId)) throw new Error("bad job id");
    if (!Number.isInteger(spec.budget) || spec.budget < 0) throw new Error("budget must be whole pence");
    if (!Array.isArray(spec.models) || spec.models.length === 0) throw new Error("list at least one model");
    if (!Number.isInteger(spec.maxTokensPerRequest) || spec.maxTokensPerRequest < 1) throw new Error("bad token limit");
    if (Number.isNaN(Date.parse(spec.expiresAt))) throw new Error("bad expiry");
    const token = `agk_${randomBytes(32).toString("base64url")}`;
    const id = `k_${randomBytes(6).toString("hex")}`;
    const state: KeyState = {
      ...spec, models: [...spec.models], id, reserved: 0, spent: 0, requests: 0, closed: false,
    };
    this.byHash.set(hash(token), state);
    this.byId.set(id, state);
    return { id, token };
  }

  /** The key behind a bearer token, or why it is refused. */
  check(token: string | undefined): KeyState | string {
    if (!token) return "no key";
    const k = this.byHash.get(hash(token));
    if (!k) return "unknown key";
    if (k.closed) return "key closed";
    if (this.now() >= Date.parse(k.expiresAt)) return "key expired";
    return k;
  }

  /** Holds `amount` pence, or refuses if it would pass the budget. Synchronous on purpose. */
  reserve(k: KeyState, amount: number): boolean {
    if (k.spent + k.reserved + amount > k.budget) return false;
    k.reserved += amount;
    k.requests += 1;
    return true;
  }

  /** Releases the hold and charges the actual cost, never more than was held. */
  settle(k: KeyState, held: number, actual: number): number {
    const charge = Math.min(Math.max(actual, 0), held);
    k.reserved -= held;
    k.spent += charge;
    return charge;
  }

  get(id: string): KeyState | undefined { return this.byId.get(id); }

  close(id: string): KeyState | undefined {
    const k = this.byId.get(id);
    if (k) k.closed = true;
    return k;
  }
}
