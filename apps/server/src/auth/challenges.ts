import { randomBytes, timingSafeEqual } from 'node:crypto';

const DEFAULT_TTL_MS = 120_000;
const DEFAULT_MAX = 100;

type StoredChallenge = {
  purpose: string;
  expiresAt: number;
};

function samePurpose(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left, 'utf8');
  const rightBytes = Buffer.from(right, 'utf8');
  if (leftBytes.length !== rightBytes.length) return false;
  return timingSafeEqual(leftBytes, rightBytes);
}

export class Challenges {
  #ttlMs: number;
  #max: number;
  #now: () => number;
  #stored: Map<string, StoredChallenge>;

  constructor(options: { ttlMs?: number; max?: number; now?: () => number } = {}) {
    this.#ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.#max = options.max ?? DEFAULT_MAX;
    this.#now = options.now ?? Date.now;
    this.#stored = new Map();
  }

  make(purpose: string): string {
    const challenge = randomBytes(32).toString('base64url');
    if (this.#stored.size >= this.#max) {
      const oldest = this.#stored.keys().next().value;
      if (oldest !== undefined) this.#stored.delete(oldest);
    }
    this.#stored.set(challenge, {
      purpose,
      expiresAt: this.#now() + this.#ttlMs,
    });
    return challenge;
  }

  use(challenge: string, purpose: string): boolean {
    const record = this.#stored.get(challenge);
    if (record === undefined) return false;
    this.#stored.delete(challenge);
    if (this.#now() >= record.expiresAt) return false;
    return samePurpose(record.purpose, purpose);
  }
}
