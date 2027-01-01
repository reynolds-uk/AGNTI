// Reading what each tool prints while it answers. A reader is given one line at a time and says what it means:
// a piece of the answer, the end, a refusal, or that the tool tried to use a tool of its own, which stops the run.

import { readTook } from "../../../shared/src/ai-use.ts";
import type { Took } from "../../../shared/src/ai-use.ts";

export type ReaderName = "codex" | "claude" | "antigravity" | "opencode" | "goose" | "text";
export type StatusReader = "codex" | "claude" | "opencode" | "antigravity";

export type Heard =
  | { kind: "piece"; text: string }
  /** The whole answer so far, from a tool that repeats it. */
  | { kind: "whole"; text: string }
  | { kind: "done" }
  /** What it took since it last said so. */
  | { kind: "took"; took: Took }
  /** It looked something up through its own company. */
  | { kind: "searched"; tool?: string }
  | { kind: "failed"; words: string }
  /** It went wrong and the tool tries again by itself. Said only if it never gets there. */
  | { kind: "again"; words: string }
  /** When the plan opens again, in seconds, as the company told the program. It says so beside the words of the limit itself. */
  | { kind: "opens"; at: number }
  /** The plan is used up, and the company goes on for more money. */
  | { kind: "paid" }
  | { kind: "reached"; tool: string; /** It was not allowed to. */ refused?: true };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

const num = (v: unknown): number => (typeof v === "number" ? v : 0);
const took = (v: Took): Heard[] => { const t = readTook(v); return t === null ? [] : [{ kind: "took", took: t }]; };

function parse(line: string): Obj | null {
  const text = line.trim();
  if (!text.startsWith("{")) return null;
  try { return obj(JSON.parse(text)); } catch { return null; }
}

/** What a tool may do by itself while answering: think and plan. */
const QUIET_ITEMS = new Set(["agent_message", "reasoning", "todo_list", "error"]);

/**
 * How ChatGPT's newer tool looks something up: it calls its search from a few lines of JavaScript, run by `exec` in a place
 * with no files and no network, and `wait` waits for them. What those lines call is told as a step of its own, so a command
 * or a change to a file is still seen as one. These stand for a look-up and nothing else, and only where one was asked for.
 */
const LOOKS_UP = new Set(["exec", "wait", "webrun", "web.run", "web_search"]);

export type LineReader = ((line: string) => Heard[]) & { /** What it still held back when the program ended well. */ rest?: () => Heard[] };

function codex(): LineReader {
  let any = false;
  // What it says before it looks something up, such as "I'll check the maker's page", is not part of the answer. Each message
  // comes whole, so it waits here until what follows shows which it was.
  let held = "", aside = "";
  const say = (words: string): Heard[] => {
    if (words === "") return [];
    const text = (any ? "\n\n" : "") + words;
    any = true;
    return [{ kind: "piece", text }];
  };
  const out = (): Heard[] => { const words = held; held = ""; return say(words); };
  const read = (line: string): Heard[] => {
    const e = parse(line);
    if (!e) return [];
    const type = str(e.type);
    if (type === "turn.completed") {
      // What it read from its store is part of what it says it read.
      const u = obj(e.usage), again = Math.min(num(u.cached_input_tokens), num(u.input_tokens));
      const last = out();
      if (!any) last.push(...say(aside));
      return [...last, ...took({ in: num(u.input_tokens) - again, cached: again, out: num(u.output_tokens) }), { kind: "done" }];
    }
    if (type === "turn.failed") return [{ kind: "failed", words: str(obj(e.error).message) }];
    // A lone error line may be a retry that goes on to succeed; the end of the turn says which.
    if (type === "error" && str(e.message) !== "") return [{ kind: "again", words: str(e.message) }];
    if (!type.startsWith("item.")) return [];
    const item = obj(e.item);
    const what = str(item.type);
    const looked = (tool?: string): Heard[] => { if (held !== "") aside = held; held = ""; return [{ kind: "searched", ...(tool === undefined ? {} : { tool }) }]; };
    if (what === "web_search") return looked();
    // Which tool it was. The older lines name only the kind of step.
    const named = what === "tool_call" ? str(item.tool) : what === "function_call_output" ? str(item.name) : "";
    if (LOOKS_UP.has(named)) return looked(named);
    if (!QUIET_ITEMS.has(what)) return [...out(), { kind: "reached", tool: named || what || "unknown" }];
    if (type !== "item.completed" || what !== "agent_message" || str(item.text) === "") return [];
    const before = out();
    held = str(item.text);
    return before;
  };
  return Object.assign(read, { rest: (): Heard[] => { const last = out(); return any ? last : say(aside); } });
}

