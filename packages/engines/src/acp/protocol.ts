// The Agent Client Protocol messages AGNTI uses. Types only, plus two small
// pure helpers for reading session updates. No other AGNTI files are imported.

// ---------- client -> agent ----------

export type ProtocolVersion = 1;

export interface ClientCapabilities {
  fs: {
    readTextFile: false;
    writeTextFile: false;
  };
  terminal: false;
}

export interface InitializeParams {
  protocolVersion: ProtocolVersion;
  clientCapabilities: ClientCapabilities;
}

export interface InitializeResult {
  protocolVersion: number;
  agentCapabilities?: object;
}

/**
 * What AGNTI sends to open a session. Both lists are always empty, and the types allow nothing else:
 * no MCP server is handed to the engine, and no extension of the engine's own is switched on.
 * `_meta.enabledExtensions` is Goose 1.63.0's name for the session's extensions: a list the client sends is
 * the whole session, so an empty one starts none, whatever the engine's own config or defaults say.
 * An engine that does not know the name ignores it (`_meta` is the protocol's place for such fields).
 */
export interface SessionNewParams {
  cwd: string;
  mcpServers: [];
  _meta: { enabledExtensions: [] };
}

export interface SessionNewResult {
  sessionId: string;
}

export type PromptContent = { type: "text"; text: string };

export interface SessionPromptParams {
  sessionId: string;
  prompt: PromptContent[];
}

export type StopReason =
  | "end_turn"
  | "max_tokens"
  | "max_turn_requests"
  | "refusal"
  | "cancelled";

export interface SessionPromptResult {
  stopReason: StopReason;
}

export interface SessionCancelParams {
  sessionId: string;
}

// ---------- session updates (agent -> client notification) ----------

export type ToolKind =
  | "read"
  | "edit"
  | "delete"
  | "move"
  | "search"
  | "execute"
  | "think"
  | "fetch"
  | "other";

export type ToolCallStatus = "pending" | "in_progress" | "completed" | "failed";

export type PlanEntryStatus = "pending" | "in_progress" | "completed";

export interface PlanEntry {
  content: string;
  status: PlanEntryStatus;
}

export interface AgentMessageChunkUpdate {
  sessionUpdate: "agent_message_chunk";
  content: { type: "text"; text: string };
}

export interface ToolCallUpdate {
  sessionUpdate: "tool_call";
  toolCallId: string;
  title: string;
  kind: ToolKind | string;
  status: ToolCallStatus | string;
}

export interface ToolCallProgressUpdate {
  sessionUpdate: "tool_call_update";
  toolCallId: string;
  status: ToolCallStatus | string;
  title?: string;
}

export interface PlanUpdate {
  sessionUpdate: "plan";
  entries: PlanEntry[];
}

export type SessionUpdate =
  | AgentMessageChunkUpdate
  | ToolCallUpdate
  | ToolCallProgressUpdate
  | PlanUpdate;

export interface SessionUpdateParams {
  sessionId: string;
  update: SessionUpdate;
}

// ---------- session/request_permission (agent -> client request) ----------

export type PermissionOptionKind =
  | "allow_once"
  | "allow_always"
  | "reject_once"
  | "reject_always";

export interface PermissionOption {
  optionId: string;
  name: string;
  kind: PermissionOptionKind;
}

export interface SessionRequestPermissionParams {
  sessionId: string;
  toolCall: {
    toolCallId: string;
    title: string;
    kind: ToolKind | string;
  };
  options: PermissionOption[];
}

export type PermissionOutcome =
  | { outcome: "selected"; optionId: string }
  | { outcome: "cancelled" };

export interface SessionRequestPermissionResult {
  outcome: PermissionOutcome;
}

// ---------- method names ----------

export type ClientRequestMethod = "initialize" | "session/new" | "session/prompt";
export type ClientNotificationMethod = "session/cancel";
export type AgentNotificationMethod = "session/update";
export type AgentRequestMethod = "session/request_permission";

// ---------- pure helpers ----------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A short line for the Work screen's "last step", or null when the update should not change it. */
export function stepLine(update: unknown): string | null {
  try {
    if (!isRecord(update)) return null;
    switch (update.sessionUpdate) {
      case "tool_call": {
        if (typeof update.title !== "string") return null;
        return update.title.trim().slice(0, 80);
      }
      case "tool_call_update": {
        if (update.status !== "failed") return null;
        const title = typeof update.title === "string" ? update.title.trim() : "";
        return title ? `Failed: ${title}` : "Failed: a step";
      }
      case "plan": {
        const entries = update.entries;
        if (!Array.isArray(entries) || entries.length === 0) return null;
        if (!entries.every(isRecord)) return null;
        const total = entries.length;
        const completed = entries.filter((entry) => entry.status === "completed").length;
        const step = Math.min(completed + 1, total);
        return `Step ${step} of ${total}`;
      }
      default:
        return null;
    }
  } catch {
    return null;
  }
}

/** Text pieces of the agent's answer, from agent_message_chunk updates only; null otherwise. */
export function answerText(update: unknown): string | null {
  try {
    if (!isRecord(update) || update.sessionUpdate !== "agent_message_chunk") return null;
    const content = update.content;
    if (!isRecord(content) || content.type !== "text" || typeof content.text !== "string") {
      return null;
    }
    return content.text;
  } catch {
    return null;
  }
}
