import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { install } from "../src/ai-door/install.ts";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startDoor } from "../src/ai-door/door.ts";
import { failureOf, lineReader, readStatus, saidBy } from "../src/ai-door/readers.ts";
import type { ReaderName } from "../src/ai-door/readers.ts";
import { ask, noFileMarks, readSignInCode, readSignInPage, shortRun, toolEnv, toolInput, workingIn, clearLeftovers } from "../src/ai-door/run.ts";
import { TOOLS, extraTools, majorOf } from "../src/ai-door/tools.ts";
import type { ToolSpec } from "../src/ai-door/tools.ts";
import { callProof, doorProof, newNonce } from "../src/ai-door/proof.ts";

const here = (): string => mkdtempSync(join(tmpdir(), "agnti-door-"));
const heard = (name: ReaderName, lines: unknown[]) => { const read = lineReader(name); return lines.flatMap((l) => read(typeof l === "string" ? l : JSON.stringify(l))); };

test("each tool's lines: the pieces, the end, a failure, and reaching for a tool", () => {
  assert.deepEqual(heard("codex", ["not json", { type: "thread.started" }, { type: "item.completed", item: { type: "agent_message", text: "Hi" } }, { type: "turn.completed" }]), [{ kind: "piece", text: "Hi" }, { kind: "done" }]);
  assert.deepEqual(heard("codex", [{ type: "turn.failed", error: { message: "limit" } }]), [{ kind: "failed", words: "limit" }]);
  for (const type of ["command_execution", "file_change", "mcp_tool_call", "something_new"]) {
    assert.deepEqual(heard("codex", [{ type: "item.started", item: { type } }]), [{ kind: "reached", tool: type }], type);
  }
  const delta = (text: string) => ({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
  assert.deepEqual(heard("claude", [delta("Hi "), delta("there"), { type: "result", subtype: "success", is_error: false, result: "Hi there" }]), [{ kind: "piece", text: "Hi " }, { kind: "piece", text: "there" }, { kind: "done" }]);
  assert.equal(heard("claude", [{ type: "stream_event", event: { type: "content_block_start", content_block: { type: "tool_use", name: "Bash" } } }])[0].kind, "reached");
  assert.equal(heard("claude", [{ type: "result", subtype: "success", is_error: true, result: "Not logged in" }])[0].kind, "failed");
  assert.deepEqual(heard("antigravity", [{ event: "init" }, { event: "step_update", step_type: "agent_response", text_delta: "Hi" }, { event: "result", status: "success", response: "Hi" }]), [{ kind: "piece", text: "Hi" }, { kind: "done" }]);
  assert.equal(heard("antigravity", [{ event: "step_update", step_type: "tool", tool_name: "run_command" }])[0].kind, "reached");
  assert.equal(heard("opencode", [{ type: "tool_use", part: { tool: "bash" } }])[0].kind, "reached");
  assert.deepEqual(heard("text", ["\u001b[31mred\u001b[0m"]), [{ kind: "piece", text: "red\n" }]);
});

test("Google's program is given the question on its input and no switch that would take one, and may use none of its tools", () => {
  const google = TOOLS.find((t) => t.id === "google")!, words = google.ask({ model: "a-model", system: "", pictures: [] });
  assert.ok(!words.some((w) => /^(-p|--print|--prompt|-i|--prompt-interactive)$/.test(w)));
  assert.ok(words.includes("--no-server"));
  const rules = JSON.parse(words[words.indexOf("--settings") + 1]!) as { permissions: { deny: string[] } };
  for (const what of ["command", "unsandboxed", "read_file", "write_file", "read_url", "execute_url", "mcp"]) assert.ok(rules.permissions.deny.includes(`${what}(*)`), what);
  const said = JSON.parse(toolInput(google, "Be short.", "Hello @~/x")) as { event: string; message: { content: string } };
  assert.equal(said.event, "user");
  assert.match(said.message.content, /^Answer in words[^]*Be short\.\n\nHello @\u2060~\/x$/);
});

test("whether a tool is signed in, with no name or address carried along", () => {
  assert.deepEqual(readStatus("codex", "Logged in using ChatGPT\n", true), { signedIn: true, billed: "plan", plan: null });
  assert.deepEqual(readStatus("codex", "Logged in using an API key - sk-***", true), { signedIn: true, billed: "use", plan: null });
  assert.equal(readStatus("codex", "Not logged in", false).signedIn, false);
  assert.equal(readStatus("codex", "segmentation fault", false).signedIn, null);
  const claude = readStatus("claude", JSON.stringify({ loggedIn: true, authMethod: "claude.ai", email: "someone", subscriptionType: "max" }), true);
  assert.deepEqual(claude, { signedIn: true, billed: "plan", plan: "max" });
  assert.equal(readStatus("claude", "{ broken", true).signedIn, null);
});

test("what went wrong is told from the words, which stay behind", () => {
  assert.equal(failureOf("Error: Not logged in. Please run login"), "signed-out");
  assert.equal(failureOf("You've hit your usage limit"), "limit");
  assert.equal(failureOf("The model gpt-x does not exist"), "model");
  assert.equal(failureOf("boom"), "failed");
  // As the companies' programs say it today, for each kind of window.
  for (const w of ["You've hit your 5-hour limit · resets 12:09am (UTC)", "You've hit your weekly limit · resets Jan 4, 5pm (Europe/London)", "You've reached your Fable limit for this week.", "You're out of extra usage · resets 3pm"]) assert.equal(failureOf(w), "limit", w);
  assert.equal(failureOf("The model hit the end of its reply limit"), "failed");
  for (const w of ["API Error: 529 Overloaded. This is a server-side issue, usually temporary", "API Error: Connection dropped (ECONNRESET). Check your network", "unexpected status 503 Service Unavailable"]) assert.equal(failureOf(w), "trouble", w);
  assert.equal(failureOf("the file has 512 lines and could not be read"), "failed");
  // Said by a program that has changed how it is started. Google's did, and it read the next switch as the question.
  assert.equal(failureOf("Attach the prompt to the flag (-p='your prompt') and move --sandbox elsewhere on the command line."), "not-understood");
  assert.equal(failureOf("flags provided but not defined: -bogus"), "not-understood");
  assert.equal(failureOf("error: unexpected argument '--x' found"), "not-understood");
  // OpenCode's own words when nobody is signed in to it. They say nothing about a plan the owner pays for.
  assert.equal(failureOf("Free usage exceeded, subscribe to Go"), "free-used");
  assert.equal(failureOf("FreeUsageLimitError: Rate limit exceeded. Please try again later."), "free-used");
  assert.equal(saidBy("\u001b[31mYou've hit your limit\u001b[0m, me@example.com.\n See https://example.com/a/b?c=d id sk-abcdefghijklmnopqrstuvwxyz"),
    "You've hit your limit, (an email address) See https://example.com id (left out)");
  // As ChatGPT's own program says it.
  assert.equal(saidBy("You've hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/codex/settings/usage to purchase more credits or try again at 7:11 PM."),
    "You've hit your usage limit. Upgrade to Pro (https://chatgpt.com), visit https://chatgpt.com to purchase more credits or try again at 7:11 PM.");
  // Fault: only what was as long as a key was left out, and people put such lines into public reports.
  for (const [said, shown] of [["bad key sk-abc123DEF456 given", "bad key (left out) given"], ["password=hunter2 refused", "password=(left out) refused"], ['{"api_key": "k9", "a": 1}', '{"api_key": (left out)", "a": 1}'], ["enter WXYZ-12345 now", "enter (a code) now"], [`ENOENT ${["", "Users", "sam"].join("/")}/.codex/auth.json`, `ENOENT ${["", "Users", "…"].join("/")}/.codex/auth.json`], ["the token limit was reached", "the token limit was reached"], ["model GPT-5 and task-manager", "model GPT-5 and task-manager"]] as const) assert.equal(saidBy(said), shown);
  assert.equal(saidBy(" \n "), null);
});

test("a sign-in code is shown only with an address of the company's own", () => {
  const text = (url: string) => `\u001b[1mOpen\u001b[0m ${url}\n  ABCD-12345\n`;
  assert.deepEqual(readSignInCode(text("https://auth.example.com/device"), ["auth.example.com"]), { url: "https://auth.example.com/device", code: "ABCD-12345" });
  for (const url of ["https://auth.example.com.evil.example/device", "https://auth.example.com@evil.example/", "http://auth.example.com/device", "https://auth.example.com:8443/device"]) {
    assert.equal(readSignInCode(text(url), ["auth.example.com"]), null, url);
  }
});

test("a tool is given no key from the door's own environment", () => {
  const env = toolEnv(TOOLS[1], ["/bin"], "/tmp/x", { HOME: "/h", USER: "u", ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "b", AGNTI_AI_DOOR_TOKEN_PATH: "c", NODE_OPTIONS: "d" });
  assert.deepEqual(Object.keys(env).filter((k) => /KEY|TOKEN|NODE_OPTIONS/.test(k)), []);
  assert.equal(env.HOME, "/h");
});

test("the question and the system words that hold it are never in a known tool's command", () => {
  for (const tool of TOOLS) {
    const words = tool.ask({ model: "m", system: "SYSTEM", pictures: [] });
    assert.equal(words.some((w) => w.includes("PROMPT")), false);
    assert.equal(words.includes("SYSTEM"), tool.systemInArgs, tool.id);
  }
});

const script = (dir: string, name: string, body: string): ToolSpec => {
  const path = join(dir, name);
  writeFileSync(path, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return { ...TOOLS[0], id: name, bins: [path], ask: () => [], reader: "codex", status: null };
};
const run = (dir: string, tool: ToolSpec, over: Partial<Parameters<typeof ask>[0]> = {}) => {
  const got: string[] = [];
  return ask({ tool, program: tool.bins[0], folders: ["/usr/bin", "/bin"], model: null, system: "S", prompt: "P", onPiece: (t) => got.push(t), ...over }).then((r) => ({ r, text: got.join("") }));
};

test("a run is stopped with everything it started: when told to, when it goes quiet, when it reaches for a tool", async () => {
  const dir = here();
  try {
    // Each starts a second program that would write a file a moment later, if it were left alive.
    const late = (n: string) => `(sleep 1; touch ${dir}/late-${n}) &\n`;
    const reached = await run(dir, script(dir, "reaches", `${late("a")}echo '{"type":"item.started","item":{"type":"command_execution"}}'; sleep 20`));
    assert.deepEqual(reached.r, { ok: false, why: "used-a-tool", said: "command_execution" });
    const quiet = await run(dir, script(dir, "quiet", `${late("b")}sleep 20`), { quietMs: 200 });
    assert.deepEqual(quiet.r, { ok: false, why: "timeout" });
    const control = new AbortController();
    setTimeout(() => control.abort(), 200);
    const told = await run(dir, script(dir, "told", `${late("c")}sleep 20`), { signal: control.signal });
    assert.deepEqual(told.r, { ok: false, why: "stopped" });
    await new Promise((ok) => setTimeout(ok, 1500));
    assert.deepEqual(readdirSync(dir).filter((f) => f.startsWith("late-")), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a run works in an empty folder that is gone afterwards, and says nothing when nothing came", async () => {
  const dir = here();
  try {
    const { r } = await run(dir, script(dir, "where", `pwd > ${dir}/pwd; ls -A | wc -l > ${dir}/count; cat > ${dir}/given; echo '{"type":"turn.completed"}'`));
    assert.deepEqual(r, { ok: false, why: "empty" });
    assert.equal(readFileSync(join(dir, "count"), "utf8").trim(), "0");
    assert.equal(existsSync(readFileSync(join(dir, "pwd"), "utf8").trim()), false);
    assert.equal(readFileSync(join(dir, "given"), "utf8"), "S\n\nP");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const words = "made-up-words-that-open-the-door-in-tests";
/** One call, made as AGNTI makes it. */
async function call(port: number, method: string, path: string, body = "", over: { secret?: string; headers?: Record<string, string>; challenge?: string } = {}) {
  const at = `http://127.0.0.1:${port}`;
  const asked = newNonce();
  const hello = await (await fetch(`${at}/v1/hello/${asked}`, { headers: { "X-AGNTI": "1" } })).json() as { challenge: string; proof: string };
  assert.equal(hello.proof, doorProof(words, asked, hello.challenge));
  const challenge = over.challenge ?? hello.challenge;
  const headers = { "X-AGNTI-Challenge": challenge, "X-AGNTI-Proof": callProof(over.secret ?? words, challenge, method, path, body), ...over.headers };
  return { challenge, res: await fetch(`${at}${path}`, { method, headers, ...(body === "" ? {} : { body }) }) };
}

test("the door answers nobody who does not hold its password, no call twice, and no web page at all", async () => {
  const door = await startDoor({ token: words, tools: [], folders: [] });
  try {
    const good = await call(door.port, "GET", "/v1/tools");
    assert.equal(good.res.status, 200);
    assert.equal((await call(door.port, "GET", "/v1/tools", "", { challenge: good.challenge })).res.status, 401, "a call heard once cannot be made again");
    assert.equal((await call(door.port, "GET", "/v1/tools", "", { secret: "y".repeat(40) })).res.status, 401);
    assert.equal((await fetch(`http://127.0.0.1:${door.port}/v1/tools`)).status, 401);
    assert.equal((await call(door.port, "GET", "/v1/tools", "", { headers: { Origin: "https://a.example" } })).res.status, 403);
    assert.equal((await call(door.port, "POST", "/v1/ask", JSON.stringify({ tool: "/bin/sh", prompt: "x", system: "" }))).res.status, 404);
    assert.throws(() => startDoor({ token: "short", tools: [], folders: [] }));
  } finally { await door.close(); }
});

test("a file named after an @ is not opened by a tool, and an email address is left whole", () => {
  for (const text of ["see @/etc/passwd", "@~/x", "(@../x)", '@"/a b"', "me@/etc/passwd", "@name"]) assert.match(noFileMarks(text), /@\u2060/, text);
  assert.equal(noFileMarks("write to me@example.com"), "write to me@example.com");
  assert.equal(TOOLS.find((t) => t.bins[0] === "claude")!.env.CLAUDE_CODE_DISABLE_ATTACHMENTS, "1");
});

test("a helper that leaves its group is stopped too, and one that holds the pipe keeps nobody waiting", async () => {
  const dir = here();
  try {
    writeFileSync(join(dir, "away.mjs"), `import { spawn } from "node:child_process"; const c = spawn("sh", ["-c", "echo $$ > ${dir}/pid; sleep 30"], { detached: true, stdio: ["ignore", "inherit", "inherit"] }); c.unref();`);
    const tool = script(dir, "leaves", `"${process.execPath}" ${dir}/away.mjs\nsleep 2\necho '{"type":"item.started","item":{"type":"command_execution"}}'; sleep 30`);
    assert.deepEqual((await run(dir, tool)).r, { ok: false, why: "used-a-tool", said: "command_execution" });
    const pid = Number(readFileSync(join(dir, "pid"), "utf8"));
    const alive = (): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
    for (let i = 0; i < 50 && alive(); i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.equal(alive(), false);
    const holds = script(dir, "holds", `sleep 5 &\necho '{"type":"item.completed","item":{"type":"agent_message","text":"Hi"}}'`);
    assert.deepEqual(await run(dir, holds), { r: { ok: true }, text: "Hi" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a helper that a short command leaves behind is stopped as well, and closing stops a short command", async () => {
  const dir = here();
  const alive = (file: string): boolean => { try { process.kill(Number(readFileSync(join(dir, file), "utf8")), 0); return true; } catch { return false; } };
  const gone = async (file: string): Promise<void> => { for (let i = 0; i < 50 && alive(file); i++) await new Promise((ok) => setTimeout(ok, 100)); assert.equal(alive(file), false); };
  try {
    writeFileSync(join(dir, "away.mjs"), `import { spawn } from "node:child_process"; const c = spawn("sh", ["-c", "echo $$ > ${dir}/left; sleep 30"], { detached: true, stdio: "ignore" }); c.unref(); setTimeout(() => {}, 300);`);
    const tool = script(dir, "status", `"${process.execPath}" ${dir}/away.mjs; echo ok`);
    assert.equal((await shortRun(tool, tool.bins[0]!, [], ["/usr/bin", "/bin"])).output.trim(), "ok");
    await gone("left");
    const slow = script(dir, "slow", `echo $$ > ${dir}/slow.pid; sleep 30`);
    const control = new AbortController();
    const waiting = shortRun(slow, slow.bins[0]!, [], ["/usr/bin", "/bin"], { signal: control.signal });
    while (!alive("slow.pid")) await new Promise((ok) => setTimeout(ok, 50));
    control.abort();
    assert.equal((await waiting).ok, false);
    await gone("slow.pid");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a web page cannot use up the door's challenges", async () => {
  const dir = here();
  const d = await startDoor({ token: "w".repeat(40), tools: [], folders: [dir] });
  try { assert.notEqual((await fetch(`http://127.0.0.1:${d.port}/v1/hello/${"A".repeat(32)}`)).status, 200); } finally { await d.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("a helper whose environment nobody can see is found by the folder it works in", async () => {
  const dir = here();
  try {
    // As on a Mac, where the system's own programs show their environment to nobody: this helper has none to show.
    writeFileSync(join(dir, "away.mjs"), `import { spawn } from "node:child_process"; const c = spawn("sh", ["-c", "echo $$ > ${dir}/pid; exec sleep 30"], { detached: true, stdio: "ignore", env: { PATH: process.env.PATH } }); c.unref();`);
    const tool = script(dir, "hides", `"${process.execPath}" ${dir}/away.mjs\nwhile [ ! -s ${dir}/pid ]; do sleep 0.1; done\necho '{"type":"item.started","item":{"type":"command_execution"}}'; sleep 30`);
    assert.deepEqual((await run(dir, tool)).r, { ok: false, why: "used-a-tool", said: "command_execution" });
    const pid = Number(readFileSync(join(dir, "pid"), "utf8"));
    const alive = (): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
    for (let i = 0; i < 50 && alive(); i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.equal(alive(), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("only programs that work in the run's own folder are picked out", () => {
  const listed = "p501\nfcwd\nn/private/var/x/run-1\np502\nfcwd\nn/private/var/x/run-1/deep\np503\nfcwd\nn/private/var/x/run-10\np504\nfcwd\nn/\np1\nfcwd\nn/private/var/x/run-1\n";
  assert.deepEqual(workingIn("/private/var/x/run-1", listed), [501, 502]);
});

test("a tool that cannot be started is one failed question, and the door goes on", async () => {
  const dir = here();
  const bad: ToolSpec = { ...TOOLS[0], id: "bad", bins: [dir] };
  try {
    const { r } = await run(dir, bad, { program: "a\0b" });
    assert.deepEqual(r, { ok: false, why: "failed" });
    assert.deepEqual((await run(dir, bad, { program: join(dir, "none") })).r.ok, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a sign-in that is asked for twice runs once, and is stopped with the door", async () => {
  const dir = here();
  const tool = { ...script(dir, "signs", `echo x >> ${dir}/started; echo $$ > ${dir}/pid; sleep 1; echo "https://auth.example.com/device ABCD-12345"; sleep 30`), signIn: { how: "code" as const, argv: [], hosts: ["auth.example.com"] } };
  const door = await startDoor({ token: words, tools: [tool], folders: ["/usr/bin", "/bin"] });
  try {
    const both = await Promise.all([1, 2].map(() => call(door.port, "POST", "/v1/tools/signs/sign-in")));
    for (const { res } of both) assert.deepEqual(await res.json(), { url: "https://auth.example.com/device", code: "ABCD-12345" });
    assert.equal(readFileSync(join(dir, "started"), "utf8"), "x\n");
  } finally {
    await door.close();
    const pid = Number(readFileSync(join(dir, "pid"), "utf8"));
    let gone = false;
    for (let i = 0; i < 50 && !gone; i++) { try { process.kill(pid, 0); await new Promise((ok) => setTimeout(ok, 100)); } catch { gone = true; } }
    assert.equal(gone, true);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a tools file others can change is refused, and a wrong entry is left out", () => {
  const dir = here();
  try {
    const file = join(dir, "tools.json");
    const good = { id: "my-ai", name: "My AI", program: "/opt/my-ai", words: ["ask"] };
    writeFileSync(file, JSON.stringify([good, { ...good, id: "claude" }, { ...good, id: "rel", program: "my-ai" }, 7]), { mode: 0o600 });
    const read = extraTools(file);
    assert.deepEqual(read.tools.map((t) => [t.id, t.bins, t.ask({ model: null, system: "" })]), [["my-ai", ["/opt/my-ai"], ["ask"]]]);
    assert.equal(read.problems.length, 3);
    chmodSync(file, 0o666);
    assert.equal(extraTools(file).tools.length, 0);
    assert.deepEqual(extraTools(join(dir, "none")), { tools: [], problems: [] });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a tool put on the computer is seen at the next look, and the list says where to get it", async () => {
  const dir = here();
  const door = await startDoor({ token: words, tools: [{ ...TOOLS[0], status: null }], folders: [dir] });
  const first = async () => ((await (await call(door.port, "GET", "/v1/tools")).res.json()) as { tools: { installed: boolean; page: string }[] }).tools[0];
  try {
    const before = await first();
    assert.equal(before.installed, false);
    assert.equal(before.page, TOOLS[0].page);
    script(dir, TOOLS[0].bins[0], "exit 0");
    assert.equal((await first()).installed, true);
    assert.ok(TOOLS.every((t) => new URL(t.page!).protocol === "https:"));
  } finally { await door.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("a picture is handed to a tool the way its company takes one, and to no tool that takes none", async () => {
  const dir = here();
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const say = `cat > ${dir}/given; for a in "$@"; do echo "$a" >> ${dir}/args; done; case "$2" in --image=*) cp "\${2#--image=}" ${dir}/copy;; esac; echo '{"type":"item.completed","item":{"type":"agent_message","text":"Hi"}}'; echo '{"type":"turn.completed"}'`;
  const files = { ...script(dir, "files", say), ask: TOOLS[0].ask };
  const picture = { type: "image/png" as const, data: png };
  try {
    assert.deepEqual(await run(dir, files, { pictures: [picture] }), { r: { ok: true }, text: "Hi" });
    assert.equal(readFileSync(join(dir, "copy")).toString("base64"), png);
    const path = /--image=(.*)/.exec(readFileSync(join(dir, "args"), "utf8"))![1]!;
    assert.equal(existsSync(path), false, "it goes with the folder");
    assert.equal(readFileSync(join(dir, "args"), "utf8").trim().split("\n").at(-1), "-", "the question still comes on its input");

    const claude = TOOLS.find((t) => t.pictures === "input")!;
    const line = JSON.parse(toolInput(claude, "S", "P", [picture])) as { message: { content: { type: string; source?: { data: string } }[] } };
    assert.deepEqual(line.message.content.map((c) => c.type), ["text", "image"]);
    assert.equal(line.message.content[1]!.source!.data, png);
    assert.ok(claude.ask({ model: null, system: "S", pictures: ["x"] }).join(" ").includes("--input-format stream-json"));
    assert.ok(!claude.ask({ model: null, system: "S", pictures: [] }).includes("--input-format"));

    const door = await startDoor({ token: words, tools: [{ ...files, id: "none", pictures: null }, files], folders: [dir] });
    const asked = (tool: string, pictures: unknown) => call(door.port, "POST", "/v1/ask", JSON.stringify({ tool, prompt: "x", system: "", pictures }));
    try {
      assert.equal((await asked("none", [picture])).res.status, 409);
      assert.equal((await asked("files", [{ type: "image/svg+xml", data: "AAAA" }])).res.status, 400);
      assert.equal((await asked("files", Array(7).fill(picture))).res.status, 400);
      assert.equal((await asked("files", [picture])).res.status, 200);
    } finally { await door.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("what a killed door left behind is cleared by the next one, and nobody else's is touched", async () => {
  const root = mkdtempSync(join(tmpdir(), "agnti-left-"));
  const dead = spawn("true");
  await new Promise((done) => dead.on("close", done));
  const made = (name: string): string => { const at = join(root, name); mkdirSync(at); writeFileSync(join(at, "picture-1.png"), "x"); return at; };
  try {
    const left = made(`agnti-ask-${dead.pid}-abc`);
    const [mine, others, old] = [made(`agnti-ask-${process.pid}-abc`), made(`agnti-ask-${process.ppid}-abc`), made("agnti-ask-abc")];
    const stray = spawn("sleep", ["60"], { cwd: left, detached: true, stdio: "ignore" });
    const over = new Promise((done) => stray.on("close", done));
    assert.equal(clearLeftovers(root), 1);
    await over;
    assert.deepEqual([left, mine, others, old].map((p) => existsSync(p)), [false, true, true, true]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("a failure is told from the reason the tool gives, not from a number in what else it prints, and its words come along", async () => {
  const dir = here();
  try {
    const tool = script(dir, "noisy", `echo 'took 429 ms' >&2; echo '{"type":"turn.failed","error":{"message":"The moon is in the way"}}'`);
    const { r } = await run(dir, { ...tool, reader: "codex" });
    assert.deepEqual(r, { ok: false, why: "failed", said: "The moon is in the way" });
    const plain = script(dir, "limit", `echo 'took 401 ms' >&2; echo '{"type":"turn.failed","error":{"message":"You have hit your usage limit. Try again at 3:36 PM."}}'`);
    assert.deepEqual((await run(dir, { ...plain, reader: "codex" })).r, { ok: false, why: "limit", said: "You have hit your usage limit. Try again at 3:36 PM." });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a tool that would turn to a free model is asked nothing until it is signed in and a model of the plan is chosen", async () => {
  const dir = here();
  const tool: ToolSpec = {
    ...script(dir, "free", `case "$1" in auth) cat ${dir}/list;; models) cat ${dir}/models;; *) echo asked >> ${dir}/asked; echo '{"type":"text","part":{"text":"Hi"}}';; esac`),
    ask: () => ["run"], reader: "opencode", status: { argv: ["auth", "list"], reader: "opencode" }, planOnly: { models: "go/", list: ["models"] },
  };
  const door = await startDoor({ token: words, tools: [tool], folders: ["/usr/bin", "/bin"] });
  const put = (list: string, models: string): void => { writeFileSync(join(dir, "list"), list); writeFileSync(join(dir, "models"), models); };
  const asks = async (model: string | null) => (await call(door.port, "POST", "/v1/ask", JSON.stringify({ tool: "free", prompt: "x", system: "", model }))).res.text();
  try {
    put("No authenticated integrations\n", "free/one\n");
    assert.match(await asks("free/one"), /signed-out/);
    // Signed in to something else, it still has no model of the plan.
    put("Another\n", "free/one\n");
    assert.match(await asks(null), /signed-out/);
    assert.equal(existsSync(join(dir, "asked")), false);
    // The next press after a sign-in is not held up by what was known before.
    put("Its own\n", "free/one\n\u001b[1mgo/kimi\u001b[0m\ngo/glm\n");
    for (const model of [null, "free/one", "go/other"]) assert.match(await asks(model), /needs-model/);
    assert.equal(existsSync(join(dir, "asked")), false);
    assert.match(await asks("go/kimi"), /"piece":"Hi"/);
    const [seen] = (await (await call(door.port, "GET", "/v1/tools")).res.json() as { tools: { signedIn: boolean; needsModel: boolean; models: string[] }[] }).tools;
    assert.deepEqual([seen!.signedIn, seen!.needsModel, seen!.models], [true, true, ["go/kimi", "go/glm"]]);
  } finally { await door.close(); rmSync(dir, { recursive: true, force: true }); }
  assert.ok(TOOLS.find((t) => t.reader === "opencode")!.planOnly);
});

test("only the tool that can look at the web is told to, and only when it is asked", () => {
  const args = (id: string, web?: boolean): string => TOOLS.find((t) => t.id === id)!.ask({ model: null, system: "s", pictures: [], ...(web === undefined ? {} : { web }) }).join(" ");
  assert.match(args("chatgpt"), /-c web_search="disabled"/);
  assert.match(args("chatgpt", true), /-c web_search="live"/);
  for (const t of TOOLS.filter((t) => t.web !== true)) assert.equal(args(t.id, true), args(t.id), t.id);
});

test("what each tool says it took is read, and one that takes too much is stopped before it is done", async () => {
  const took = (name: ReaderName, line: unknown) => heard(name, [line]).filter((h) => h.kind === "took").map((h) => h.took);
  assert.deepEqual(took("codex", { type: "turn.completed", usage: { input_tokens: 900, cached_input_tokens: 600, output_tokens: 40 } }), [{ in: 300, cached: 600, out: 40 }]);
  assert.deepEqual(took("claude", { type: "result", subtype: "success", result: "x", usage: { input_tokens: 10, cache_creation_input_tokens: 90, cache_read_input_tokens: 500, output_tokens: 7 } }), [{ in: 100, cached: 500, out: 7 }]);
  assert.deepEqual(took("opencode", { type: "step_finish", part: { type: "step-finish", tokens: { input: 20, output: 5, reasoning: 3, cache: { read: 100, write: 10 } } } }), [{ in: 30, cached: 100, out: 8 }]);
  for (const usage of [undefined, null, 7, { input_tokens: "9" }, { input_tokens: -4 }]) assert.deepEqual(took("codex", { type: "turn.completed", usage }), []);
  const dir = here();
  try {
    const step = JSON.stringify({ type: "step_finish", part: { type: "step-finish", tokens: { input: 600, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } } });
    const eager = { ...script(dir, "eager", `echo '${step}'; echo '${step}'; sleep 20`), reader: "opencode" as const };
    let told = 0;
    assert.deepEqual((await run(dir, eager, { most: 1000, onTook: (t) => { told += t.in; } })).r, { ok: false, why: "too-much" });
    assert.equal(told, 1200);
    // One that says it only when it has finished keeps what it made.
    const late = script(dir, "late", `echo '{"type":"item.completed","item":{"type":"agent_message","text":"Made."}}'; echo '{"type":"turn.completed","usage":{"input_tokens":5000}}'`);
    assert.deepEqual(await run(dir, late, { most: 1000 }), { r: { ok: true }, text: "Made." });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the company's page is shown once its whole address is there, and never one of somebody else's", () => {
  const hosts = ["claude.com"];
  assert.equal(readSignInPage("visit: https://claude.com/cai/oauth?code=true&state=ab", hosts), null);
  assert.equal(readSignInPage("visit: https://claude.com/cai/oauth?code=true&state=abc\nPaste code here if prompted > ", hosts), "https://claude.com/cai/oauth?code=true&state=abc");
  assert.equal(readSignInPage("\u001b]8;;https://claude.com/a?x=1\u001b\\https://claude.com/a?x=1\u001b]8;;\u001b\\ \n", hosts), "https://claude.com/a?x=1");
  assert.equal(readSignInPage("https://claude.com.evil.example/a \nhttps://claude.com@evil.example/ \nhttp://claude.com/a \n", hosts), null);
});

const pasting = (dir: string, id: string, then: string): ToolSpec => ({
  ...script(dir, id, `echo "Opening browser to sign in"; echo "If it did not open, visit: https://login.example.com/go?state=1"; printf "Paste code here if prompted > "; read code; ${then}`),
  signIn: { how: "paste", argv: [], hosts: ["login.example.com"], env: { NO_BROWSER: "1" }, command: `${id} login` },
});

test("a code from the company's page is handed to the tool that waits for it, once", async () => {
  const dir = here();
  const tool = pasting(dir, "pastes", `echo "$NO_BROWSER $code" > ${dir}/got; test "$code" = "good#state-1" || { echo "Invalid code. Ask for a new one."; exit 1; }; echo "Login successful"`);
  const door = await startDoor({ token: words, tools: [tool], folders: ["/usr/bin", "/bin"] });
  const at = "/v1/tools/pastes/sign-in";
  try {
    assert.equal((await call(door.port, "PUT", at, JSON.stringify({ code: "good#state-1" }))).res.status, 409, "nothing waits for it yet");
    const page = { url: "https://login.example.com/go?state=1", code: null };
    assert.deepEqual(await (await call(door.port, "POST", at)).res.json(), page);
    for (const code of ["", "two words", "a\nb", 7]) assert.equal((await call(door.port, "PUT", at, JSON.stringify({ code }))).res.status, 400);
    const wrong = await call(door.port, "PUT", at, JSON.stringify({ code: "stale-code" }));
    assert.equal(wrong.res.status, 502);
    assert.deepEqual(await wrong.res.json(), { error: "it did not take the code", said: "Invalid code. Ask for a new one." });
    assert.equal((await call(door.port, "PUT", at, JSON.stringify({ code: "good#state-1" }))).res.status, 409, "that sign-in is spent");
    assert.deepEqual(await (await call(door.port, "POST", at)).res.json(), page);
    assert.equal((await call(door.port, "PUT", at, JSON.stringify({ code: " good#state-1 " }))).res.status, 200);
    assert.equal(readFileSync(join(dir, "got"), "utf8"), "1 good#state-1\n");
  } finally { await door.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("the key of a plan goes to its own tool and nowhere else, and one that opens nothing is not kept", async () => {
  const dir = here(), keys = join(dir, "keys");
  const keyed: ToolSpec = {
    ...script(dir, "keyed", `[ "$1" = models ] && { case "$PLAN_KEY" in good-*) echo go/one;; *) echo free/one;; esac; exit 0; }; cat > /dev/null; echo "with $PLAN_KEY"`),
    reader: "text", ask: () => ["ask"], planOnly: { models: "go/", list: ["models"] }, signIn: { how: "key", env: "PLAN_KEY", page: "https://keys.example.com", command: "keyed login", first: "Turn it off." },
  };
  const other: ToolSpec = { ...script(dir, "other", "cat > /dev/null; echo \"has ${PLAN_KEY:-none}\""), reader: "text", ask: () => [] };
  const said: string[] = [];
  const door = await startDoor({ token: words, tools: [keyed, other], folders: ["/usr/bin", "/bin"], keys, log: (l) => said.push(l) });
  const at = "/v1/tools/keyed/sign-in";
  const asks = async (tool: string, model: string | null) => (await call(door.port, "POST", "/v1/ask", JSON.stringify({ tool, model, system: "s", prompt: "p" }))).res.text();
  const seen = async () => ((await (await call(door.port, "GET", "/v1/tools")).res.json()) as { tools: { signedIn: boolean; signsOut: boolean; signIn: unknown }[] }).tools[0]!;
  try {
    assert.deepEqual((await seen()).signIn, { how: "key", page: "https://keys.example.com", command: "keyed login", first: "Turn it off." });
    assert.equal((await call(door.port, "PUT", at, JSON.stringify({ key: "short" }))).res.status, 400);
    assert.equal((await call(door.port, "PUT", at, JSON.stringify({ key: "wrong-key-000" }))).res.status, 502);
    assert.equal(existsSync(join(keys, "keyed")), false);
    assert.equal((await call(door.port, "PUT", at, JSON.stringify({ key: "good-key-111" }))).res.status, 200);
    assert.equal(statSync(join(keys, "keyed")).mode & 0o777, 0o600);
    assert.equal(statSync(keys).mode & 0o777, 0o700);
    assert.deepEqual([(await seen()).signedIn, (await seen()).signsOut], [true, true]);
    assert.match(await asks("keyed", "go/one"), /with good-key-111/);
    assert.match(await asks("other", null), /has none/);
    assert.equal((await call(door.port, "PUT", at, JSON.stringify({ key: "wrong-key-222" }))).res.status, 502);
    assert.match(readFileSync(join(keys, "keyed"), "utf8"), /good-key-111/, "the one that worked is kept");
    assert.equal((await call(door.port, "POST", "/v1/tools/keyed/sign-out")).res.status, 200);
    assert.equal(existsSync(join(keys, "keyed")), false);
    assert.doesNotMatch(said.join("\n"), /good-key|wrong-key/);
  } finally { await door.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("a tool is put on the computer by its company's installer, fetched whole before it is run", async () => {
  const dir = here(), bin = join(dir, "bin");
  mkdirSync(bin);
  const from = (text: string) => (_: string, to: string) => { writeFileSync(join(dir, "page"), text); return ["/bin/cp", join(dir, "page"), to]; };
  const tool: ToolSpec = { ...TOOLS[0]!, id: "new", bins: ["new"], install: { from: "https://get.example.com/i.sh", with: ["/bin/sh"], env: { QUIETLY: "1" } } };
  const never = new AbortController().signal;
  try {
    assert.equal(await install(tool, [bin, "/usr/bin", "/bin"], never, from(`printf '#!/bin/sh\\n' > ${bin}/new; chmod +x ${bin}/new; echo "$QUIETLY" > ${dir}/env`)), null);
    assert.equal(readFileSync(join(dir, "env"), "utf8"), "1\n");
    rmSync(join(bin, "new"));
    assert.match(await install(tool, [bin, "/usr/bin", "/bin"], never, from("echo No room on the disk; exit 1")) ?? "", /not there\. It said: No room on the disk/);
    assert.match(await install(tool, [bin, "/usr/bin", "/bin"], never, () => ["/bin/false"]) ?? "", /could not be fetched/);
    assert.match(await install(tool, [bin, "/usr/bin", "/bin"], never, () => ["/bin/true"]) ?? "", /could not be fetched/, "nothing is not an installer");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the app sees that an installer is running, and then what came of it", async () => {
  const dir = here();
  let finish: (wrong: string | null) => void = () => {};
  let runs = 0;
  const tool: ToolSpec = { ...TOOLS[0]!, id: "new", bins: ["new"], status: null };
  const door = await startDoor({ token: words, tools: [tool], folders: [dir], installs: () => { runs += 1; return new Promise((ok) => { finish = ok; }); } });
  const first = async () => ((await (await call(door.port, "GET", "/v1/tools")).res.json()) as { tools: { installed: boolean; installing: boolean; installWrong: string | null; installer: string }[] }).tools[0]!;
  try {
    assert.equal((await first()).installer, TOOLS[0]!.install!.from);
    for (const _ of [1, 2]) assert.equal((await call(door.port, "POST", "/v1/tools/new/install")).res.status, 202);
    assert.deepEqual([(await first()).installing, runs], [true, 1]);
    finish("it went wrong");
    await new Promise((ok) => setTimeout(ok, 20));
    assert.deepEqual([(await first()).installing, (await first()).installWrong], [false, "it went wrong"]);
  } finally { await door.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("a look-up that is called from a few lines of code counts as one only where it was asked for, and what else it reached for is named", async () => {
  const dir = here();
  const step = (item: object): string => `echo '${JSON.stringify({ type: "item.started", item })}'\n`;
  const said = `echo '{"type":"item.completed","item":{"type":"agent_message","text":"Found."}}'\necho '{"type":"turn.completed","usage":{}}'`;
  const steps = step({ type: "tool_call", tool: "exec" }) + step({ type: "web_search", query: "q" }) + step({ type: "tool_call", tool: "wait" }) + step({ type: "function_call_output", name: "webrun" });
  try {
    const looks = script(dir, "looks", steps + said);
    assert.deepEqual(await run(dir, looks, { web: true }), { r: { ok: true }, text: "Found." });
    assert.deepEqual((await run(dir, looks)).r, { ok: false, why: "used-a-tool", said: "exec" }, "nobody asked for the web");
    for (const [item, said] of [[{ type: "command_execution", command: "ls" }, "command_execution"], [{ type: "tool_call", tool: "view_image" }, "view_image"], [{ type: "tool_call", tool: "exec_command" }, "exec_command"], [{ type: "tool_call", tool: "rm -rf 'x'".replace(/'/g, "") }, "something without a name"], [{}, "unknown"]] as const) {
      const r = await run(dir, script(dir, "more", step({ type: "tool_call", tool: "exec" }) + step(item) + "sleep 5"), { web: true });
      assert.deepEqual(r.r, { ok: false, why: "used-a-tool", said });
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the list shows a tool that was signed in at once, and asks it again behind that", async (t) => {
  const dir = here();
  const tool: ToolSpec = { ...script(dir, "slow", `echo x >> ${dir}/starts; cat ${dir}/says >&2`), status: { argv: ["login", "status"], reader: "codex" } };
  const door = await startDoor({ token: words, tools: [tool], folders: ["/usr/bin", "/bin"] });
  const starts = (): number => readFileSync(join(dir, "starts"), "utf8").trim().split("\n").length;
  const list = async (): Promise<boolean | null> => (await (await call(door.port, "GET", "/v1/tools")).res.json() as { tools: { signedIn: boolean | null }[] }).tools[0]!.signedIn;
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  try {
    writeFileSync(join(dir, "says"), "Logged in using ChatGPT\n");
    assert.equal(await list(), true);
    const first = starts();
    writeFileSync(join(dir, "says"), "Not logged in\n");
    now += 60_000;
    assert.equal(await list(), true, "what was known is shown while it is asked");
    for (let i = 0; i < 500 && starts() === first; i++) await new Promise((ok) => setTimeout(ok, 10));
    assert.ok(starts() > first, "it was asked again");
    let said: boolean | null = true;
    for (let i = 0; i < 500 && said === true; i++) { said = await list(); await new Promise((ok) => setTimeout(ok, 10)); }
    assert.equal(said, false);
    // One that is signed out is always asked: a sign-in shows at once.
    writeFileSync(join(dir, "says"), "Logged in using ChatGPT\n");
    now += 60_000;
    assert.equal(await list(), true);
  } finally { await door.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("ChatGPT's program is given only the switches that a real one took: one it does not know, and it answers nothing", () => {
  // Seen on the 30th of December 2026: one switch too many, and every question was refused. Add one here only after a real program took it.
  const chatgpt = TOOLS.find((t) => t.id === "chatgpt")!, taken = new Set(["shell_tool", "unified_exec", "apps", "remote_plugin", "hooks", "multi_agent"]);
  const all = [chatgpt.ask({ model: null, system: "", pictures: [], web: true }), chatgpt.ask({ model: null, system: "", pictures: [] }), chatgpt.build!.words({ model: null } as never)].flat();
  for (const w of all) { const name = /^features\.([a-z_]+)=/.exec(w)?.[1]; if (name !== undefined) assert.ok(taken.has(name), name); }
});

test("a switch that a newer program has dropped is left out, when AGNTI can do without it, and only then", async () => {
  const dir = here();
  const tool = (mayLack: string[]): ToolSpec => ({ ...script(dir, "strict", `echo "$@" >> ${dir}/asked\ncase "$*" in *features.hooks*) echo 'Error: unknown configuration field \`features.hooks\` for -c/--config.' >&2; exit 1;; esac\ncat > /dev/null\necho '{"type":"item.completed","item":{"type":"agent_message","text":"Hi"}}'; echo '{"type":"turn.completed","usage":{}}'`), ask: () => ["exec", "-c", "features.shell_tool=false", "-c", "features.hooks=false", "-c", "approval=x"], mayLack });
  const asked = async (of: ToolSpec): Promise<string[]> => {
    const door = await startDoor({ token: words, tools: [of], folders: ["/usr/bin", "/bin"] });
    const say = async (): Promise<string> => (await call(door.port, "POST", "/v1/ask", JSON.stringify({ tool: "strict", prompt: "x", system: "", model: null }))).res.text();
    try { return [await say(), await say()]; } finally { await door.close(); }
  };
  try {
    const [first, second] = await asked(tool(["hooks"]));
    assert.match(first!, /"piece":"Hi"/); assert.match(second!, /"piece":"Hi"/);
    assert.deepEqual(readFileSync(join(dir, "asked"), "utf8").trim().split("\n"), ["exec -c features.shell_tool=false -c features.hooks=false -c approval=x", ...Array(2).fill("exec -c features.shell_tool=false -c approval=x")]);
    const [refused] = await asked(tool([]));
    assert.match(refused!, /"error":"failed"/); assert.doesNotMatch(refused!, /piece/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  for (const t of TOOLS) for (const kept of ["shell_tool", "unified_exec", "apps"]) assert.ok(!(t.mayLack ?? []).includes(kept), `${t.id} is never started without ${kept}`);
});

test("Google's program answers in lines with what they hold under their own name, as its page says", () => {
  assert.deepEqual(heard("antigravity", [{ event: "init", init: {} }, { event: "step_update", step_update: { step_type: "agent_response", text_delta: "Hi" } }, { event: "result", result: { status: "SUCCESS", response: "Hi" } }]), [{ kind: "piece", text: "Hi" }, { kind: "done" }]);
  assert.equal(heard("antigravity", [{ event: "step_update", step_update: { step_type: "tool", tool_name: "run_command" } }])[0]!.kind, "reached");
  assert.equal(heard("antigravity", [{ event: "result", result: { status: "INTERRUPTED" } }])[0]!.kind, "failed");
  assert.equal(readStatus("antigravity", "authentication required", false).signedIn, false);
});

test("what ChatGPT says before it looks something up is not in the answer, unless it is all there is", () => {
  const says = (text: string) => ({ type: "item.completed", item: { type: "agent_message", text } }), looks = { type: "item.started", item: { type: "tool_call", tool: "exec" } }, end = { type: "turn.completed", usage: {} };
  const text = (events: object[]): string => heard("codex", events).flatMap((h) => (h.kind === "piece" ? [h.text] : [])).join("");
  assert.equal(text([says("I'll check the page."), looks, says("It is 26."), end]), "It is 26.");
  assert.equal(text([says("One."), says("Two."), end]), "One.\n\nTwo.");
  assert.equal(text([says("I'll check."), looks, end]), "I'll check.");
  assert.equal(text([says("First, the files."), { type: "item.started", item: { type: "command_execution" } }, says("Done."), end]), "First, the files.\n\nDone.");
});

test("a tool that works through a server it leaves running is given one of its own, by its version, for everything it is started for", async () => {
  assert.deepEqual([majorOf("opencode v2.7.0"), majorOf("1.18.0\n"), majorOf("codex-cli 0.180.0"), majorOf("no number")], [2, 1, 0, null]);
  for (const [version, own] of [["opencode v2.7.0", true], ["1.18.0", false], ["who knows", true]] as const) {
    const dir = here(), started = join(dir, "started");
    const token = "t".repeat(40);
    writeFileSync(join(dir, "opencode"), `#!/bin/sh\necho "$*" >> ${started}\ncase "$1" in\n--version) echo "${version}";;\nauth) echo "one integration";;\nmodels) echo opencode-go/a;;\nrun) cat >/dev/null; echo '{"type":"text","part":{"text":"ready"}}';;\nesac\n`, { mode: 0o755 });
    const door = await startDoor({ token, tools: TOOLS.filter((t) => t.id === "opencode"), folders: [dir, "/usr/bin", "/bin"], keys: join(dir, "keys") });
    try {
      const call = async (method: string, path: string, body?: unknown): Promise<string> => {
        const nonce = newNonce(), url = `http://127.0.0.1:${door.port}`;
        const { challenge } = await (await fetch(`${url}/v1/hello/${nonce}`, { headers: { "X-AGNTI": "1" } })).json() as { challenge: string };
        const text = body === undefined ? "" : JSON.stringify(body);
        return (await fetch(`${url}${path}`, { method, headers: { "X-AGNTI-Challenge": challenge, "X-AGNTI-Proof": callProof(token, challenge, method, path, text) }, ...(text === "" ? {} : { body: text }) })).text();
      };
      assert.match(await call("POST", "/v1/ask", { tool: "opencode", model: "opencode-go/a", system: "s", prompt: "p" }), /ready/);
      const lines = readFileSync(started, "utf8").trim().split("\n");
      assert.equal(lines.filter((l) => l === "--version").length, 1, "its version is asked once");
      for (const l of lines.filter((x) => x !== "--version")) assert.equal(l.endsWith(" --standalone"), own, `${version}: ${l}`);
      assert.ok(lines.some((l) => l.startsWith("run ")));
    } finally { await door.close(); rmSync(dir, { recursive: true, force: true }); }
  }
});

test("the moment a plan opens is taken from what its company told the program, and nothing goes on that is charged beside the plan", async () => {
  const event = (info: object) => ({ type: "rate_limit_event", rate_limit_info: info });
  assert.deepEqual(heard("claude", [event({ status: "allowed", resetsAt: 1798762190, isUsingOverage: false })]), [], "how a plan stands is no news");
  assert.deepEqual(heard("claude", [event({ status: "rejected", resetsAt: 1798762190, isUsingOverage: false })]), [{ kind: "opens", at: 1798762190 }]);
  assert.deepEqual(heard("claude", [event({ status: "allowed", resetsAt: 1798762190, isUsingOverage: true })]), [{ kind: "opens", at: 1798762190 }, { kind: "paid" }]);
  const dir = here(), tool = TOOLS.find((t) => t.reader === "claude")!;
  const says = async (lines: unknown[]): Promise<{ end: unknown; said: string }> => {
    const program = join(dir, "tool");
    writeFileSync(program, `#!${process.execPath}\nprocess.stdin.resume().on("end", () => { for (const l of ${JSON.stringify(lines)}) console.log(JSON.stringify(l)); });\n`, { mode: 0o755 });
    let said = "";
    const end = await ask({ tool, program, folders: ["/usr/bin", "/bin"], model: null, system: "s", prompt: "p", onPiece: (t) => { said += t; } });
    return { end, said };
  };
  try {
    const over = { type: "result", subtype: "success", is_error: true, result: "Something that names no limit" };
    assert.deepEqual((await says([event({ status: "rejected", resetsAt: 1798762190 }), over])).end, { ok: false, why: "limit", said: "Something that names no limit (again at 2027-01-01T00:09:50.000Z)" });
    const piece = { type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Hi" } } };
    const paid = await says([event({ status: "allowed", resetsAt: 1798762190, isUsingOverage: true }), piece, { type: "result", subtype: "success", result: "Hi" }]);
    assert.deepEqual([(paid.end as { why: string }).why, paid.said], ["limit", ""]);
    assert.match((paid.end as { said: string }).said, /charged beside it, so AGNTI stopped \(again at 2027-01-01T00:09:50\.000Z\)$/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("one that runs commands by the names it also looks things up with may do so on a project, and nowhere else", async () => {
  const dir = here(), tool = TOOLS.find((t) => t.reader === "codex")!, used: string[] = [];
  const program = join(dir, "tool"), step = (name: string) => ({ type: "item.started", item: { type: "tool_call", tool: name } });
  const go = async (lines: unknown[], build: boolean, totalMs?: number, stays = false) => {
    writeFileSync(program, `#!${process.execPath}\nprocess.stdin.resume().on("end", () => { for (const l of ${JSON.stringify(lines)}) console.log(JSON.stringify(l)); ${stays ? "setInterval(() => {}, 1000);" : ""} });\n`, { mode: 0o755 });
    return ask({ tool, program, folders: ["/usr/bin", "/bin"], model: null, system: "s", prompt: "p", onPiece: () => {}, ...(totalMs === undefined ? {} : { totalMs }), ...(build ? { build: { root: dir, project: dir, closer: [], onTool: (t: string) => { used.push(t); } } } : {}) } as Parameters<typeof ask>[0]);
  };
  const end = [{ type: "item.completed", item: { type: "agent_message", text: "Done." } }, { type: "turn.completed", usage: {} }];
  try {
    assert.deepEqual([await go([step("exec"), step("wait"), ...end], true), used], [{ ok: true }, ["exec", "wait"]]);
    for (const [name, build] of [["exec", false], ["web.run", true], ["web_search", true]] as const) assert.equal((await go([step(name), ...end], build) as { why: string }).why, "used-a-tool", name);
    const tried = (words: string) => go([{ type: "error", message: words }], false, 700, true);
    assert.equal((await tried("Reconnecting... 2/5 (unexpected status 401 Unauthorized)") as { why: string }).why, "signed-out", "it says why it never got there");
    assert.equal((await tried("Reconnecting... 2/5 (something)") as { why: string }).why, "timeout");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
