// A key may use tools only if it was minted with `tools: true`. For every other key the gateway:
//   1. removes the request's tool fields before the request is priced, held for and forwarded;
//   2. refuses a conversation that already holds a tool call or a tool's answer;
//   3. removes any tool call from the model's reply, whole or streamed.
// What was removed is counted. Only the names of offered tools are kept, cleaned and cut short.

/** Every request field that offers tools or steers their use. The last three are not on the gateway's
 *  allowed list, so no key can send them; they are here so that a longer list could never let them through. */
export const TOOL_FIELDS = ["tools", "tool_choice", "parallel_tool_calls", "functions", "function_call"] as const;

const MAX_NAMES = 20;
const MAX_NAME_LENGTH = 64;
/** A field that is missing, null or an empty list holds nothing. */
const holds = (v: unknown) => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const MESSAGE_FIELDS = new Set(["tool_calls", "tool_call_id", "function_call", "tools", "functions"]);

/** Safe for a log: plain letters, digits and _ . : / - only, at most 64 characters, and never a gateway key. */
function logName(tool: unknown): string {
  const t = isObject(tool) ? tool : {};
  return logWord(isObject(t.function) ? t.function.name : t.name);
}

/** Any word a caller chose, made safe for a log or a refusal in the same way. */
export function logWord(name: unknown): string {
  if (typeof name !== "string" || name === "") return "(no name)";
  if (name.includes("agk_")) return "(hidden)";
  return name.slice(0, MAX_NAME_LENGTH).replace(/[^A-Za-z0-9_.:/-]/g, "?");
}

export interface DroppedOffer {
  /** Which fields were removed. */
  dropped: string[];
  /** How many tools they offered. A `tools` value that is not a list counts as one. */
  toolsDropped: number;
  /** The first 20 names, safe for a log. */
  toolNames: string[];
}

/** Removes every tool field from `body`, whatever its shape. Undefined when there was none. */
export function dropOffer(body: Record<string, unknown>): DroppedOffer | undefined {
  const dropped = TOOL_FIELDS.filter((f) => Object.hasOwn(body, f));
  if (dropped.length === 0) return undefined;
  const offered = !holds(body.tools) ? [] : Array.isArray(body.tools) ? body.tools : [body.tools];
  for (const f of dropped) delete body[f];
  return { dropped, toolsDropped: offered.length, toolNames: offered.slice(0, MAX_NAMES).map(logName) };
}

/** True when a message is a tool's answer, or holds a tool call or an offer of tools. */
export function usesTools(message: unknown): boolean {
  if (!isObject(message)) return false;
  const role = typeof message.role === "string" ? message.role.trim().toLowerCase() : "";
  // Some model servers match field names whatever their case, so Tool_Calls counts too.
  return role === "tool" || role === "function"
    || Object.keys(message).some((k) => MESSAGE_FIELDS.has(k.toLowerCase()) && holds(message[k]));
}

/** Removes tool calls from a reply, or from one streamed event, in place. True when anything changed.
 *  Each call is added to `seen` once, however many events it is spread over. */
export function dropToolCalls(reply: unknown, seen: Set<string>): boolean {
  if (!isObject(reply) || !Array.isArray(reply.choices)) return false;
  let changed = false;
  reply.choices.forEach((choice: unknown, at: number) => {
    if (!isObject(choice)) return;
    const n = Number.isInteger(choice.index) ? choice.index : at;
    for (const part of [choice.message, choice.delta]) {
      if (!isObject(part)) continue;
      if (holds(part.tool_calls)) {
        const calls: unknown[] = Array.isArray(part.tool_calls) ? part.tool_calls : [part.tool_calls];
        calls.forEach((c, i) => seen.add(`${n}:${isObject(c) && Number.isInteger(c.index) ? c.index : i}`));
        delete part.tool_calls;
        changed = true;
      }
      if (holds(part.function_call)) {
        seen.add(`${n}:function_call`);
        delete part.function_call;
        changed = true;
      }
    }
    // An engine told "stopped to call a tool" would wait for a call that is no longer there.
    if (choice.finish_reason === "tool_calls" || choice.finish_reason === "function_call") {
      choice.finish_reason = "stop";
      changed = true;
    }
  });
  return changed;
}
