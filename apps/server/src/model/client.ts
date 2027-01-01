// A small client for a local chat model. No packages: Node's own fetch and AbortController.
// Nothing is logged here, and no copy of the messages is kept.

/** A picture shown to an AI with a message. `data` is base64. */
export interface Picture { type: "image/jpeg" | "image/png" | "image/webp"; data: string }
export interface ChatMessage { role: "system" | "user" | "assistant"; content: string; pictures?: Picture[] }

/** A message as the common chat request writes it. */
function wire({ role, content, pictures }: ChatMessage): unknown {
  return pictures === undefined || pictures.length === 0 ? { role, content }
    : { role, content: [{ type: "text", text: content }, ...pictures.map((p) => ({ type: "image_url", image_url: { url: `data:${p.type};base64,${p.data}` } }))] };
}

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
  /**
   * An AI the owner added, reached at this address as it stands: `/chat/completions` is put after it. Such an AI is not
   * asked for things only a local model server knows, and small differences in its stream are allowed.
   */
  root?: string;
  /** What this AI calls the most an answer may be. Only with `root`. */
  limitWord?: "max_tokens" | "max_completion_tokens";
  /** Asks how much the answer used, and is told. Only with `root`. */
  askUsed?: boolean;
  used?: (u: Used) => void;
}
/** Tokens, as the AI counted them. */
export interface Used { in: number; out: number }

const MAX_LINE = 4_000_000;

export class ModelError extends Error {
  kind: "unreachable" | "timeout" | "refused" | "bad-reply";
  /** The HTTP status of a refusal. */
  status: number | null;
  /** A refusal's own words, for deciding what to do next. Never logged or shown: they may repeat a part of the key. */
  detail: string;
  /** An answer that began and was not finished by the AI itself: it was too long for it, or its own filter held it back. */
  why: "cut" | "held" | null = null;
  /** True when no connection was made, so the AI was given nothing to answer. */
  notSent = false;
  constructor(kind: ModelError["kind"], message: string, status: number | null = null, detail = "") {
    super(message);
    this.name = "ModelError";
    this.kind = kind;
    this.status = status;
    this.detail = detail;
    // Kept out of anything that prints the whole error.
    Object.defineProperty(this, "detail", { enumerable: false });
  }
}

const unsent = (words: string): ModelError => Object.assign(new ModelError("unreachable", words), { notSent: true });

/** What goes wrong before there is a connection. After that, an AI may have read the question, and may charge for it. */
const NEVER_MET = /^(ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EADDRNOTAVAIL|UND_ERR_CONNECT_TIMEOUT|CERT_|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT|UNABLE_TO_|ERR_TLS_|ERR_SSL_)/;
function neverMet(e: unknown): boolean {
  const cause = (e as { cause?: unknown } | null)?.cause as { code?: unknown } | undefined;
  return typeof cause?.code === "string" && NEVER_MET.test(cause.code);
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
  /** The AI said why it stopped. Some then end the stream without the usual last line. */
  ended?: boolean;
  why?: "cut" | "held";
  used?: Used;
}

function endpoint(settings: OpenSettings): string {
  if (settings.root !== null) return `${settings.root}/chat/completions`;
  return `${settings.baseUrl.replace(/\/+$/, "")}/v1/chat/completions`;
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
  root: string | null;
  limitWord: "max_tokens" | "max_completion_tokens";
  askUsed: boolean;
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
    const root = r.root === undefined ? null : r.root;
    if (root !== null && (typeof root !== "string" || !/^https?:\/\/[^\s]+[^/\s]$/.test(root))) return null;
    const limitWord = r.limitWord === "max_completion_tokens" ? "max_completion_tokens" : "max_tokens";
    return { baseUrl, model, timeoutMs, maxTokens, gapMs, apiKey, headers, root, limitWord, askUsed: r.askUsed === true };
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
  if (settings === null) throw unsent("model settings are not usable");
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
    const outside = settings.root !== null;
    const url = endpoint(settings);
    const post = (quick: boolean): Promise<Response> => fetch(url, {
      method: "POST",
      headers: requestHeaders(settings),
      body: JSON.stringify({
        model: settings.model,
        messages: messages.map(wire),
        stream,
        [outside ? settings.limitWord : "max_tokens"]: settings.maxTokens,
        ...(quick ? { reasoning_effort: "none" } : {}),
        ...(outside && stream && settings.askUsed ? { stream_options: { include_usage: true } } : {}),
      }),
      redirect: "manual",
      signal: ctrl.signal,
    });
    let res = await post(!outside && !SLOW_ONLY.has(url));
    // Some model servers know the setting and not this value of it. They are asked again without, and from then on.
    if (!outside && !SLOW_ONLY.has(url) && (res.status === 400 || res.status === 422) && (await firstWords(res)).includes("reasoning_effort")) {
      SLOW_ONLY.add(url);
      res = await post(false);
    }
    if (!res.ok) {
      const detail = outside ? await firstWords(res) : "";
      try {
        res.body?.cancel().catch(() => {});
      } catch {
        // The refused reply body could not be cancelled; the error is still plain.
      }
      stop();
      throw new ModelError("refused", `model refused the request: HTTP ${res.status}`, res.status, detail);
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
    throw neverMet(e) ? unsent("model is unreachable") : new ModelError("unreachable", "model is unreachable");
  }
}

