// The company's real program, asked about a project's code as AGNTI asks it. Its company is played by a small server here, so
// there is no account, no model and no cost. AGNTI_REAL_PROGRAMS is a folder with the program in it; without it, nothing is tried.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { ServerResponse } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { build } from "../src/ai-door/build.ts";
import { readCode } from "../src/ai-door/read-code.ts";
import { findProgram } from "../src/ai-door/run.ts";
import { TOOLS } from "../src/ai-door/tools.ts";
import { SHOP, here, open, project } from "./ai-build-kit.ts";

const folder = process.env.AGNTI_REAL_PROGRAMS ?? "";
// The one that keeps to its files by the words it is started with, and is not behind a wall that was tried first.
const tool = TOOLS.find((t) => t.build?.wall === "ours" && t.systemInArgs)!;
const program = folder === "" ? null : findProgram(tool, [folder]);

interface Asked { tools: string[]; system: string; body: string; results: string[] }
type Turn = { use: string; input: Record<string, unknown> } | { say: string };

/** The company. `plays` says what its model does next, from how many results of tools it was given. */
async function company(plays: (turn: number, asked: Asked) => Turn) {
  const seen: Asked[] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; }).on("end", () => {
      if (!/\/messages(?:\?|$)/.test(req.url ?? "")) { res.writeHead(200, { "content-type": "application/json" }); res.end("{}"); return; }
      const o = JSON.parse(raw) as { model: string; tools?: { name: string }[]; system?: unknown; messages: { content: unknown }[] };
      const parts = o.messages.flatMap((m) => (Array.isArray(m.content) ? m.content as { type: string; content?: unknown }[] : []));
      const asked = { tools: (o.tools ?? []).map((t) => t.name), system: JSON.stringify(o.system ?? ""), body: raw, results: parts.filter((p) => p.type === "tool_result").map((p) => JSON.stringify(p.content)) };
      seen.push(asked);
      send(res, o.model, asked.tools.length === 0 ? { say: "ok" } : plays(asked.results.length, asked), seen.length);
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return { at: `http://127.0.0.1:${(server.address() as { port: number }).port}`, seen, close: () => { server.closeAllConnections(); server.close(); } };
}
function send(res: ServerResponse, model: string, turn: Turn, n: number): void {
  const block = "say" in turn ? { type: "text", text: "" } : { type: "tool_use", id: `toolu_${n}`, name: turn.use, input: {} };
  const delta = "say" in turn ? { type: "text_delta", text: turn.say } : { type: "input_json_delta", partial_json: JSON.stringify(turn.input) };
  const events = [
    { type: "message_start", message: { id: `msg_${n}`, type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 900, output_tokens: 1 } } },
    { type: "content_block_start", index: 0, content_block: block }, { type: "content_block_delta", index: 0, delta }, { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "say" in turn ? "end_turn" : "tool_use", stop_sequence: null }, usage: { output_tokens: 20 } }, { type: "message_stop" },
  ];
  res.writeHead(200, { "content-type": "text/event-stream" });
  res.end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
}

/** The program as it is installed, sent to the company played here, in a home folder of nobody's. */
function installed(at: string): { program: string; home: string; end: () => void } {
  const home = mkdtempSync(join(homedir(), ".agnti-real-"));
  const start = join(home, "start");
  writeFileSync(start, `#!/bin/sh\nexport ANTHROPIC_BASE_URL=${at} ANTHROPIC_AUTH_TOKEN=nobody CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 CLAUDE_CODE_MAX_RETRIES=0\nexec "${program}" "$@"\n`, { mode: 0o755 });
  return { program: start, home, end: () => rmSync(home, { recursive: true, force: true, maxRetries: 5 }) };
}
const skip = program === null ? "its program is not here" : false;

test("the real program looks in the files, is offered nothing to change them or run a command with, and answers", { skip }, async () => {
  const them = await company((turn, asked) => turn === 0 ? { use: "Read", input: { file_path: join(folderOf(asked), "price.js") } } : turn === 1 ? { use: "Read", input: { file_path: "/etc/hostname" } } : { say: "The price stands in `price.js:1`." });
  const it = installed(them.at), dir = here();
  let said = "", used = 0;
  try {
    const end = await readCode({
      tool, program: it.program, folders: ["/usr/bin", "/bin"], model: "sonnet", walls: open, system: "Answer from the code.", prompt: "Where is the price?", code: project(dir, { ...SHOP, "CLAUDE.md": "SECRET-RULES", ".claude/settings.json": "{}" }),
      onPiece: (t) => { said += t; }, onTool: () => { used++; }, signal: new AbortController().signal, env: { HOME: it.home, USER: "nobody" },
    });
    assert.deepEqual(end, { ok: true }, JSON.stringify(end));
    assert.equal(said, "The price stands in `price.js:1`.");
    assert.ok(used >= 2);
    const first = them.seen.find((a) => a.tools.length > 0)!;
    for (const never of ["Bash", "Edit", "Write", "NotebookEdit", "WebFetch", "WebSearch", "Task", "Agent"]) assert.ok(!first.tools.includes(never), `${never} is offered: ${first.tools.join(", ")}`);
    assert.ok(first.tools.includes("Read"));
    assert.match(first.system, /Answer from the code\./);
    assert.ok(first.body.includes("The files in the folder:\\nCLAUDE.md\\npackage.json"), "it is told what is there");
    assert.ok(!first.body.includes("SECRET-RULES"), "what the project tells AI tools is not taken for the owner's words");
    const last = them.seen.at(-1)!;
    assert.match(last.results[0]!, /module\.exports/);
    assert.match(last.results[1]!, /permission/, "and is given nothing from outside the folder");
  } finally { them.close(); it.end(); rmSync(dir, { recursive: true, force: true }); }
});

/** The folder it works in, as the program tells its model. */
const folderOf = (a: Asked): string => /(\/[^"\\\s]*agnti-build-[^"\\\s]*\/project)/.exec(a.body)?.[1] ?? "";

test("the real program changes a file as AGNTI asks it to, and the change comes back", { skip }, async () => {
  const them = await company((turn, asked) => turn === 0 ? { use: "Read", input: { file_path: join(folderOf(asked), "price.js") } }
    : turn === 1 ? { use: "Edit", input: { file_path: join(folderOf(asked), "price.js"), old_string: "=> n;", new_string: "=> n * 2;" } } : { say: "Every price is doubled." });
  const it = installed(them.at), dir = here();
  try {
    const end = await build({
      tool, program: it.program, folders: ["/usr/bin", "/bin"], model: "sonnet", walls: open, ask: "Double the price", earlier: null, code: project(dir, SHOP), start: [], checks: ["node test.js"],
      onStep: () => {}, onTool: () => {}, signal: new AbortController().signal, env: { HOME: it.home, USER: "nobody" },
    });
    assert.ok(end.ok, JSON.stringify(end));
    assert.deepEqual([end.done.files.map((f) => [f.path, f.text]), end.done.words, end.done.checks.map((c) => c.passed)], [[["price.js", "module.exports = (n) => n * 2;\n"]], "Every price is doubled.", [true]]);
  } finally { them.close(); it.end(); rmSync(dir, { recursive: true, force: true }); }
});
