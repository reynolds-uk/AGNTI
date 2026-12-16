// A small client for a local chat model. No packages: Node's own fetch and AbortController.
// Nothing is logged here, and no copy of the messages is kept.

export interface ChatMessage { role: "system" | "user" | "assistant"; content: string }
export interface ModelSettings { baseUrl: string; model: string; timeoutMs: number; maxTokens: number }

export class ModelError extends Error {
  kind: ModelError["kind"];
  constructor(kind: ModelError["kind"], message: string) {
    super(message);
    this.kind = kind;
  }
}

type Opened =
  | { ok: false }
  | {
      ok: true;
      res: Response;
      stop: () => void;
      callerAborted: () => boolean;
    };

interface StreamLine {
  done: boolean;
  content: string | null;
}

function endpoint(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/v1/chat/completions`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function open(
  s: ModelSettings,
  messages: ChatMessage[],
  stream: boolean,
  signal?: AbortSignal,
): Promise<Opened> {
  const ctrl = new AbortController();
  let timedOut = false;
  const onAbort = () => ctrl.abort();
  if (signal?.aborted) ctrl.abort();
  else signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, s.timeoutMs);
  const stop = () => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  };
  try {
    const res = await fetch(endpoint(s.baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: s.model, messages, stream, max_tokens: s.maxTokens }),
      redirect: "manual",
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      res.body?.cancel().catch(() => {});
      stop();
      throw new ModelError("refused", `model refused the request: HTTP ${res.status}`);
    }
    return { ok: true, res, stop, callerAborted: () => signal?.aborted ?? false };
  } catch (e) {
    stop();
    if (e instanceof ModelError) throw e;
    if (timedOut) throw new ModelError("timeout", `model did not answer within ${s.timeoutMs} ms`);
    if (signal?.aborted) return { ok: false };
    throw new ModelError("unreachable", "model is unreachable");
  }
}

function readStreamLine(raw: string): StreamLine {
  const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
  if (!line.startsWith("data:")) return { done: false, content: null };
  const payload = line.slice(5).trim();
  if (payload === "[DONE]") return { done: true, content: null };
  if (payload === "") return { done: false, content: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    throw new ModelError("bad-reply", "model sent a stream line that is not JSON");
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.choices) || parsed.choices.length === 0) {
    throw new ModelError("bad-reply", "model sent an unexpected stream line");
  }
  const choice = parsed.choices[0];
  if (!isRecord(choice)) throw new ModelError("bad-reply", "model sent an unexpected stream choice");
  const delta = choice.delta;
  if (delta === undefined) return { done: false, content: null };
  if (!isRecord(delta)) throw new ModelError("bad-reply", "model sent an unexpected stream delta");
  const content = delta.content;
  if (content === undefined || content === null) return { done: false, content: null };
  if (typeof content !== "string") throw new ModelError("bad-reply", "model sent non-text content");
  return { done: false, content };
}

/** Streams the answer as text pieces. Ends when the model sends `[DONE]`. */
export async function* streamChat(
  s: ModelSettings,
  messages: ChatMessage[],
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const opened = await open(s, messages, true, signal);
  if (!opened.ok) return;
  const { res, stop, callerAborted } = opened;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    if (!res.body) throw new ModelError("bad-reply", "model reply has no body");
    reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finished = false;
    while (!finished) {
      const chunk = await reader.read();
      if (chunk.done) {
        buffer += decoder.decode();
        if (buffer.length > 0) {
          for (const line of buffer.split("\n")) {
            if (finished) break;
            const parsed = readStreamLine(line);
            if (parsed.done) finished = true;
            else if (parsed.content !== null) yield parsed.content;
          }
        }
        if (!finished) throw new ModelError("bad-reply", "model reply ended before it was done");
        break;
      }
      buffer += decoder.decode(chunk.value, { stream: true });
      let nl: number;
      while (!finished && (nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        const parsed = readStreamLine(line);
        if (parsed.done) {
          finished = true;
          break;
        }
        if (parsed.content !== null) yield parsed.content;
      }
    }
  } catch (e) {
    if (e instanceof ModelError) throw e;
    if (callerAborted()) return;
    throw new ModelError("unreachable", "model connection was lost");
  } finally {
    if (reader) {
      try {
        await reader.cancel();
      } catch {
        // The stream is already closed or aborted.
      }
    }
    stop();
  }
}

/** The whole answer at once (not streamed). */
export async function chatOnce(
  s: ModelSettings,
  messages: ChatMessage[],
  signal?: AbortSignal,
): Promise<string> {
  const opened = await open(s, messages, false, signal);
  if (!opened.ok) return "";
  const { res, stop, callerAborted } = opened;
  try {
    let text: string;
    try {
      text = await res.text();
    } catch {
      if (callerAborted()) return "";
      throw new ModelError("unreachable", "model connection was lost");
    }
    if (callerAborted()) return "";
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ModelError("bad-reply", "model sent a reply that is not JSON");
    }
    if (!isRecord(parsed) || !Array.isArray(parsed.choices) || parsed.choices.length === 0) {
      throw new ModelError("bad-reply", "model sent an unexpected reply");
    }
    const choice = parsed.choices[0];
    if (!isRecord(choice) || !isRecord(choice.message)) {
      throw new ModelError("bad-reply", "model sent an unexpected reply");
    }
    const content = choice.message.content;
    if (typeof content !== "string") throw new ModelError("bad-reply", "model sent non-text content");
    return content;
  } finally {
    stop();
  }
}