function claude(): LineReader {
  let streamed = false;
  return (line) => {
    const e = parse(line);
    if (!e) return [];
    const type = str(e.type);
    if (type === "rate_limit_event") {
      const info = obj(e.rate_limit_info), at = num(info.resetsAt), over = info.isUsingOverage === true;
      return [...(at > 0 && (over || str(info.status) === "rejected") ? [{ kind: "opens" as const, at }] : []), ...(over ? [{ kind: "paid" as const }] : [])];
    }
    if (type === "stream_event") {
      const inner = obj(e.event);
      const block = obj(inner.content_block);
      if (str(inner.type) === "content_block_start" && str(block.type).endsWith("tool_use")) {
        return [{ kind: "reached", tool: str(block.name) || "unknown" }];
      }
      const delta = obj(inner.delta);
      if (str(inner.type) === "content_block_delta" && str(delta.type) === "text_delta" && str(delta.text) !== "") {
        streamed = true;
        return [{ kind: "piece", text: str(delta.text) }];
      }
      return [];
    }
    if (type === "assistant") {
      const content = obj(e.message).content;
      for (const part of Array.isArray(content) ? content.map(obj) : []) {
        if (str(part.type).endsWith("tool_use")) return [{ kind: "reached", tool: str(part.name) || "unknown" }];
      }
      return [];
    }
    if (type !== "result") return [];
    const u = obj(e.usage), used = took({ in: num(u.input_tokens) + num(u.cache_creation_input_tokens), cached: num(u.cache_read_input_tokens), out: num(u.output_tokens) });
    if (e.is_error === true || str(e.subtype) !== "success") return [...used, { kind: "failed", words: str(e.result) || str(e.subtype) }];
    return streamed || str(e.result) === "" ? [...used, { kind: "done" }] : [...used, { kind: "piece", text: str(e.result) }, { kind: "done" }];
  };
}

function antigravity(): LineReader {
  let streamed = false;
  return (line) => {
    const e = parse(line);
    if (!e) return [];
    const event = str(e.event);
    const p = Object.keys(obj(e.payload)).length > 0 ? obj(e.payload) : Object.keys(obj(e[event])).length > 0 ? obj(e[event]) : e;
    if (event === "step_update") {
      const step = str(p.step_type);
      if (step === "tool") return [{ kind: "reached", tool: str(p.tool_name) || "unknown" }];
      if (step !== "agent_response" || str(p.text_delta) === "") return [];
      streamed = true;
      return [{ kind: "piece", text: str(p.text_delta) }];
    }
    if (event !== "result") return [];
    if (str(p.error) !== "") return [{ kind: "failed", words: str(p.error) }];
    if (/^(error|fail|cancel|interrupt|invalid)/i.test(str(p.status))) return [{ kind: "failed", words: str(p.status) }];
    return streamed || str(p.response) === "" ? [{ kind: "done" }] : [{ kind: "piece", text: str(p.response) }, { kind: "done" }];
  };
}

/** A tool that was tried and went wrong ends with an error too. Only one that was never let run says that a rule was in its way. */
const refusedIn = (state: Obj): boolean => str(state.status) === "error" && /this specific tool call|rejected permission/i.test(str(state.error));

