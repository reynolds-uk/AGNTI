// The Record machine's client for the helper's door. No packages: Node's own fetch and AbortSignal.
// The token stays in the Authorization header. It is never logged or put in an error message.

export type DispatchKind = "unreachable" | "timeout" | "refused" | "rejected" | "bad-reply";

export class DispatchError extends Error {
  kind: DispatchKind;
  constructor(kind: DispatchKind, message: string) {
    super(message);
    this.name = "DispatchError";
    this.kind = kind;
  }
}

export type DispatchState = "running" | "passed" | "failed" | "stopped";

export interface DispatchStatus {
  jobId: string;
  state: DispatchState;
  lastStep: string | null;
  startedAt: string | null;
  endedAt: string | null;
}

export interface DispatchResult {
  verdict: string;
  reasons: string[];
  output: string;
  pence: number;
  /** What the job's gateway key was used for, when the helper's runner reports it (order R1). */
  usage?: { requests: number; overshoots: number; known: boolean };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTimeoutError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "name" in err &&
    (err as { name?: unknown }).name === "TimeoutError"
  );
}

function checkedBaseUrl(baseUrl: string): string {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error("helper base URL is not a valid URL");
  }
  const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol === "https:") {
    // Any https address is allowed.
  } else if (url.protocol === "http:" && local) {
    // Plain http is allowed only to the Record machine itself, for tests.
  } else {
    throw new Error("helper base URL must be https, or http to 127.0.0.1 or localhost only");
  }
  if (!url.hostname) throw new Error("helper base URL must include a host");
  return url.toString().replace(/\/+$/, "");
}

export class Dispatch {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly timeoutMs: number;
  private readonly stopTimeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(
    options: { baseUrl: string; token: string; timeoutMs?: number },
    fetchFn: typeof fetch = fetch,
  ) {
    this.baseUrl = checkedBaseUrl(options.baseUrl);
    this.token = options.token;
    const timeoutMs = options.timeoutMs ?? 10_000;
    if (typeof timeoutMs !== "number" || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new RangeError("helper timeout must be a positive number of milliseconds");
    }
    this.timeoutMs = timeoutMs;
    // The helper answers a stop only once its verified stop has run: up to 10 s for the engine to end, then up to
    // 17 s for agnti-priv, then 2 s more. Ten seconds here would call a good stop a failure.
    this.stopTimeoutMs = options.timeoutMs ?? 60_000;
    this.fetchFn = fetchFn;
  }

  private url(path: string): string {
    return `${this.baseUrl}${path}`;
  }

  private fail(kind: DispatchKind, message: string): DispatchError {
    const safe =
      this.token.length > 0 ? message.split(this.token).join("[redacted]") : message;
    return new DispatchError(kind, safe);
  }

  private statusError(status: number, text: string): DispatchError {
    if (status === 401 || status === 403) {
      return this.fail("refused", `helper refused the request: HTTP ${status}`);
    }
    if (status === 400 || status === 409) {
      return this.fail("rejected", this.rejectedMessage(status, text));
    }
    return this.fail("bad-reply", `helper replied with unexpected HTTP ${status}`);
  }

  private rejectedMessage(status: number, text: string): string {
    const body = text.trim();
    let detail = "";
    if (body.length > 0) {
      try {
        const parsed: unknown = JSON.parse(body);
        if (isRecord(parsed)) {
          const parts: string[] = [];
          if (typeof parsed.error === "string") parts.push(parsed.error);
          else if (parsed.error !== undefined) parts.push(JSON.stringify(parsed.error));
          if (parsed.problems !== undefined) {
            if (Array.isArray(parsed.problems)) {
              const items = parsed.problems.map((p) =>
                typeof p === "string" ? p : JSON.stringify(p),
              );
              if (items.length > 0) parts.push(items.join("; "));
            } else if (typeof parsed.problems === "string") {
              parts.push(parsed.problems);
            } else {
              parts.push(JSON.stringify(parsed.problems));
            }
          }
          detail = parts.join(": ");
        } else {
          detail = body;
        }
      } catch {
        detail = body;
      }
    }
    return detail.length > 0
      ? `helper rejected the request (HTTP ${status}): ${detail}`
      : `helper rejected the request (HTTP ${status})`;
  }

  private async request(
    method: string,
    path: string,
    payload?: unknown,
    timeoutMs: number = this.timeoutMs,
  ): Promise<{ status: number; text: string }> {
    const signal = AbortSignal.timeout(timeoutMs);
    const headers: Record<string, string> = { Authorization: `Bearer ${this.token}` };
    let body: string | undefined;
    if (payload !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(payload);
    }

    let res: Response;
    try {
      res = await this.fetchFn(this.url(path), {
        method,
        headers,
        body,
        redirect: "manual",
        signal,
      });
    } catch (err) {
      if (signal.aborted || isTimeoutError(err)) {
        throw this.fail("timeout", `helper did not answer within ${timeoutMs} ms`);
      }
      throw this.fail("unreachable", "helper is unreachable");
    }

    let text: string;
    try {
      text = await res.text();
    } catch (err) {
      if (signal.aborted || isTimeoutError(err)) {
        throw this.fail("timeout", `helper did not answer within ${timeoutMs} ms`);
      }
      throw this.fail("unreachable", "helper connection was lost");
    }
    return { status: res.status, text };
  }

