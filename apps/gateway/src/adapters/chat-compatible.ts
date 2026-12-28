// Adapter: any upstream that speaks the OpenAI-style chat completions route.
// That covers a local model server (Ollama's /v1 route, llama.cpp's server) and
// hosted providers. Vendor names belong here and nowhere else in the gateway.

import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { Readable } from "node:stream";

export interface Upstream {
  /** Base address, for example http://127.0.0.1:11434 (a local model server). */
  baseUrl: string;
  /** Read from a file only the gateway's own user can read. Empty for a local model. */
  apiKey?: string;
  timeoutMs?: number;
  /** Ask a thinking model to answer without thinking first. Set by the machine's owner, never by a job. */
  noThinking?: boolean;
}

/** The field this route takes for "do not think first". A model that does not think ignores it. */
export const NO_THINKING = { reasoning_effort: "none" } as const;

/** A local model can take minutes over one prompt (181 s and 263 s were measured). The job's own time limit still ends it. */
export const UPSTREAM_TIMEOUT_MS = 600_000;

/** Asks the model server. Not with fetch: Node's own fetch gives up after 300 s without a reply, or without the next
 *  piece of one, whatever its signal says, and that limit cannot be changed without a package. Redirects are not followed. */
export function forward(up: Upstream, body: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  const payload = Buffer.from(JSON.stringify(body));
  const headers: Record<string, string> = { "Content-Type": "application/json", "Content-Length": String(payload.length) };
  if (up.apiKey) headers.Authorization = `Bearer ${up.apiKey}`;
  const timeout = AbortSignal.timeout(up.timeoutMs ?? UPSTREAM_TIMEOUT_MS);
  const url = new URL("/v1/chat/completions", up.baseUrl);
  const ask = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((ok, fail) => {
    const req = ask(url, { method: "POST", headers, agent: false, signal: signal ? AbortSignal.any([signal, timeout]) : timeout }, (res) => {
      const status = res.statusCode ?? 502;
      const empty = status === 204 || status === 205 || status === 304;
      if (empty) res.resume();
      try { ok(new Response(empty ? null : Readable.toWeb(res) as ReadableStream, { status })); } catch (e) { res.destroy(); fail(e); }
    });
    req.on("error", (e) => fail(timeout.aborted ? timeout.reason : e));
    req.end(payload);
  });
}

/** Usage from a reply, in the shape this route uses. Undefined if missing or malformed. */
export function usageOf(reply: unknown): { inTokens: number; outTokens: number } | undefined {
  const u = (reply as { usage?: { prompt_tokens?: unknown; completion_tokens?: unknown } } | null)?.usage;
  if (!u || !Number.isInteger(u.prompt_tokens) || !Number.isInteger(u.completion_tokens)) return undefined;
  return { inTokens: u.prompt_tokens as number, outTokens: u.completion_tokens as number };
}
