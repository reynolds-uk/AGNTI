// T88-01: the messages of the Model Context Protocol, for one read-only server with tools only.
// Pure: it is handed the request's headers and its parsed body, and gives back a status and a body.
//
// Two eras are served on the one address:
//  - revision 2026-07-28 (no handshake: every request carries its version in `_meta` and in headers);
//  - 2025-11-25, 2025-06-18 and 2025-03-26 (opened with `initialize`), with no session kept.
// Checked against the specification on the 27th of December 2026.

import type { RecordStore } from "../record/record.ts";
import { MCP_TOOLS, runTool, type McpOffers } from "./tools.ts";

export const MCP_MODERN = "2026-07-28";
export const MCP_LEGACY = ["2025-11-25", "2025-06-18", "2025-03-26"];
export const MCP_SUPPORTED = [MCP_MODERN, ...MCP_LEGACY];
export const MCP_SERVER_NAME = "AGNTI";
export const MCP_INSTRUCTIONS =
  "Read-only access to what the owner has kept in AGNTI: notes, facts, decisions and promises, by project. "
  + "Nothing can be changed here. Items the owner marked confidential are never offered.";

const VERSION_KEY = "io.modelcontextprotocol/protocolVersion";
const SERVER_INFO_KEY = "io.modelcontextprotocol/serverInfo";
const LIST_TTL_MS = 300_000;

export const MCP_ERRORS = {
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  headerMismatch: -32020,
  unsupportedVersion: -32022,
} as const;

export interface McpInput {
  /** Header names in lower case, as Node gives them. */
  headers: Record<string, string | string[] | undefined>;
  /** The parsed JSON body; `undefined` when it was not JSON. */
  body: unknown;
}

export interface McpContext {
  store: RecordStore;
  offers: McpOffers;
  /** The release name, or "dev". */
  version: string;
  /** Called once for each tool call that read the record. */
  onRead?: () => void;
}

export interface McpReply {
  status: number;
  /** A JSON-RPC message, or null for an answer with no body. */
  body: Record<string, unknown> | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const header = (h: McpInput["headers"], name: string): string | undefined => {
  const v = h[name];
  return typeof v === "string" ? v : undefined;
};
const idOf = (body: Obj): string | number | null =>
  typeof body.id === "string" || (typeof body.id === "number" && Number.isFinite(body.id)) ? body.id : null;

function fail(status: number, id: string | number | null, code: number, message: string, data?: unknown): McpReply {
  const error: Obj = { code, message };
  if (data !== undefined) error.data = data;
  return { status, body: { jsonrpc: "2.0", id, error } };
}

/** `Mcp-Name` may carry its value as `=?base64?…?=` when it is not plain ASCII. */
export function decodeHeaderValue(value: string): string | null {
  const m = /^=\?base64\?([A-Za-z0-9+/]*={0,2})\?=$/.exec(value);
  if (!m) return value;
  try {
    return Buffer.from(m[1], "base64").toString("utf8");
  } catch {
    return null;
  }
}

function toolsListed(): Obj[] {
  return MCP_TOOLS.map((tool) => ({ ...tool }));
}

function callTool(ctx: McpContext, params: Obj): { error: McpReply | null; result: Obj | null; name: string } {
  const name = typeof params.name === "string" ? params.name : "";
  const run = runTool(ctx.store, ctx.offers, params.name, params.arguments);
  if (run.kind === "unknown") {
    const shown = name.replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 60);
    return { error: fail(200, null, MCP_ERRORS.invalidParams, `Unknown tool: ${shown}`), result: null, name };
  }
  ctx.onRead?.();
  return {
    error: null,
    name,
    result: {
      content: [{ type: "text", text: run.text }],
      structuredContent: run.structured,
      isError: run.isError,
    },
  };
}

