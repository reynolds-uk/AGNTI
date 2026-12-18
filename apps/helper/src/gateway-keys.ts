// The helper's side of the gateway's admin door (order R1): mint one key per job, read what it spent, close it.
// Loopback only. The admin token stays in the Authorization header; no error message carries it or a job key.

export interface KeySpec {
  jobId: string;
  budget: number;
  models: string[];
  expiresAt: string;
  maxTokensPerRequest: number;
}

export interface KeyView {
  id: string;
  jobId: string;
  budget: number;
  spent: number;
  reserved: number;
  requests: number;
  overshoots: number;
  closed: boolean;
}

export interface GatewayKeysLike {
  mint(spec: KeySpec): Promise<{ id: string; token: string }>;
  close(id: string): Promise<KeyView>;
}

const KEY_ID = /^k_[0-9a-f]{12}$/;

export class GatewayKeys implements GatewayKeysLike {
  private readonly base: string;
  private readonly adminToken: string;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(adminUrl: string, adminToken: string, opts: { fetchFn?: typeof fetch; timeoutMs?: number } = {}) {
    if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(adminUrl)) throw new Error("gateway admin address must be http://127.0.0.1:<port>");
    this.base = adminUrl;
    this.adminToken = adminToken;
    this.fetchFn = opts.fetchFn ?? fetch;
    this.timeoutMs = opts.timeoutMs ?? 5000;
  }

  private async call(method: string, path: string, body?: unknown): Promise<{ status: number; json: unknown }> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.base}${path}`, {
        method,
        headers: { authorization: `Bearer ${this.adminToken}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new Error(`the gateway did not answer (${method} ${path.replace(/k_[0-9a-f]+/, "<key>")})`);
    }
    const text = await res.text();
    let json: unknown = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json };
  }

  async mint(spec: KeySpec): Promise<{ id: string; token: string }> {
    const { status, json } = await this.call("POST", "/keys", spec);
    const r = json as { id?: unknown; token?: unknown; error?: { message?: unknown } } | null;
    if (status !== 201 || typeof r?.id !== "string" || !KEY_ID.test(r.id) || typeof r?.token !== "string" || !r.token.startsWith("agk_")) {
      // The gateway answers { error: { message } }; never a key.
      const why = typeof r?.error?.message === "string" ? `: ${r.error.message.slice(0, 200)}` : "";
      throw new Error(`the gateway refused a key for this job (${status}${why})`);
    }
    return { id: r.id, token: r.token };
  }

  async close(id: string): Promise<KeyView> {
    if (!KEY_ID.test(id)) throw new Error("bad key id");
    const { status, json } = await this.call("DELETE", `/keys/${id}`);
    const v = json as Partial<KeyView> | null;
    if (status !== 200 || v === null || typeof v.spent !== "number" || typeof v.requests !== "number" || v.closed !== true) {
      throw new Error(`the gateway did not close the job's key (${status})`);
    }
    return {
      id, jobId: String(v.jobId ?? ""), budget: Number(v.budget ?? 0), spent: v.spent, reserved: Number(v.reserved ?? 0),
      requests: v.requests, overshoots: Number(v.overshoots ?? 0), closed: true,
    };
  }
}
