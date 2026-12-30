// The only way out for a tool that works with a model on this computer. A model server does more than answer: it fetches models
// from any address, passes questions on to a company, and deletes. So the tool never reaches it. It reaches this, which lives as
// long as one change is being made, and lets through a question to the one model the owner chose, and what is asked about it.
import { createServer, request } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

const MOST = 32 * 1024 * 1024;
const ASKS = new Set(["/api/chat", "/v1/chat/completions", "/api/show"]);
const LOOKS = new Set(["/api/tags", "/api/version", "/v1/models"]);

export interface ModelGate { port: number; close: () => void }

async function whole(req: IncomingMessage): Promise<Buffer | null> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) { size += (part as Buffer).length; if (size > MOST) return null; parts.push(part as Buffer); }
  return Buffer.concat(parts);
}

/** What a question may hold. Anything else is left out, because a server can read a name it knows in another spelling, and take another model from it. */
const FIELDS = new Set(["messages", "tools", "tool_choice", "parallel_tool_calls", "stream", "stream_options", "options", "format", "response_format", "think", "reasoning_effort", "temperature", "top_p", "seed", "stop", "max_tokens", "max_completion_tokens", "keep_alive", "verbose"]);

/** The question to pass on, made anew with the one model in it. Null when it is not for that model. */
export function forModel(body: Buffer, model: string): string | null {
  try {
    const v: unknown = JSON.parse(body.toString("utf8"));
    if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
    const all = Object.entries(v as Record<string, unknown>), named = all.filter(([k]) => /^(?:model|name)$/i.test(k));
    // What is asked about a model is asked under either name.
    if (named.length === 0 || named.some(([, m]) => m !== model)) return null;
    return JSON.stringify({ model, ...Object.fromEntries(all.filter(([k]) => FIELDS.has(k))) });
  } catch { return null; }
}

export async function openModelGate(to: number, model: string): Promise<ModelGate> {
  const no = (res: ServerResponse): void => { res.writeHead(403, { "Content-Type": "application/json" }); res.end('{"error":"not from here"}'); };
  const server = createServer((req, res) => {
    void (async () => {
      const ask = req.method === "POST" && ASKS.has(req.url ?? ""), look = req.method === "GET" && LOOKS.has(req.url ?? "");
      if (!ask && !look) { req.resume(); no(res); return; }
      const body = await whole(req);
      const said = body === null ? null : ask ? forModel(body, model) : "";
      if (said === null) { no(res); return; }
      const on = request({ host: "127.0.0.1", port: to, method: req.method, path: req.url, headers: ask ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(said) } : {} }, (back) => {
        res.writeHead(back.statusCode ?? 502, { "Content-Type": back.headers["content-type"] ?? "application/json" });
        back.pipe(res);
        back.on("error", () => res.destroy());
      });
      on.on("error", () => { if (res.headersSent) res.destroy(); else { res.writeHead(502); res.end(); } });
      res.on("close", () => on.destroy());
      on.end(said);
    })().catch(() => res.destroy());
  });
  server.on("clientError", (_e, s) => s.destroy());
  await new Promise<void>((ok, fail) => { server.once("error", fail); server.listen(0, "127.0.0.1", ok); });
  return { port: (server.address() as AddressInfo).port, close: () => { server.close(); server.closeAllConnections(); } };
}
