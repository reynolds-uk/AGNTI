// J5 (Review, 18th December, option A): agnti-priv mints each job's gateway key itself, as root.
// The gateway's admin token stays in a root-only file; the helper never holds it, nor any job's key.
//   mint <user> <job id>   reads { budgetPence, model, seconds } on its input, refuses anything above root's caps,
//                          mints one key at the gateway's admin door on loopback, and writes it only into the
//                          prepared job's root-only variables file. It prints "minted" and nothing else.
//   stop                   closes the job's key before its four checks and reports what the key spent.
// Node's own modules only (fetch is Node's), and only files in this folder.
import type { GatewayConfig } from "./paths.ts";
import { PrivError } from "./paths.ts";

export interface MintDeps {
  /** One HTTP request to the gateway's admin door. Only ever called with the config's own loopback address. */
  http(method: "GET" | "POST" | "DELETE", url: string, headers: Record<string, string>, body: string | undefined, timeoutMs: number): Promise<{ status: number; text: string }>;
  /** The trimmed text of a regular file owned by root with no group or other bits; null otherwise. */
  readRootSecret(path: string): string | null;
}

export interface MintInput {
  budgetPence: number;
  model: string;
  seconds: number;
}

export interface KeyUse {
  spent: number;
  requests: number;
  overshoots: number;
}

const KEY_ID = /^k_[0-9a-f]{12}$/;
const KEY = /^agk_[A-Za-z0-9_-]{20,200}$/;
const TIMEOUT_MS = 5000;

function refuse(code: string, message: string): never {
  throw new PrivError(code, message);
}

/** The job's request, checked against root's caps. Exactly three keys; whole numbers only. */
export function parseMintInput(text: string, g: GatewayConfig): MintInput {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { refuse("bad-input", "stdin is not JSON"); }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) refuse("bad-input", "stdin must be an object");
  const o = raw as Record<string, unknown>;
  for (const k of Object.keys(o)) if (k !== "budgetPence" && k !== "model" && k !== "seconds") refuse("bad-input", `unknown key ${k}`);
  const { budgetPence, model, seconds } = o;
  if (typeof budgetPence !== "number" || !Number.isInteger(budgetPence) || budgetPence < 0) refuse("bad-input", "budgetPence: a whole number of pence");
  if (budgetPence > g.maxKeyPence) refuse("over-cap", `budget above this machine's cap of ${g.maxKeyPence} pence`);
  if (typeof model !== "string" || !g.mintModels.includes(model)) refuse("over-cap", "model not allowed on this machine");
  if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < 1) refuse("bad-input", "seconds: a whole number");
  if (seconds > g.maxKeySeconds) refuse("over-cap", `lifetime above this machine's cap of ${g.maxKeySeconds} seconds`);
  return { budgetPence, model, seconds };
}

function adminToken(g: GatewayConfig, d: MintDeps): string {
  const t = d.readRootSecret(g.adminTokenPath);
  if (t === null || t.length < 20 || t.length > 200) refuse("gateway-token", "the gateway's admin token file must be root's, mode 600, 20 to 200 characters");
  return t;
}

/** The gateway's own refusal words ({ error: { message } }), never more than a line. */
function why(text: string): string {
  try {
    const m = (JSON.parse(text) as { error?: { message?: unknown } }).error?.message;
    return typeof m === "string" ? `: ${m.replace(/[\r\n]+/g, " ").slice(0, 200)}` : "";
  } catch {
    return "";
  }
}

async function call(g: GatewayConfig, d: MintDeps, method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<{ status: number; text: string }> {
  const headers: Record<string, string> = { authorization: `Bearer ${adminToken(g, d)}` };
  if (body !== undefined) headers["content-type"] = "application/json";
  try {
    return await d.http(method, `${g.adminUrl}${path}`, headers, body === undefined ? undefined : JSON.stringify(body), TIMEOUT_MS);
  } catch {
    refuse("gateway-unreachable", "the gateway's admin door did not answer");
  }
}

/** check: the token file is right and the gateway accepts it (a read of a key that cannot exist answers 404, not 401). */
export async function checkGateway(g: GatewayConfig, d: MintDeps): Promise<void> {
  const r = await call(g, d, "GET", "/keys/k_000000000000");
  if (r.status === 401) refuse("gateway-token", "the gateway refused the admin token");
  if (r.status !== 404) refuse("gateway-unreachable", `the gateway's admin door answered ${r.status}`);
}

/** Mints one key for the job. Returns the key and its id; the caller writes the key only into the job's variables file. */
export async function mintKey(g: GatewayConfig, d: MintDeps, jobId: string, input: MintInput): Promise<{ id: string; token: string }> {
  const perReply = g.maxTokensPerRequest;
  const r = await call(g, d, "POST", "/keys", {
    jobId,
    budget: input.budgetPence,
    models: [input.model],
    // Wall-clock time: the gateway checks expiry against its own clock.
    expiresAt: new Date(Date.now() + input.seconds * 1000).toISOString(),
    maxTokensPerRequest: perReply,
  });
  let out: { id?: unknown; token?: unknown } = {};
  try { out = JSON.parse(r.text) as typeof out; } catch { /* checked below */ }
  if (r.status !== 201 || typeof out.id !== "string" || !KEY_ID.test(out.id) || typeof out.token !== "string" || !KEY.test(out.token)) {
    refuse("mint-refused", `the gateway did not mint a key (${r.status}${r.status === 201 ? "" : why(r.text)})`);
  }
  return { id: out.id, token: out.token };
}

/** Closes a job's key and reads back what it spent. Throws PrivError when it cannot. */
export async function closeKey(g: GatewayConfig, d: MintDeps, id: string): Promise<KeyUse> {
  if (!KEY_ID.test(id)) refuse("bad-key-id", "the job's key id is not one the gateway gives");
  const r = await call(g, d, "DELETE", `/keys/${id}`);
  let v: { spent?: unknown; requests?: unknown; overshoots?: unknown; closed?: unknown } = {};
  try { v = JSON.parse(r.text) as typeof v; } catch { /* checked below */ }
  if (r.status !== 200 || v.closed !== true || typeof v.spent !== "number" || typeof v.requests !== "number" || typeof v.overshoots !== "number") {
    refuse("close-failed", `the gateway did not close the job's key (${r.status}${why(r.text)})`);
  }
  return { spent: v.spent, requests: v.requests, overshoots: v.overshoots };
}