/** The start of a refusal's own words, at most 4,000 characters and two seconds of waiting. */
async function firstWords(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let out = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 2_000); });
  try {
    while (out.length < 4_000) {
      const chunk = await Promise.race([reader.read(), late]);
      if (chunk === null || chunk.done) break;
      out += decoder.decode(chunk.value, { stream: true });
    }
  } catch {
    // What was read is enough, or there is nothing.
  } finally {
    clearTimeout(timer);
    void reader.cancel().catch(() => {});
  }
  return out.slice(0, 4_000);
}

/** A reply larger than this, in characters, is no answer, and is not held in memory. */
const MAX_REPLY = 4 * 1024 * 1024;
const tooLong = (): ModelError => new ModelError("bad-reply", "model sent a reply that is too long");

/** Local model servers that refuse to be told not to think first. */
const SLOW_ONLY = new Set<string>();

const WHY: Record<string, "cut" | "held"> = { length: "cut", model_length: "cut", max_tokens: "cut", content_filter: "held" };
const HELD_WORDS = { cut: "the answer was longer than the model may write", held: "the model's filter held the answer back" };
function unfinished(why: "cut" | "held"): ModelError {
  const e = new ModelError("refused", HELD_WORDS[why]);
  e.why = why;
  return e;
}

/** Text as one string, or in parts, of which those that hold its thinking are left out. */
function textOf(content: unknown): string | null {
  if (content === undefined || content === null) return null;
  if (typeof content === "string") return content;
  if (!Array.isArray(content) || !content.every((part) => isRecord(part) && typeof part.type === "string")) throw new ModelError("bad-reply", "model sent non-text content");
  const words = (content as { type: string; text?: unknown }[]).flatMap((part) => (part.type === "text" && typeof part.text === "string" ? [part.text] : []));
  return words.length === 0 ? null : words.join("");
}

function readStreamLine(raw: string, outside = false): StreamLine {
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
  const used = outside && isRecord(parsed) ? usedIn(parsed.usage) : undefined;
  // Some AIs end with a line that only counts what was used.
  if (outside && isRecord(parsed) && !isRecord(parsed.error) && (!Array.isArray(parsed.choices) || parsed.choices.length === 0)) {
    return { done: false, content: null, used };
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.choices) || parsed.choices.length === 0) {
    throw new ModelError("bad-reply", "model sent an unexpected stream line");
  }
  const choice = parsed.choices[0];
  if (!isRecord(choice)) throw new ModelError("bad-reply", "model sent an unexpected stream choice");
  const ended = outside && typeof choice.finish_reason === "string";
  const why = typeof choice.finish_reason === "string" && Object.hasOwn(WHY, choice.finish_reason) ? WHY[choice.finish_reason] : undefined;
  const delta = choice.delta;
  if (delta === undefined || (ended && delta === null)) return { done: false, content: null, ended, used, why };
  if (!isRecord(delta)) throw new ModelError("bad-reply", "model sent an unexpected stream delta");
  return { done: false, content: textOf(delta.content), ended, used, why };
}

function usedIn(v: unknown): Used | undefined {
  if (!isRecord(v)) return undefined;
  const n = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : -1);
  const out = { in: n(v.prompt_tokens), out: n(v.completion_tokens) };
  // A total larger than its two parts holds thinking that is charged as writing.
  if (out.in < 0 || out.out < 0) return undefined;
  return { in: out.in, out: Math.max(out.out, n(v.total_tokens) - out.in) };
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
    const outside = s.root !== undefined;
    let ended = false;
    let why: "cut" | "held" | undefined;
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
            const parsed = readStreamLine(line, outside);
            if (parsed.ended) ended = true;
            why = parsed.why ?? why;
            if (parsed.used) s.used?.(parsed.used);
            if (parsed.done) finished = true;
            else if (parsed.content !== null) yield parsed.content;
          }
        }
        if (!finished && !ended) throw new ModelError("bad-reply", "model reply ended before it was done");
        break;
      }
      buffer += decoder.decode(chunk.value, { stream: true });
      if (buffer.length > MAX_REPLY) throw tooLong();
      let nl: number;
      while (!finished && (nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        const parsed = readStreamLine(line, outside);
        if (parsed.ended) ended = true;
        why = parsed.why ?? why;
        if (parsed.used) s.used?.(parsed.used);
        if (parsed.done) {
          finished = true;
          break;
        }
        if (parsed.content !== null) yield parsed.content;
      }
      // One line holds a few words. One that never ends would be held until the memory is full.
      if (buffer.length > MAX_LINE) throw new ModelError("bad-reply", "model sent a line without an end");
    }
    // Said at the very end, after what it used was counted.
    if (why !== undefined) throw unfinished(why);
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
            if (out.length > MAX_REPLY) throw tooLong();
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
