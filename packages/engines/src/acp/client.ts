import type { ChildProcess } from "node:child_process";
import { Connection, RpcError } from "./jsonrpc.ts";
import type { Authority, PermissionOption } from "./permissions.ts";
import { decide, decideStrict } from "./permissions.ts";
import { answerText, stepLine } from "./protocol.ts";
import type {
  InitializeResult,
  SessionNewParams,
  SessionNewResult,
  SessionPromptResult,
  SessionRequestPermissionParams,
} from "./protocol.ts";

export interface RunEvents {
  onStep?: (line: string) => void;
  onText?: (piece: string) => void;
}

/** Limits for an engine whose messages are untrusted (Review's J4). All optional; the defaults keep the old behaviour. */
export interface SessionLimits {
  timeoutMs?: number;
  /** The longest message line, in bytes. Longer: the session is closed. */
  maxLineBytes?: number;
  /** The most messages the engine may send in any one second, and in all. More: the session is closed. */
  maxPerSecond?: number;
  maxMessages?: number;
  /** The longest answer, in characters. Longer: the session is closed. */
  maxAnswerChars?: number;
  /** Permissions denied unless the authority grants them (decideStrict), and each denial reported. */
  strict?: boolean;
  onDenied?: (title: string, kind: string | undefined) => void;
}

export interface RunOutcome {
  stopReason: string;
  text: string;
  steps: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Talks ACP to an already started engine process (its stdin/stdout): initialize, session/new with cwd, one session/prompt; answers permission requests with decide(authority, ...). */
export class AcpSession {
  private child: ChildProcess;
  private authority: Authority;
  private connection: Connection;
  private sessionId: string | undefined;
  private exited: boolean;
  private closing: boolean;
  private activeEvents: RunEvents | undefined;
  private activeSteps: string[] = [];
  private activeText = "";
  private current: Promise<unknown> | undefined;
  private exitHandler: () => void;
  private limits: SessionLimits;
  private overLimit: string | undefined;
  private messages = 0;
  private windowStart = 0;
  private inWindow = 0;

  constructor(child: ChildProcess, authority: Authority, opts?: SessionLimits) {
    if (!child.stdin || !child.stdout) {
      throw new Error("engine process has no stdin/stdout");
    }
    this.child = child;
    this.authority = authority;
    this.limits = opts ?? {};
    this.connection = new Connection(child.stdout, child.stdin, { timeoutMs: opts?.timeoutMs, maxLineBytes: opts?.maxLineBytes });
    this.sessionId = undefined;
    this.exited = false;
    this.closing = false;
    this.activeEvents = undefined;

    this.exitHandler = () => {
      this.exited = true;
      this.connection.close();
    };
    child.once("exit", this.exitHandler);

    this.connection.onRequest("session/request_permission", (params: unknown) => {
      this.count();
      const choose = this.limits.strict ? decideStrict : decide;
      if (!isRecord(params)) return choose(this.authority, undefined, []);
      const raw = params as unknown as Partial<SessionRequestPermissionParams>;
      const toolCall = isRecord(raw.toolCall) ? raw.toolCall : {};
      const kind = typeof toolCall.kind === "string" ? toolCall.kind : undefined;
      const options: PermissionOption[] = Array.isArray(raw.options)
        ? raw.options.filter(
            (option): option is PermissionOption =>
              isRecord(option) &&
              typeof option.optionId === "string" &&
              typeof option.name === "string" &&
              (option.kind === "allow_once" ||
                option.kind === "allow_always" ||
                option.kind === "reject_once" ||
                option.kind === "reject_always"),
          )
        : [];
      const decision = choose(this.authority, kind, options);
      const allowed = decision.outcome.outcome === "selected" && options.some((o) => o.optionId === (decision.outcome as { optionId?: string }).optionId && o.kind === "allow_once");
      if (!allowed && this.limits.onDenied) {
        const title = typeof toolCall.title === "string" ? toolCall.title.slice(0, 80) : "a tool";
        try { this.limits.onDenied(title, kind); } catch { /* the caller's problem */ }
      }
      return decision;
    });

    this.connection.onNotification((method: string, params: unknown) => {
      if (!this.count()) return;
      if (method !== "session/update" || !isRecord(params)) return;
      if (this.sessionId !== undefined && params.sessionId !== undefined && params.sessionId !== this.sessionId) {
        return;
      }
      const update = params.update;
      const line = stepLine(update);
      if (line !== null) {
        this.activeSteps.push(line);
        this.activeEvents?.onStep?.(line);
      }
      const piece = answerText(update);
      if (piece !== null) {
        const most = this.limits.maxAnswerChars;
        if (most !== undefined && this.activeText.length + piece.length > most) {
          this.stopFor(`the answer is longer than ${most} characters`);
          return;
        }
        this.activeText += piece;
        this.activeEvents?.onText?.(piece);
      }
    });
  }

