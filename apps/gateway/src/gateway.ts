// P4: AGNTI's own gateway. Every model call a job makes comes through here.
// It checks the job's key, the model, the size of the request and the money,
// forwards to the model, counts what it cost, and refuses everything else.
// Any error refuses (fails closed). No packages: node:http and fetch only.
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse, Server } from "node:http";
import { timingSafeEqual, createHash } from "node:crypto";
import { Keys } from "./keys.ts";
import type { KeySpec, KeyState } from "./keys.ts";
import { cost } from "./prices.ts";
import type { PriceTable } from "./prices.ts";
import { forward, NO_THINKING, usageOf } from "./adapters/chat-compatible.ts";
import type { Upstream } from "./adapters/chat-compatible.ts";
import { dropOffer, dropToolCalls, logWord, usesTools } from "./tools.ts";

export interface GatewayOptions {
  prices: PriceTable;
  upstream: Upstream;
  /** Token the helper uses on the admin port. Never given to a job. */
  adminToken: string;
  host?: string;          // loopback only by default
  port?: number;          // the jobs' door
  adminPort?: number;     // the helper's door; not among a job's doors
  maxBodyBytes?: number;
  now?: () => number;
  /** One line per request: key id, model, tokens, cost, result. Never the prompt or the key.
   *  On a key without tools, also what was removed: the fields, how many tools, their cleaned names, and how many calls. */
  log?: (line: Record<string, unknown>) => void;
}

export interface Gateway {
  url: string;
  adminUrl: string;
  keys: Keys;
  close(): Promise<void>;
}

class Refusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

const send = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
  if (res.headersSent) { res.end(); return; }
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(body));
};
const refuse = (req: IncomingMessage, res: ServerResponse, status: number, message: string) => {
  const answer = () => {
    if (res.destroyed || res.headersSent) { res.end(); return; }
    send(res, status, { error: { message, type: "agnti_refused" } }, status === 413 ? { Connection: "close" } : {});
  };
  if (status === 413 && !req.complete) {
    // Let the caller finish sending the body it is already writing, then answer.
    const onEnd = () => { req.off("close", onClose); answer(); };
    const onClose = () => { req.off("end", onEnd); };
    req.once("end", onEnd);
    req.once("close", onClose);
    return;
  }
  answer();
};

function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((ok, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let stopped = false;
    let settled = false;
    let destroyed = false;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (!stopped && size > limit) {
        stopped = true;
        chunks.length = 0;
        req.resume();
        if (!settled) { settled = true; fail(new Refusal(413, "request too large")); }
      }
      if (!stopped) chunks.push(c);
      if (!destroyed && size > limit * 16) {
        destroyed = true;
        req.destroy();
      }
    });
    req.on("end", () => {
      if (stopped || settled) return;
      settled = true;
      ok(Buffer.concat(chunks));
    });
    req.on("error", (e) => {
      if (settled) return;
      settled = true;
      fail(e);
    });
  });
}

const listen = (s: Server, port: number, host: string) =>
  new Promise<number>((ok) => s.listen(port, host, () => {
    const a = s.address();
    ok(typeof a === "object" && a ? a.port : port);
  }));

