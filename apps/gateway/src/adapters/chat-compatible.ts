// Adapter: any upstream that speaks the OpenAI-style chat completions route.
// That covers a local model server (Ollama's /v1 route, llama.cpp's server) and
// hosted providers. Vendor names belong here and nowhere else in the gateway.

export interface Upstream {
  /** Base address, for example http://127.0.0.1:11434 (a local model server). */
  baseUrl: string;
  /** Read from a file only the gateway's own user can read. Empty for a local model. */
  apiKey?: string;
  timeoutMs?: number;
}

/** A local model can take minutes over one prompt (181 s and 263 s were measured). The job's own time limit still ends it. */
export const UPSTREAM_TIMEOUT_MS = 600_000;

export function forward(up: Upstream, body: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (up.apiKey) headers.Authorization = `Bearer ${up.apiKey}`;
  const timeout = AbortSignal.timeout(up.timeoutMs ?? UPSTREAM_TIMEOUT_MS);
  return fetch(new URL("/v1/chat/completions", up.baseUrl), {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
}

/** Usage from a reply, in the shape this route uses. Undefined if missing or malformed. */
export function usageOf(reply: unknown): { inTokens: number; outTokens: number } | undefined {
  const u = (reply as { usage?: { prompt_tokens?: unknown; completion_tokens?: unknown } } | null)?.usage;
  if (!u || !Number.isInteger(u.prompt_tokens) || !Number.isInteger(u.completion_tokens)) return undefined;
  return { inTokens: u.prompt_tokens as number, outTokens: u.completion_tokens as number };
}