  private parseJson(text: string, what: string): unknown {
    try {
      return JSON.parse(text);
    } catch {
      throw this.fail("bad-reply", `helper sent ${what} that is not JSON`);
    }
  }

  private parseStatus(text: string): DispatchStatus {
    const parsed = this.parseJson(text, "a status");
    if (!isRecord(parsed)) throw this.fail("bad-reply", "helper sent an unexpected status");
    const { jobId, state, lastStep, startedAt, endedAt } = parsed;
    if (typeof jobId !== "string") {
      throw this.fail("bad-reply", "helper status has no job id");
    }
    if (state !== "running" && state !== "passed" && state !== "failed" && state !== "stopped") {
      throw this.fail("bad-reply", "helper status has an unknown state");
    }
    const optionalString = (value: unknown, field: string): string | null => {
      if (value === null || value === undefined) return null;
      if (typeof value === "string") return value;
      throw this.fail("bad-reply", `helper status has an invalid ${field}`);
    };
    return {
      jobId,
      state,
      lastStep: optionalString(lastStep, "last step"),
      startedAt: optionalString(startedAt, "start time"),
      endedAt: optionalString(endedAt, "end time"),
    };
  }

  private parseResult(text: string): DispatchResult {
    const parsed = this.parseJson(text, "a result");
    if (!isRecord(parsed)) throw this.fail("bad-reply", "helper sent an unexpected result");
    const { verdict, reasons, output, pence } = parsed;
    if (typeof verdict !== "string") {
      throw this.fail("bad-reply", "helper result has no verdict");
    }
    if (!Array.isArray(reasons) || !reasons.every((r) => typeof r === "string")) {
      throw this.fail("bad-reply", "helper result has invalid reasons");
    }
    if (typeof output !== "string") {
      throw this.fail("bad-reply", "helper result has no output");
    }
    if (typeof pence !== "number" || !Number.isFinite(pence)) {
      throw this.fail("bad-reply", "helper result has no spend");
    }
    const usage = parsed.usage;
    if (
      isRecord(usage) &&
      typeof usage.requests === "number" &&
      typeof usage.overshoots === "number" &&
      typeof usage.known === "boolean"
    ) {
      return { verdict, reasons, output, pence, usage: { requests: usage.requests, overshoots: usage.overshoots, known: usage.known } };
    }
    return { verdict, reasons, output, pence };
  }

  /** files: what the owner supplied for a research job from files (order R1); sent only when given. */
  async start(manifest: object, prompt: string, files?: { name: string; text: string }[], web?: true): Promise<void> {
    const body = { manifest, prompt, ...(files === undefined ? {} : { files }), ...(web === true ? { web } : {}) };
    const { status, text } = await this.request("POST", "/v1/jobs", body);
    if (status < 200 || status >= 300) throw this.statusError(status, text);
    if (text.trim().length === 0) return;
    const parsed = this.parseJson(text, "a start reply");
    if (!isRecord(parsed) || typeof parsed.jobId !== "string") {
      throw this.fail("bad-reply", "helper sent an unexpected start reply");
    }
  }

  async status(jobId: string): Promise<DispatchStatus> {
    const { status, text } = await this.request("GET", `/v1/jobs/${encodeURIComponent(jobId)}`);
    if (status < 200 || status >= 300) throw this.statusError(status, text);
    return this.parseStatus(text);
  }

  async stop(jobId: string): Promise<void> {
    const { status, text } = await this.request(
      "POST",
      `/v1/jobs/${encodeURIComponent(jobId)}/stop`,
      undefined,
      this.stopTimeoutMs,
    );
    // The helper answers 500 when its stop was not verified, and names what was left: the owner must see that.
    if (status === 500) throw this.fail("bad-reply", this.rejectedMessage(status, text));
    if (status < 200 || status >= 300) throw this.statusError(status, text);
  }

  async redirect(jobId: string, text: string): Promise<void> {
    const { status, text: reply } = await this.request(
      "POST",
      `/v1/jobs/${encodeURIComponent(jobId)}/redirect`,
      { text },
    );
    if (status === 501) {
      throw this.fail("rejected", this.rejectedMessage(501, reply));
    }
    if (status < 200 || status >= 300) throw this.statusError(status, reply);
  }

  async result(jobId: string): Promise<DispatchResult | null> {
    const { status, text } = await this.request(
      "GET",
      `/v1/jobs/${encodeURIComponent(jobId)}/result`,
    );
    if (status === 409) return null;
    if (status < 200 || status >= 300) throw this.statusError(status, text);
    return this.parseResult(text);
  }
}