function modern(input: McpInput, ctx: McpContext, body: Obj, id: string | number | null, isRequest: boolean): McpReply {
  const method = body.method as string;
  const params = isObj(body.params) ? body.params : {};
  const meta = isObj(params._meta) ? params._meta : {};
  const inBody = meta[VERSION_KEY];
  const inHeader = header(input.headers, "mcp-protocol-version");
  const mismatch = (what: string) => fail(400, id, MCP_ERRORS.headerMismatch, `Header mismatch: ${what}`);

  if (inHeader === undefined) return mismatch("the MCP-Protocol-Version header is missing");
  if (typeof inBody !== "string") return mismatch(`_meta["${VERSION_KEY}"] is missing`);
  if (inBody !== inHeader) return mismatch("the MCP-Protocol-Version header does not match the version in the body");
  if (inBody !== MCP_MODERN) {
    return fail(400, id, MCP_ERRORS.unsupportedVersion, "Unsupported protocol version", {
      supported: MCP_SUPPORTED,
      requested: inBody.slice(0, 40),
    });
  }
  const methodHeader = header(input.headers, "mcp-method");
  if (methodHeader === undefined) return mismatch("the Mcp-Method header is missing");
  if (methodHeader !== method) return mismatch("the Mcp-Method header does not match the method in the body");
  if (method === "tools/call") {
    const nameHeader = header(input.headers, "mcp-name");
    if (nameHeader === undefined) return mismatch("the Mcp-Name header is missing");
    const decoded = decodeHeaderValue(nameHeader);
    if (decoded === null || decoded !== params.name) {
      return mismatch("the Mcp-Name header does not match the name in the body");
    }
  }
  if (!isRequest) return { status: 202, body: null };

  const serverMeta = { [SERVER_INFO_KEY]: { name: MCP_SERVER_NAME, version: ctx.version } };
  const done = (result: Obj): McpReply => ({
    status: 200,
    body: { jsonrpc: "2.0", id, result: { resultType: "complete", ...result, _meta: serverMeta } },
  });

  if (method === "server/discover") {
    return done({
      supportedVersions: MCP_SUPPORTED,
      capabilities: { tools: {} },
      instructions: MCP_INSTRUCTIONS,
      ttlMs: LIST_TTL_MS,
      cacheScope: "private",
    });
  }
  if (method === "tools/list") {
    return done({ tools: toolsListed(), ttlMs: LIST_TTL_MS, cacheScope: "private" });
  }
  if (method === "tools/call") {
    const called = callTool(ctx, params);
    if (called.error) return { status: called.error.status, body: { ...called.error.body, id } };
    return done(called.result as Obj);
  }
  return fail(404, id, MCP_ERRORS.methodNotFound, "Method not found");
}

function legacy(input: McpInput, ctx: McpContext, body: Obj, id: string | number | null, isRequest: boolean): McpReply {
  const method = body.method as string;
  const params = isObj(body.params) ? body.params : {};
  const inHeader = header(input.headers, "mcp-protocol-version");
  if (inHeader !== undefined && !MCP_LEGACY.includes(inHeader)) {
    return fail(400, id, MCP_ERRORS.unsupportedVersion, "Unsupported protocol version", {
      supported: MCP_SUPPORTED,
      requested: inHeader.slice(0, 40),
    });
  }
  if (!isRequest) return { status: 202, body: null };
  const done = (result: Obj): McpReply => ({ status: 200, body: { jsonrpc: "2.0", id, result } });

  if (method === "initialize") {
    const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
    return done({
      protocolVersion: MCP_LEGACY.includes(asked) ? asked : MCP_LEGACY[0],
      capabilities: { tools: {} },
      serverInfo: { name: MCP_SERVER_NAME, version: ctx.version },
      instructions: MCP_INSTRUCTIONS,
    });
  }
  if (method === "ping") return done({});
  if (method === "tools/list") return done({ tools: toolsListed() });
  if (method === "tools/call") {
    const called = callTool(ctx, params);
    if (called.error) return { status: called.error.status, body: { ...called.error.body, id } };
    return done(called.result as Obj);
  }
  return fail(200, id, MCP_ERRORS.methodNotFound, "Method not found");
}

/** Answers one message. Never throws for what a caller sent. */
export function handleMcp(input: McpInput, ctx: McpContext): McpReply {
  const body = input.body;
  if (Array.isArray(body)) {
    return fail(400, null, MCP_ERRORS.invalidRequest, "Send one message at a time, not a list");
  }
  if (!isObj(body) || body.jsonrpc !== "2.0" || typeof body.method !== "string" || body.method === "") {
    return fail(400, null, MCP_ERRORS.invalidRequest, "Send one JSON-RPC 2.0 message");
  }
  if ("id" in body && idOf(body) === null) {
    return fail(400, null, MCP_ERRORS.invalidRequest, "id must be a string or a number");
  }
  const isRequest = "id" in body;
  const id = idOf(body);
  const params = isObj(body.params) ? body.params : {};
  const meta = isObj(params._meta) ? params._meta : {};
  const era = body.method === "initialize"
    ? "legacy"
    : VERSION_KEY in meta || header(input.headers, "mcp-protocol-version") === MCP_MODERN || body.method === "server/discover"
      ? "modern"
      : "legacy";
  return era === "modern" ? modern(input, ctx, body, id, isRequest) : legacy(input, ctx, body, id, isRequest);
}