function opencode(): LineReader {
  let any = false;
  return (line) => {
    const e = parse(line);
    if (!e) return [];
    const type = str(e.type);
    if (type === "error") {
      const err = obj(e.error);
      return [{ kind: "failed", words: str(obj(err.data).message) || str(err.message) || str(err.name) }];
    }
    if (type === "tool_use" || type === "tool") return [{ kind: "reached", tool: str(obj(e.part).tool) || "unknown", ...(refusedIn(obj(obj(e.part).state)) ? { refused: true as const } : {}) }];
    if (type === "step_finish" || str(obj(e.part).type) === "step-finish") {
      const t = obj(obj(e.part).tokens), store = obj(t.cache);
      return took({ in: num(t.input) + num(store.write), cached: num(store.read), out: num(t.output) + num(t.reasoning) });
    }
    if (type !== "text") return [];
    const words = str(obj(e.part).text);
    if (words === "") return [];
    const text = (any ? "\n\n" : "") + words;
    any = true;
    return [{ kind: "piece", text }];
  };
}

function goose(): LineReader {
  let last = "", any = false;
  return (line) => {
    const e = parse(line);
    if (!e) return [];
    const type = str(e.type);
    if (type === "error") return [{ kind: "failed", words: str(e.error) || str(e.message) }];
    if (type === "complete") return [{ kind: "done" }];
    const m = obj(e.message);
    if (type !== "message" || str(m.role) !== "assistant") return [];
    const out: Heard[] = [];
    // The pieces of one message come under one name; the next message begins on a line of its own.
    const id = str(m.id), begins = any && id !== last;
    for (const part of Array.isArray(m.content) ? m.content.map(obj) : []) {
      if (str(part.type) === "toolRequest") out.push({ kind: "reached", tool: str(obj(obj(part.toolCall).value).name) || "unknown" });
      else if (str(part.type) === "text" && str(part.text) !== "") {
        out.push({ kind: "piece", text: `${begins && !out.some((o) => o.kind === "piece") ? "\n\n" : ""}${str(part.text)}` });
        any = true; last = id;
      }
    }
    return out;
  };
}

/** Terminal colours and control characters, which are not words. */
export function plain(text: string): string {
  return text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\u001b[@-Z\\-_]/g, "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "");
}

export function lineReader(name: ReaderName): LineReader {
  switch (name) {
    case "codex": return codex();
    case "claude": return claude();
    case "antigravity": return antigravity();
    case "opencode": return opencode();
    case "goose": return goose();
    case "text": return (line) => [{ kind: "piece", text: `${plain(line)}\n` }];
  }
}

export interface SignedIn {
  signedIn: boolean | null;
  /** "plan": a subscription. "use": a key that is billed for each use. null: not said. */
  billed: "plan" | "use" | null;
  plan: string | null;
}

const UNKNOWN: SignedIn = { signedIn: null, billed: null, plan: null };

/** Whether the tool says it is signed in. Names, addresses and anything else it prints are dropped here. */
export function readStatus(name: StatusReader, output: string, ok: boolean): SignedIn {
  const text = plain(output);
  if (name === "codex") {
    if (/not logged in/i.test(text)) return { signedIn: false, billed: null, plan: null };
    if (!ok || !/logged in/i.test(text)) return UNKNOWN;
    return { signedIn: true, billed: /api key/i.test(text) ? "use" : "plan", plan: null };
  }
  // This one says it with how it ends. A version from before it could be asked says something else, and that is no answer.
  if (name === "antigravity") return ok ? { signedIn: true, billed: null, plan: null } : /not (signed|logged) in|signed out|no (saved )?credentials|authentication required/i.test(text) ? { signedIn: false, billed: null, plan: null } : UNKNOWN;
  // It names those signed in, of any company. Only that there are none is a plain answer.
  if (name === "opencode") return ok && /\bno (authenticated|credentials|integrations)|\b0 (credentials|integrations)/i.test(text) ? { signedIn: false, billed: null, plan: null } : UNKNOWN;
  const from = text.indexOf("{");
  if (from < 0) return UNKNOWN;
  let e: Obj;
  try { e = obj(JSON.parse(text.slice(from, text.lastIndexOf("}") + 1))); } catch { return UNKNOWN; }
  if (e.loggedIn === false) return { signedIn: false, billed: null, plan: null };
  if (e.loggedIn !== true) return UNKNOWN;
  const plan = str(e.subscriptionType);
  return { signedIn: true, billed: plan !== "" ? "plan" : /key|console/i.test(str(e.authMethod)) ? "use" : null, plan: /^[a-z0-9_ -]{1,24}$/i.test(plan) ? plan : null };
}

