// The companies behind the real programs, played by a small server here: no account, no model and no cost. Each program is as
// anybody installs it, and is sent to this server instead. What "the model" does next is written down in the test.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ToolSpec } from "../src/ai-door/tools.ts";

/** What the model does next. A file is named by its full name, and an edit puts `to` where `from` stands. */
export type Turn = { read: string } | { edit: string; from: string; to: string } | { say: string };
export interface Asked { /** The tools it is offered. */ tools: string[]; /** All that was sent. */ body: string; /** What its tools gave back so far. */ results: string[] }
interface Offer { name: string; keys: string[]; /** Its command is a list of words and not one line. */ listed: boolean }

/** The folder it works in, as the program tells its model. */
export const folderOf = (a: Asked): string => /(\/[^"\\\s<]*agnti-build-[^"\\\s<]*\/project)/.exec(a.body)?.[1] ?? "";

const list = (v: unknown): Record<string, any>[] => (Array.isArray(v) ? v.filter((x) => typeof x === "object" && x !== null) : []);
const words = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v ?? ""));
const offer = (name: unknown, schema: any): Offer => ({ name: String(name), keys: Object.keys(schema?.properties ?? {}), listed: JSON.stringify(schema?.properties?.command?.type ?? null).includes("array") });
const SHELL = /(?:^|__)(?:exec_command|shell_command|shell)$/;
const quoted = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`;

/** The call that does what is to be done, with the tools that this version of the program has, by the names it gives them. */
function call(turn: Exclude<Turn, { say: string }>, offers: Offer[]): { name: string; input: Record<string, unknown> } {
  const path = "read" in turn ? turn.read : turn.edit;
  const own = offers.find((o) => ("read" in turn ? /(?:^|__)read$/i : /(?:^|__)edit$/i).test(o.name));
  if (own !== undefined) {
    const key = (r: RegExp, or: string): string => own.keys.find((k) => r.test(k)) ?? or;
    return { name: own.name, input: "read" in turn ? { [key(/path/i, "path")]: path } : { [key(/path/i, "path")]: path, [key(/old|before/i, "old_string")]: turn.from, [key(/new|after/i, "new_string")]: turn.to } };
  }
  const shell = offers.find((o) => SHELL.test(o.name)), run = "read" in turn ? `cat ${quoted(path)}` : `sed -i.was ${quoted(`s/${turn.from}/${turn.to}/`)} ${quoted(path)} && rm ${quoted(`${path}.was`)}`;
  return { name: shell?.name ?? "exec", input: shell?.listed === true ? { command: ["/bin/sh", "-c", run] } : shell?.keys.includes("command") === true ? { command: run } : { cmd: run } };
}

/** `refuses`: the plan is used up until two hours from now, or nobody is signed in, each said as that company says it. */
export async function company(plays: (turn: number, asked: Asked) => Turn, refuses: "limit" | "sign-in" | null = null) {
  const seen: Asked[] = [];
  let n = 0;
  const events = (res: ServerResponse, all: (Record<string, unknown> | string)[], named = true): void => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(all.map((e) => `${named && typeof e !== "string" ? `event: ${String(e.type)}\n` : ""}data: ${typeof e === "string" ? e : JSON.stringify(e)}\n\n`).join(""));
  };
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; }).on("end", () => {
      const url = req.url ?? "", id = `x${++n}`, now = Math.floor(Date.now() / 1000);
      const plain = (status: number, v: unknown): void => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
      let o: Record<string, any> = {};
      try { o = JSON.parse(raw); } catch { /* nothing was sent with it */ }
      const step = (offers: Offer[], results: string[], tools: boolean): Turn => {
        const asked = { tools: offers.map((t) => t.name), body: raw, results };
        seen.push(asked);
        return tools ? plays(results.length, asked) : { say: "ok" };
      };

      if (refuses !== null && req.method === "POST" && /\/(?:messages|responses|chat\/completions)(?:\?|$)/.test(url)) {
        seen.push({ tools: [], body: raw, results: [] });
        const at = now + 7_200, messages = /messages/.test(url), say = refuses === "limit"
          ? messages ? { type: "error", error: { type: "rate_limit_error", message: "This request would exceed your account's rate limit. Please try again later." } } : { error: { type: "usage_limit_reached", message: "The usage limit has been reached", plan_type: "plus", resets_at: at } }
          : messages ? { type: "error", error: { type: "authentication_error", message: "OAuth token has expired." } } : { error: { type: "invalid_request_error", code: "invalid_api_key", message: "Incorrect API key provided." } };
        res.writeHead(refuses === "limit" ? 429 : 401, { "content-type": "application/json", "x-should-retry": "false", "retry-after": "7200", ...(messages && refuses === "limit" ? { "anthropic-ratelimit-unified-status": "rejected", "anthropic-ratelimit-unified-reset": String(at), "anthropic-ratelimit-unified-representative-claim": "five_hour" } : {}) });
        res.end(JSON.stringify(say));
        return;
      }
      if (req.method === "POST" && /\/messages(?:\?|$)/.test(url)) {
        const offers = list(o.tools).map((t) => offer(t.name, t.input_schema));
        const turn = step(offers, list(o.messages).flatMap((m) => list(m.content)).filter((p) => p.type === "tool_result").map((p) => words(p.content)), offers.length > 0);
        const used = "say" in turn ? null : call(turn, offers);
        events(res, [
          { type: "message_start", message: { id, type: "message", role: "assistant", model: o.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 900, output_tokens: 1 } } },
          { type: "content_block_start", index: 0, content_block: used === null ? { type: "text", text: "" } : { type: "tool_use", id: `toolu_${id}`, name: used.name, input: {} } },
          { type: "content_block_delta", index: 0, delta: used === null ? { type: "text_delta", text: (turn as { say: string }).say } : { type: "input_json_delta", partial_json: JSON.stringify(used.input) } },
          { type: "content_block_stop", index: 0 }, { type: "message_delta", delta: { stop_reason: used === null ? "end_turn" : "tool_use", stop_sequence: null }, usage: { output_tokens: 20 } }, { type: "message_stop" },
        ]);
      } else if (req.method === "POST" && /\/responses(?:\?|$)/.test(url)) {
        // Newer ones give some of their tools with the question itself, in groups.
        const deep = (l: Record<string, any>[]): Record<string, any>[] => l.flatMap((t) => (Array.isArray(t.tools) ? deep(list(t.tools)) : [t]));
        const offers = deep([...list(o.tools), ...list(o.input).filter((i) => i.type === "additional_tools")]).map((t) => offer(t.name ?? t.type, t.parameters));
        const works = offers.some((t) => SHELL.test(t.name) || t.name === "exec");
        const turn = step(offers, list(o.input).filter((i) => /_call_output$/.test(String(i.type))).map((i) => words(i.output)), works);
        const base = { id: `resp_${id}`, object: "response", created_at: now, model: o.model };
        let item: Record<string, unknown>;
        if ("say" in turn) item = { type: "message", id: `msg_${id}`, role: "assistant", status: "completed", content: [{ type: "output_text", text: turn.say, annotations: [] }] };
        else {
          const used = call(turn, offers);
          item = used.name === "exec" ? { type: "custom_tool_call", id: `ctc_${id}`, call_id: `call_${id}`, name: "exec", input: `text(await tools.exec_command(${JSON.stringify(used.input)}))` }
            : { type: "function_call", id: `fc_${id}`, call_id: `call_${id}`, name: used.name, arguments: JSON.stringify(used.input) };
        }
        events(res, [
          { type: "response.created", response: { ...base, status: "in_progress", output: [] } }, { type: "response.output_item.done", output_index: 0, item },
          { type: "response.completed", response: { ...base, status: "completed", output: [item], usage: { input_tokens: 900, input_tokens_details: { cached_tokens: 0 }, output_tokens: 20, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 920 } } },
        ]);
      } else if (req.method === "POST" && /\/chat\/completions/.test(url)) {
        const offers = list(o.tools).map((t) => offer(t.function?.name, t.function?.parameters));
        const turn = step(offers, list(o.messages).filter((m) => m.role === "tool").map((m) => words(m.content)), offers.length > 0);
        const part = (delta: object, end: string | null = null) => ({ id, object: "chat.completion.chunk", created: now, model: o.model, choices: [{ index: 0, delta, finish_reason: end }] });
        const used = "say" in turn ? null : call(turn, offers);
        events(res, [
          part({ role: "assistant", ...(used === null ? { content: (turn as { say: string }).say } : { tool_calls: [{ index: 0, id: `call_${id}`, type: "function", function: { name: used.name, arguments: JSON.stringify(used.input) } }] }) }),
          part({}, used === null ? "stop" : "tool_calls"), "[DONE]",
        ], false);
      } else if (/\/responses(?:\?|$)/.test(url)) plain(426, {});
      else if (/\/api\/show$/.test(url)) plain(200, { capabilities: ["completion", "tools"], model_info: { "general.architecture": "played", "played.context_length": 32_768 }, details: { family: "played" } });
      else if (/\/api\/tags$/.test(url)) plain(200, { models: [{ name: "played:1b", model: "played:1b", details: { family: "played" } }] });
      else if (/\/models(?:\?|$)/.test(url)) plain(200, { models: [], data: [] });
      else plain(200, {});
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return { port: (server.address() as { port: number }).port, at: `http://127.0.0.1:${(server.address() as { port: number }).port}`, seen, close: () => { server.closeAllConnections(); server.close(); } };
}