  async start(cwd: string): Promise<void> {
    if (this.exited) throw new Error("engine exited");
    if (this.sessionId !== undefined) return;

    const init = await this.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
      },
    });
    if (!isRecord(init) || init.protocolVersion !== 1) {
      const version = isRecord(init) && typeof init.protocolVersion === "number" ? init.protocolVersion : "unknown";
      throw new Error(`unsupported protocol version: ${version}`);
    }

    // Review 18th December, 19:30 (route (a)): the engine is to offer the model no tools. No MCP servers, and an
    // empty extension selection. Both are written here and nowhere else: no caller can pass them, and nothing a job
    // supplies reaches this message but the folder it works in.
    const params: SessionNewParams = { cwd, mcpServers: [], _meta: { enabledExtensions: [] } };
    const created = await this.request("session/new", params);
    if (!isRecord(created) || typeof (created as Partial<SessionNewResult>).sessionId !== "string") {
      throw new Error("session/new returned no sessionId");
    }
    this.sessionId = (created as SessionNewResult).sessionId;
  }

  async prompt(text: string, events?: RunEvents): Promise<RunOutcome> {
    if (this.sessionId === undefined) throw new Error("session not started");
    if (this.exited) throw new Error("engine exited");

    this.activeEvents = events;
    this.activeSteps = [];
    this.activeText = "";
    const sessionId = this.sessionId;

    const run = (async () => {
      const result = await this.request("session/prompt", {
        sessionId,
        prompt: [{ type: "text", text }],
      });
      const stopReason =
        isRecord(result) && typeof (result as Partial<SessionPromptResult>).stopReason === "string"
          ? (result as SessionPromptResult).stopReason
          : "end_turn";
      return {
        stopReason,
        text: this.activeText,
        steps: [...this.activeSteps],
      };
    })();

    this.current = run;
    try {
      return await run;
    } finally {
      if (this.current === run) this.current = undefined;
      if (this.activeEvents === events || this.activeEvents === undefined) {
        this.activeEvents = undefined;
      }
    }
  }

  /** Redirect: a new prompt in the same session after the current one ends. */
  redirect(text: string, events?: RunEvents): Promise<RunOutcome> {
    const previous = this.current;
    if (previous) {
      return previous.then(
        () => this.prompt(text, events),
        () => this.prompt(text, events),
      );
    }
    return this.prompt(text, events);
  }

  /** Sends session/cancel; the prompt then resolves with stopReason "cancelled". */
  cancel(): void {
    if (this.sessionId === undefined || this.exited) return;
    this.connection.notify("session/cancel", { sessionId: this.sessionId });
  }

  /** Counts one message from the engine; past a limit, closes the session. False when over. */
  private count(): boolean {
    if (this.overLimit !== undefined) return false;
    this.messages += 1;
    const now = Date.now();
    if (now - this.windowStart >= 1000) {
      this.windowStart = now;
      this.inWindow = 0;
    }
    this.inWindow += 1;
    const { maxMessages, maxPerSecond } = this.limits;
    if (maxMessages !== undefined && this.messages > maxMessages) {
      this.stopFor(`the engine sent more than ${maxMessages} messages`);
      return false;
    }
    if (maxPerSecond !== undefined && this.inWindow > maxPerSecond) {
      this.stopFor(`the engine sent more than ${maxPerSecond} messages in a second`);
      return false;
    }
    return true;
  }

  private stopFor(why: string): void {
    if (this.overLimit !== undefined) return;
    this.overLimit = why;
    this.connection.close();
  }

  close(): void {
    if (this.closing) return;
    this.closing = true;
    this.child.off("exit", this.exitHandler);
    this.connection.close();
  }

  private async request(method: string, params: unknown): Promise<unknown> {
    if (this.overLimit !== undefined) throw new Error(this.overLimit);
    if (this.exited) throw new Error("engine exited");
    try {
      return await this.connection.request(method, params);
    } catch (error) {
      if (this.overLimit !== undefined) throw new Error(this.overLimit);
      if (this.connection.closedBecause !== undefined) throw new Error(`the engine sent ${this.connection.closedBecause}`);
      if (this.exited || (!this.closing && error instanceof RpcError && error.code === -32001)) {
        throw new Error("engine exited");
      }
      throw error;
    }
  }
}