export type AskFailure = "trouble" | "signed-out" | "free-used" | "limit" | "too-much" | "model" | "used-a-tool" | "timeout" | "failed" | "empty" | "not-installed" | "busy" | "needs-model" | "not-understood";

/**
 * The tool's own words for what went wrong, fit to be shown to the owner: without an email address, the tail of a web
 * address, a password, a code, the name of the home folder or anything as long as a key. AGNTI's own reading of them can be wrong, and then these are all there is to go by.
 */
export function saidBy(words: string): string | null {
  const said = plain(words).replace(/\s+/g, " ").trim()
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, "(an email address)")
    .replace(/(https?:\/\/[^/\s"'),\]]+)[^\s"'),\]]*/g, "$1")
    .replace(/\b((?:pass(?:word|wd)?|token|secret|(?:api[ _-]?)?key|authorization|bearer)["']?\s{0,3}[:=]\s{0,3})["']?[^\s"',;]+/gi, "$1(left out)")
    .replace(/\bBearer\s+\S+/gi, "Bearer (left out)")
    .replace(/\b(?:sk|pk|rk|gh[opsur]|github_pat|glpat|xox[abps]|AIza|AKIA|hf|npm)[-_]?[A-Za-z0-9][A-Za-z0-9_-]{7,}/g, (m) => (/\d/.test(m) ? "(left out)" : m))
    // A code for signing in: two halves of capitals and numbers.
    .replace(/\b(?=[A-Z0-9-]*\d)[A-Z0-9]{4,5}-[A-Z0-9]{4,5}\b/g, "(a code)")
    .replace(/(\/(?:Users|home)\/)[^/\s"']+/g, "$1…")
    .replace(/[A-Za-z0-9_\-+/=]{24,}/g, "(left out)");
  return said === "" ? null : [...said].slice(0, 200).join("");
}

/** The name of what it reached for, fit to be shown and written down. */
export const toolName = (name: string): string => (/^[\w.:-]{1,60}$/.test(name) ? name : "something without a name");

/** What went wrong, from the tool's own words. */
export function failureOf(words: string): AskFailure {
  const w = words.toLowerCase();
  // Its program has changed how it is started. That is for AGNTI to mend, and nothing the owner did.
  if (/on the command line|flags? provided but not defined|(?:unknown|unrecognized|unexpected|invalid) (?:option|flag|argument|switch)|unexpected argument/.test(w)) return "not-understood";
  // Not signed in, this company lends its tool a little for nothing. That says nothing about a plan the owner pays for.
  if (/free usage|free (tier|allowance|messages)|freeusagelimit/.test(w)) return "free-used";
  if (/not (logged|signed) in|log ?in|sign ?in|authentication|unauthori[sz]ed|(?:incorrect|invalid) api key|\b401\b|expired|oauth/.test(w)) return "signed-out";
  if (/usage limit|rate.?limit|\b429\b|quota|limit reached|(?:hit|reached) your (?:[\w-]+ ){0,4}limit|out of (?:extra )?usage|too many requests|credit balance/.test(w)) return "limit";
  if (/model/.test(w) && /not (found|supported|available|exist)|unknown|invalid|does not exist|no access/.test(w)) return "model";
  // Over by itself, most times in minutes: its company is too busy, or the way there was cut.
  if (/overloaded|server-side issue|internal server error|service unavailable|bad gateway|(?:error|status|http)[^a-z0-9]{0,4}5\d\d\b|econnreset|etimedout|enotfound|connection (?:dropped|error|reset|closed)|stream disconnected|fetch failed/.test(w)) return "trouble";
  return "failed";
}