/**
 * The program as it is installed, sent to the company played here, with a sign-in of nobody's in `home`. What cannot be said there
 * is put before the words that AGNTI starts it with, and those stay as they are.
 */
export function sentTo(at: string, tool: ToolSpec, program: string, home: string, major: number | null): { program: string; model: string | null; end: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "agnti-real-start-")), start = join(dir, "start");
  const put = (path: string, v: unknown): void => { mkdirSync(dirname(join(home, path)), { recursive: true }); writeFileSync(join(home, path), JSON.stringify(v), { mode: 0o600 }); };
  let env = "", first = "", model: string | null = null;
  if (tool.here !== undefined) model = "played:1b";
  else if (tool.reader === "claude") {
    env = `ANTHROPIC_BASE_URL=${at} CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-nobody CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 CLAUDE_CODE_MAX_RETRIES=0`;
    model = "sonnet";
  } else if (tool.reader === "codex") {
    put(".codex/auth.json", { auth_mode: "apikey", OPENAI_API_KEY: "nobody" });
    first = `-c 'openai_base_url="${at}/v1"' -c check_for_update_on_startup=false`;
  } else {
    const id = tool.planOnly!.models.replace("/", ""), models = { played: { name: "Played" } };
    put(".config/opencode/opencode.json", (major ?? 1) >= 2
      ? { providers: { [id]: { name: "Played", package: "@opencode/ai/providers/openai-compatible", settings: { baseURL: `${at}/v1`, apiKey: "nobody" }, models } } }
      : { provider: { [id]: { npm: "@ai-sdk/openai-compatible", name: "Played", options: { baseURL: `${at}/v1`, apiKey: "nobody" }, models } }, small_model: `${id}/played` });
    model = `${id}/played`;
  }
  writeFileSync(start, `#!/bin/sh\n${env === "" ? "" : `export ${env}\n`}exec ${quoted(program)} ${first} "$@"\n`, { mode: 0o755 });
  return { program: start, model, end: () => rmSync(dir, { recursive: true, force: true }) };
}