export async function startGateway(o: GatewayOptions): Promise<Gateway> {
  const host = o.host ?? "127.0.0.1";
  const limit = o.maxBodyBytes ?? 1_000_000;
  const keys = new Keys(o.now);
  const log = o.log ?? ((l) => console.log(JSON.stringify(l)));
  const adminHash = createHash("sha256").update(o.adminToken).digest();

  // ---------- the jobs' door: one chat route, nothing else ----------
  const jobs = createServer(async (req, res) => {
    let key: KeyState | undefined;
    let held = 0;
    let model = "";
    let settled = false;
    // What was removed on a key without tools. Joins the request's one log line.
    let removed: Record<string, unknown> = {};
    const finish = (actual: number, result: string, inTokens = 0, outTokens = 0) => {
      if (!key || settled) return;
      settled = true;
      const charged = keys.settle(key, held, actual);
      log({ key: key.id, model, inTokens, outTokens, cost: charged, result, ...removed });
    };
    try {
      if (req.method !== "POST" || req.url !== "/v1/chat/completions") throw new Refusal(404, "only the chat route is open");
      const auth = req.headers.authorization ?? "";
      const checked = keys.check(auth.startsWith("Bearer ") ? auth.slice(7) : undefined);
      if (typeof checked === "string") throw new Refusal(401, checked);
      key = checked;

      const raw = await readBody(req, limit);
      let body: Record<string, unknown>;
      try { body = JSON.parse(raw.toString("utf8")); } catch { throw new Refusal(400, "send JSON"); }
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new Refusal(400, "send a JSON object");
      const allowed = new Set(["model", "messages", "max_tokens", "max_completion_tokens", "stream", "stream_options", "temperature", "top_p", "stop", "tools", "tool_choice", "seed"]);
      for (const field of Object.keys(body)) {
        if (!allowed.has(field)) throw new Refusal(400, `field not allowed: ${logWord(field)}`);
      }
      // Engines send stream_options with their requests. Only {include_usage: true or false} is accepted, and the
      // caller's value is always thrown away: with stream on the gateway sends its own {include_usage: true}
      // (it needs the usage to count spend), and without stream nothing is sent.
      if ("stream_options" in body && !streamOptionsOk(body.stream_options)) {
        throw new Refusal(400, "stream_options: only {\"include_usage\": true or false}");
      }

      if ("stream" in body && typeof body.stream !== "boolean") throw new Refusal(400, "stream: true or false");

      model = typeof body.model === "string" ? body.model : "";
      if (!key.models.includes(model)) { model = logWord(model); throw new Refusal(403, "model not allowed for this key"); }
      const price = o.prices[model];
      if (!price) throw new Refusal(403, "no price for this model");
      const maxOut = body.max_tokens ?? body.max_completion_tokens;
      if (!Number.isInteger(maxOut) || (maxOut as number) < 1) throw new Refusal(400, "set max_tokens");
      if ((maxOut as number) > key.maxTokensPerRequest) throw new Refusal(400, "max_tokens above this key's limit");
      if (!Array.isArray(body.messages)) throw new Refusal(400, "messages required");
      // Text only: the money check counts bytes as tokens, which holds for text and not for images.
      for (const m of body.messages as { content?: unknown; tool_calls?: unknown }[]) {
        const c = m?.content;
        const hasToolCalls = Array.isArray(m?.tool_calls) && m.tool_calls.length > 0;
        const textOnly = typeof c === "string"
          || (Array.isArray(c) && c.every((p) => p && typeof p === "object" && (p as { type?: unknown }).type === "text"))
          || (c === null && hasToolCalls);
        if (!textOnly) throw new Refusal(400, "text messages only");
      }
      // A key without tools can have no tool call behind it. One here means something ran a tool, so refuse.
      if (!key.tools && (body.messages as unknown[]).some(usesTools)) {
        throw new Refusal(400, "this key has no tools: a message holds a tool call or a tool's answer");
      }

      const stream = body.stream === true;
      const out: Record<string, unknown> = { ...body, max_tokens: maxOut };
      delete out.max_completion_tokens;
      delete out.stream_options;
      if (stream) out.stream_options = { include_usage: true };
      if (o.upstream.noThinking) Object.assign(out, NO_THINKING);
      const offer = key.tools ? undefined : dropOffer(out);

      // Worst case: every byte of the request as sent a token, plus the most it may write.
      const worst = cost(price, Buffer.byteLength(JSON.stringify(out)), maxOut as number);
      if (!keys.reserve(key, worst)) { key = undefined; throw new Refusal(402, "over budget"); }
      held = worst;
      if (offer) {
        key.toolsDropped += offer.toolsDropped;
        removed = { ...offer };
      }

      const abort = new AbortController();
      res.on("close", () => abort.abort());
      const up = await forward(o.upstream, out, abort.signal);

      // The model was offered no tools, so it should ask for none. If it does, the engine never sees the call.
      const noCalls = !key.tools && up.ok;
      const calls = new Set<string>();
      // Always written out again from what was read, never passed as sent: a field given twice would hide a call.
      const withoutCalls = (reply: unknown): string => {
        const before = calls.size;
        dropToolCalls(reply, calls);
        key!.toolCallsDropped += calls.size - before;
        if (calls.size) removed.toolCallsDropped = calls.size;
        return JSON.stringify(reply);
      };

      if (!stream || !up.body) {
        let text = await up.text();
        let reply: unknown;
        try { reply = JSON.parse(text); } catch { reply = undefined; }
        const u = up.ok ? usageOf(reply) : undefined;
        const unread = noCalls && reply === undefined; // a reply that cannot be read is not passed on
        if (noCalls && !unread) text = withoutCalls(reply);
        if (u) finish(cost(price, u.inTokens, u.outTokens), "ok", u.inTokens, u.outTokens);
        else finish(held, up.ok ? "no usage: charged in full" : `upstream ${up.status}: charged in full`);
        const good = up.ok && !unread;
        res.writeHead(good ? 200 : 502, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(good ? text : JSON.stringify({ error: { message: "the model failed", type: "agnti_upstream" } }));
        return;
      }

      // Streamed: pass each event through, and read the usage from the last one.
      // On a key without tools nothing passes unread: only whole lines, and only events that could be parsed.
      res.writeHead(up.ok ? 200 : 502, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
      const decoder = new TextDecoder();
      let buffer = "";
      let usage: ReturnType<typeof usageOf>;
      let done = false;
      for await (const chunk of up.body) {
        if (!noCalls) res.write(chunk);
        let clean = "";
        buffer += decoder.decode(chunk as Uint8Array, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line.startsWith("data:")) {
            if (line === "") clean += "\n";
            else if (line.startsWith(":")) clean += ":\n"; // keeps the connection alive; its text is dropped
            continue;
          }
          const data = line.slice(5).trim();
          if (data === "[DONE]") { done = true; clean += "data: [DONE]\n"; continue; }
          let event: unknown;
          try { event = JSON.parse(data); } catch { continue; /* not ours to judge */ }
          usage = usageOf(event) ?? usage;
          if (noCalls) clean += `data: ${withoutCalls(event)}\n`;
        }
        if (noCalls && clean) res.write(clean);
      }
      res.end();
      if (up.ok && done && usage) finish(cost(price, usage.inTokens, usage.outTokens), "ok", usage.inTokens, usage.outTokens);
      else finish(held, done ? "no usage: charged in full" : "stream cut: charged in full");
    } catch (e) {
      // Anything after a hold was placed is charged in full: the model may have run.
      if (held) finish(held, "error: charged in full");
      else if (key) log({ key: key.id, model, cost: 0, result: (e as Error).message });
      if (e instanceof Refusal) refuse(req, res, e.status, e.message);
      else refuse(req, res, 500, "refused: the gateway failed closed");
    }
  });

  // ---------- the helper's door: mint, read and close keys ----------
  const admin = createServer(async (req, res) => {
    try {
      const auth = req.headers.authorization ?? "";
      const given = createHash("sha256").update(auth.startsWith("Bearer ") ? auth.slice(7) : "").digest();
      if (!timingSafeEqual(given, adminHash)) throw new Refusal(401, "admin token required");
      const url = req.url ?? "/";
      if (req.method === "POST" && url === "/keys") {
        const spec = JSON.parse((await readBody(req, 16_384)).toString("utf8")) as KeySpec;
        return send(res, 201, keys.mint(spec));
      }
      const m = url.match(/^\/keys\/(k_[0-9a-f]{12})$/);
      const k = m ? keys.get(m[1]) : undefined;
      if (!k) throw new Refusal(404, "no such key");
      const view = { id: k.id, jobId: k.jobId, budget: k.budget, spent: k.spent, reserved: k.reserved, requests: k.requests, overshoots: k.overshoots, tools: k.tools, toolsDropped: k.toolsDropped, toolCallsDropped: k.toolCallsDropped, closed: k.closed };
      if (req.method === "GET") return send(res, 200, view);
      if (req.method === "DELETE") { keys.close(k.id); return send(res, 200, { ...view, closed: true }); }
      throw new Refusal(405, "not allowed");
    } catch (e) {
      if (e instanceof Refusal) refuse(req, res, e.status, e.message);
      else refuse(req, res, 400, (e as Error).message);
    }
  });

  const port = await listen(jobs, o.port ?? 4320, host);
  const adminPort = await listen(admin, o.adminPort ?? 4321, host);
  return {
    url: `http://${host}:${port}`,
    adminUrl: `http://${host}:${adminPort}`,
    keys,
    close: () => new Promise<void>((done) => {
      let n = 0;
      const one = () => { if (++n === 2) done(); };
      jobs.close(one); admin.close(one);
      jobs.closeAllConnections(); admin.closeAllConnections();
    }),
  };
}

/** True only for an object whose one key is include_usage, with a true or false value. */
export function streamOptionsOk(opts: unknown): boolean {
  if (!opts || typeof opts !== "object" || Array.isArray(opts)) return false;
  const keys = Object.keys(opts);
  return keys.length === 1 && keys[0] === "include_usage" && typeof (opts as { include_usage: unknown }).include_usage === "boolean";
}
