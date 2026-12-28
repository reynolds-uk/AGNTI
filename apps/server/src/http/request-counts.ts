// T50-09: a small in-memory count of the last hour's requests.
// It is told only when a request finished, its status and how long it took.
// It never sees or keeps an address, query, body or header, reads no clock of
// its own, and never throws into the request that is being counted.
const STEP_MS = 5 * 60_000;
const STEPS = 12;

export interface RequestCountsReply {
  lastHour: number;
  errorsLastHour: number;
  slowestMs: number | null;
  since: string;
}

interface Step {
  bucket: number;
  count: number;
  errors: number;
  slowestMs: number | null;
}

export class RequestCounts {
  private readonly since: string;
  private readonly originMs: number;
  private readonly steps: Step[];

  constructor(since: string) {
    const parsed = typeof since === "string" ? Date.parse(since) : Number.NaN;
    this.since = typeof since === "string" && since.length > 0 ? since : new Date(0).toISOString();
    this.originMs = Number.isFinite(parsed) ? parsed : 0;
    this.steps = Array.from({ length: STEPS }, (_, i) => ({
      bucket: i - STEPS,
      count: 0,
      errors: 0,
      slowestMs: null,
    }));
  }

  /** Adds one finished request. Bad numbers are ignored rather than thrown. */
  record(atMs: number, status: number, durationMs: number): void {
    try {
      if (!Number.isFinite(atMs) || !Number.isInteger(status) || status < 0 || !Number.isFinite(durationMs)) {
        return;
      }
      const at = Math.max(atMs, this.originMs);
      const bucket = Math.floor((at - this.originMs) / STEP_MS);
      const slot = ((bucket % STEPS) + STEPS) % STEPS;
      const existing = this.steps[slot];
      if (existing.bucket > bucket) return;
      const duration = Math.max(0, durationMs);
      const failed = status >= 500 ? 1 : 0;
      if (existing.bucket !== bucket) {
        this.steps[slot] = { bucket, count: 1, errors: failed, slowestMs: duration };
        return;
      }
      existing.count += 1;
      existing.errors += failed;
      if (existing.slowestMs === null || duration > existing.slowestMs) existing.slowestMs = duration;
    } catch {
      // Counting must never hold up or fail a request.
    }
  }

  /** The twelve five-minute steps ending at the caller's time. */
  summary(atMs: number): RequestCountsReply {
    try {
      const at = Number.isFinite(atMs) ? Math.max(atMs, this.originMs) : this.originMs;
      const current = Math.floor((at - this.originMs) / STEP_MS);
      let lastHour = 0;
      let errorsLastHour = 0;
      let slowestMs: number | null = null;
      for (const step of this.steps) {
        if (step.count === 0) continue;
        if (step.bucket < current - (STEPS - 1) || step.bucket > current) continue;
        lastHour += step.count;
        errorsLastHour += step.errors;
        if (step.slowestMs !== null && (slowestMs === null || step.slowestMs > slowestMs)) {
          slowestMs = step.slowestMs;
        }
      }
      return { lastHour, errorsLastHour, slowestMs, since: this.since };
    } catch {
      return { lastHour: 0, errorsLastHour: 0, slowestMs: null, since: this.since };
    }
  }
}
