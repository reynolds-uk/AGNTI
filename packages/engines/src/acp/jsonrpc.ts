import type { Readable, Writable } from "node:stream";

export class RpcError extends Error {
  code: number;
  data?: unknown;
  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = "RpcError";
    this.code = code;
    this.data = data;
  }
}

type Pending = {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
};

type RequestHandler = (params: unknown) => unknown | Promise<unknown>;
type NotificationHandler = (method: string, params: unknown) => void;

const DEFAULT_TIMEOUT_MS = 120000;
const DEFAULT_MAX_LINE_BYTES = 4 * 1024 * 1024;

export class Connection {
  private input: Readable;
  private output: Writable;
  private timeoutMs: number;
  private maxLineBytes: number;
  private nextId: number;
  private pending: Map<number, Pending>;
  private requestHandlers: Map<string, RequestHandler>;
  private notificationHandler: NotificationHandler | undefined;
  private buffer: Buffer;
  private closed: boolean;
  /** Set when the connection closed itself because a message was longer than maxLineBytes. */
  closedBecause: string | undefined;

  constructor(input: Readable, output: Writable, opts?: { timeoutMs?: number; maxLineBytes?: number }) {
    this.input = input;
    this.output = output;
    this.timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxLineBytes = opts?.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES;
    this.nextId = 1;
    this.pending = new Map();
    this.requestHandlers = new Map();
    this.notificationHandler = undefined;
    this.buffer = Buffer.alloc(0);
    this.closed = false;

    this.input.on("data", this.handleData);
    this.input.on("end", this.handleEnd);
    this.input.on("close", this.handleEnd);
    this.input.on("error", this.handleEnd);
  }

  request(method: string, params?: unknown): Promise<unknown> {
    if (this.closed) {
      return Promise.reject(new RpcError(-32001, "connection closed"));
    }
    const id = this.nextId;
    this.nextId += 1;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        entry.reject(new RpcError(-32000, "timed out"));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });

      const message: Record<string, unknown> = { jsonrpc: "2.0", id, method };
      if (params !== undefined) message.params = params;
      this.send(message);
    });
  }

  notify(method: string, params?: unknown): void {
    if (this.closed) return;
    const message: Record<string, unknown> = { jsonrpc: "2.0", method };
    if (params !== undefined) message.params = params;
    this.send(message);
  }

  onRequest(method: string, handler: (params: unknown) => unknown | Promise<unknown>): void {
    this.requestHandlers.set(method, handler);
  }

  onNotification(handler: (method: string, params: unknown) => void): void {
    this.notificationHandler = handler;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.input.off("data", this.handleData);
    this.input.off("end", this.handleEnd);
    this.input.off("close", this.handleEnd);
    this.input.off("error", this.handleEnd);

    const error = new RpcError(-32001, "connection closed");
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    this.pending.clear();
    this.buffer = Buffer.alloc(0);

    if (!this.output.writableEnded) {
      this.output.end();
    }
  }

  private send(message: Record<string, unknown>): void {
    if (this.closed || this.output.writableEnded) return;
    this.output.write(JSON.stringify(message) + "\n");
  }

  private handleData = (chunk: Buffer | string): void => {
    if (this.closed) return;
    const data = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
    let start = 0;
    while (start < data.length) {
      const newline = data.indexOf(0x0a, start);
      if (newline === -1) {
        const rest = data.subarray(start);
        this.buffer = this.buffer.length === 0 ? Buffer.from(rest) : Buffer.concat([this.buffer, rest]);
        if (this.buffer.length > this.maxLineBytes) {
          this.closedBecause = `a message longer than ${this.maxLineBytes} bytes`;
          this.close();
        }
        return;
      }
      const piece = data.subarray(start, newline);
      const lineBuffer = this.buffer.length === 0 ? piece : Buffer.concat([this.buffer, piece]);
      this.buffer = Buffer.alloc(0);
      if (lineBuffer.length > this.maxLineBytes) {
        this.closedBecause = `a message longer than ${this.maxLineBytes} bytes`;
        this.close();
        return;
      }
      this.handleLine(lineBuffer.toString("utf8"));
      if (this.closed) return;
      start = newline + 1;
    }
  };

  private handleEnd = (): void => {
    this.close();
  };

  private handleLine(line: string): void {
    const text = line.endsWith("\r") ? line.slice(0, -1) : line;
    if (text.trim().length === 0) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return;
    const message = parsed as Record<string, unknown>;
    if (message.jsonrpc !== "2.0") return;

    if (typeof message.method === "string") {
      if ("id" in message && message.id !== undefined && message.id !== null) {
        this.handleIncomingRequest(message.id as string | number, message.method, message.params);
      } else {
        const handler = this.notificationHandler;
        if (handler) {
          try {
            handler(message.method, message.params);
          } catch {
            // Notifications have no response.
          }
        }
      }
      return;
    }

    if (!("id" in message)) return;
    const id = message.id;
    if (typeof id !== "number") return;
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    clearTimeout(entry.timer);

    if ("error" in message && message.error !== undefined) {
      const raw = message.error;
      if (typeof raw === "object" && raw !== null) {
        const error = raw as Record<string, unknown>;
        const code = typeof error.code === "number" ? error.code : -32603;
        const text = typeof error.message === "string" ? error.message : "error";
        entry.reject(new RpcError(code, text, error.data));
      } else {
        entry.reject(new RpcError(-32603, "error"));
      }
      return;
    }
    entry.resolve(message.result);
  }

  private handleIncomingRequest(id: string | number, method: string, params: unknown): void {
    const handler = this.requestHandlers.get(method);
    if (!handler) {
      this.send({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: "method not found" },
      });
      return;
    }

    let result: unknown;
    try {
      result = handler(params);
    } catch (error) {
      this.sendError(id, error);
      return;
    }

    Promise.resolve(result).then(
      (value) => {
        this.send({ jsonrpc: "2.0", id, result: value === undefined ? null : value });
      },
      (error) => {
        this.sendError(id, error);
      },
    );
  }

  private sendError(id: string | number, error: unknown): void {
    if (error instanceof RpcError) {
      const payload: Record<string, unknown> = { code: error.code, message: error.message };
      if (error.data !== undefined) payload.data = error.data;
      this.send({ jsonrpc: "2.0", id, error: payload });
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    this.send({ jsonrpc: "2.0", id, error: { code: -32603, message } });
  }
}
