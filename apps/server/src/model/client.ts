// A small client for a local chat model. No packages: Node's own fetch and AbortController.
// Nothing is logged here, and no copy of the messages is kept.

export interface ChatMessage { role: "system" | "user" | "assistant"; content: string }
export interface ModelSettings {
  baseUrl: string;
  model: string;
  timeoutMs: number;
  maxTokens: number;
  gapMs?: number;
  /** Sent as `Authorization: Bearer <key>`; never logged or included in an error. */
  apiKey?: string;
  /** Alias for apiKey, accepted for direct callers. */
  key?: string;
  /** Extra headers sent as given, except the headers the client sets itself. */
  headers?: Record<string, string>;
}

export class ModelError extends Error {
  kind: "unreachable" | "timeout" | "refused" | "bad-reply";
  constructor(kind: ModelError["kind"], message: string) {
    super(message);
    this.name = "ModelError";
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
      touch: () => void;
      timedOut: () => string | null;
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

const RESERVED_HEADERS = new Set(["authorization", "content-type", "host", "content-length"]);
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

interface OpenSettings {
  baseUrl: string;
  model: string;
  timeoutMs: number;
  maxTokens: number;
  gapMs: number;
  apiKey: string;
  headers: Array<[string, string]>;
}

/** Reads the settings safely; a missing or wrong-typed value is null, never a raw throw. */
function readSettings(s: unknown): OpenSettings | null {
  try {
    if (typeof s !== "object" || s === null) return null;
    const r = s as Record<string, unknown>;
    const baseUrl = r.baseUrl;
    const model = r.model;
    const timeoutMs = r.timeoutMs;
    const maxTokens = r.maxTokens;
    const gapRaw = r.gapMs;
    if (typeof baseUrl !== "string" || baseUrl.length === 0) return null;
    if (typeof model !== "string") return null;
    if (typeof timeoutMs !== "number" || !Number.isFinite(timeoutMs) || timeoutMs < 0) return null;
    if (typeof maxTokens !== "number" || !Number.isFinite(maxTokens) || maxTokens < 0) return null;
    const gapMs = gapRaw === undefined || gapRaw === null ? 30000 : gapRaw;
    if (typeof gapMs !== "number" || !Number.isFinite(gapMs) || gapMs < 0) return null;

    const keyRaw = r.apiKey !== undefined ? r.apiKey : r.key;
    if (keyRaw !== undefined && keyRaw !== null && typeof keyRaw !== "string") return null;
    const apiKey = typeof keyRaw === "string" ? keyRaw : "";
    if (apiKey !== "" && /[\r\n\0]/.test(apiKey)) return null;

    const headersRaw = r.headers;
    const headers: Array<[string, string]> = [];
    if (headersRaw !== undefined && headersRaw !== null) {
      if (typeof headersRaw !== "object" || Array.isArray(headersRaw)) return null;
      for (const [name, value] of Object.entries(headersRaw as Record<string, unknown>)) {
        if (typeof value !== "string") return null;
        if (!HEADER_NAME.test(name)) return null;
        if (RESERVED_HEADERS.has(name.toLowerCase())) return null;
        if (/[\x00-\x08\x0a-\x1f\x7f]/.test(value)) return null;
        headers.push([name, value]);
      }
    }
    return { baseUrl, model, timeoutMs, maxTokens, gapMs, apiKey, headers };
  } catch {
    return null;
  }
}

/** Builds the request headers: Content-Type, any extra headers, then the key's Authorization. */
function requestHeaders(settings: OpenSettings): Record<string, string> {
  const out: Record<string, string> = { "Content-Type": "application/json" };
  const set = (name: string, value: string) => {
    Object.defineProperty(out, name, {
      value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  };
  for (const [name, value] of settings.headers) set(name, value);
  if (settings.apiKey !== "") set("Authorization", `Bearer ${settings.apiKey}`);
  return out;
}

/** Reads an abort signal's state without letting a hostile getter throw. */
function callerAborted(signal: unknown): boolean {
  try {
    if (signal === null || typeof signal !== "object") return false;
    return (signal as { aborted?: unknown }).aborted === true;
  } catch {
    return false;
  }
}

async function open(
  s: ModelSettings,
  messages: ChatMessage[],
  stream: boolean,
  signal?: AbortSignal,
): Promise<Opened> {
  const settings = readSettings(s);
  if (settings === null) throw new ModelError("unreachable", "model settings are not usable");
  const ctrl = new AbortController();
  const gapMs = settings.gapMs;
  let timeoutMessage: string | null = null;
  let totalTimer: ReturnType<typeof setTimeout> | undefined;
  let gapTimer: ReturnType<typeof setTimeout> | undefined;
  let listenerAdded = false;
  const clearGap = () => {
    if (gapTimer !== undefined) {
      clearTimeout(gapTimer);
      gapTimer = undefined;
    }
  };
  const touch = () => {
    clearGap();
    gapTimer = setTimeout(() => {
      timeoutMessage ??= `model stopped sending for ${gapMs} ms`;
      ctrl.abort();
    }, gapMs);
  };
  const onAbort = () => ctrl.abort();
  const stop = () => {
    if (totalTimer !== undefined) {
      clearTimeout(totalTimer);
      totalTimer = undefined;
    }
    clearGap();
    if (listenerAdded) {
      listenerAdded = false;
      try {
        signal?.removeEventListener("abort", onAbort);
      } catch {
        // A signal that cannot remove its listener is simply left to expire.
      }
    }
  };
  try {
    if (signal !== undefined && signal !== null) {
      if (callerAborted(signal)) {
        ctrl.abort();
      } else {
        const add = (signal as { addEventListener?: unknown }).addEventListener;
        if (typeof add === "function") {
          add.call(signal, "abort", onAbort, { once: true });
          listenerAdded = true;
          if (callerAborted(signal)) ctrl.abort();
        }
      }
    }
    totalTimer = setTimeout(() => {
      timeoutMessage ??= `model did not answer within ${settings.timeoutMs} ms`;
      ctrl.abort();
    }, settings.timeoutMs);
    const res = await fetch(endpoint(settings.baseUrl), {
      method: "POST",
      headers: requestHeaders(settings),
      body: JSON.stringify({
        model: settings.model,
        messages,
        stream,
        max_tokens: settings.maxTokens,
        reasoning_effort: "none",
      }),
      redirect: "manual",
      signal: ctrl.signal,
    });
    if (!res.ok) {
      try {
        res.body?.cancel().catch(() => {});
      } catch {
        // The refused reply body could not be cancelled; the error is still plain.
      }
      stop();
      throw new ModelError("refused", `model refused the request: HTTP ${res.status}`);
    }
    touch();
    return {
      ok: true,
      res,
      stop,
      callerAborted: () => callerAborted(signal),
      touch,
      timedOut: () => timeoutMessage,
    };
  } catch (e) {
    stop();
    if (e instanceof ModelError) throw e;
    if (timeoutMessage !== null) throw new ModelError("timeout", timeoutMessage);
    if (callerAborted(signal)) return { ok: false };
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
  const { res, stop, callerAborted, touch, timedOut } = opened;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    if (!res.body) throw new ModelError("bad-reply", "model reply has no body");
    reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finished = false;
    while (!finished) {
      const chunk = await reader.read();
      const timeout = timedOut();
      if (timeout !== null) throw new ModelError("timeout", timeout);
      touch();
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
    const timeout = timedOut();
    if (timeout !== null) throw new ModelError("timeout", timeout);
    if (callerAborted()) return;
    throw new ModelError("unreachable", "model connection was lost");
  } finally {
    stop();
    if (reader) {
      try {
        await reader.cancel();
      } catch {
        // The stream is already closed or aborted.
      }
    }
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
  const { res, stop, callerAborted, touch, timedOut } = opened;
  try {
    let text: string;
    try {
      if (!res.body) {
        text = "";
      } else {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        try {
          let out = "";
          while (true) {
            const chunk = await reader.read();
            const timeout = timedOut();
            if (timeout !== null) throw new ModelError("timeout", timeout);
            touch();
            if (chunk.done) {
              out += decoder.decode();
              break;
            }
            out += decoder.decode(chunk.value, { stream: true });
          }
          text = out;
        } finally {
          stop();
          try {
            await reader.cancel();
          } catch {
            // The stream is already closed or aborted.
          }
        }
      }
    } catch (e) {
      if (e instanceof ModelError) throw e;
      const timeout = timedOut();
      if (timeout !== null) throw new ModelError("timeout", timeout);
      if (callerAborted()) return "";
      throw new ModelError("unreachable", "model connection was lost");
    }
    if (callerAborted()) return "";
    const timeout = timedOut();
    if (timeout !== null) throw new ModelError("timeout", timeout);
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
