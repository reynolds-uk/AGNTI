import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const agentPath = fileURLToPath(new URL("./fake-agent.mjs", import.meta.url));

function startAgent() {
  const child = spawn("node", [agentPath], { stdio: ["pipe", "pipe", "inherit"] });
  const received: any[] = [];
  const waiters: Array<{
    resolve: (message: any) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];
  let exitInfo: { code: number | null; signal: NodeJS.Signals | null } | null = null;
  let resolveExit: (info: { code: number | null; signal: NodeJS.Signals | null }) => void;
  const exitPromise = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    resolveExit = resolve;
  });
  child.on("exit", (code, signal) => {
    exitInfo = { code, signal };
    resolveExit(exitInfo);
  });

  createInterface({ input: child.stdout }).on("line", (line) => {
    const message = JSON.parse(line);
    const waiter = waiters.shift();
    if (waiter) {
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    } else {
      received.push(message);
    }
  });

  const next = (timeoutMs = 5000): Promise<any> => {
    if (received.length > 0) return Promise.resolve(received.shift());
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = waiters.findIndex((w) => w.timer === timer);
        if (index >= 0) waiters.splice(index, 1);
        reject(new Error("timed out waiting for a line from the fake agent"));
      }, timeoutMs);
      waiters.push({ resolve, reject, timer });
    });
  };

  const send = (message: unknown) => {
    child.stdin.write(JSON.stringify(message) + "\n");
  };

  const stop = () => {
    child.stdin.end();
    child.kill();
  };

  return {
    child,
    received,
    send,
    next,
    stop,
    exit: () => (exitInfo ? Promise.resolve(exitInfo) : exitPromise),
  };
}

test("initialize returns the protocol version and capabilities", async (t) => {
  const agent = startAgent();
  t.after(() => agent.stop());

  agent.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: 1, clientCapabilities: {} } });
  const reply = await agent.next();
  assert.equal(reply.id, 1);
  assert.deepEqual(reply.result, { protocolVersion: 1, agentCapabilities: {} });
});

test("session/new returns a session id", async (t) => {
  const agent = startAgent();
  t.after(() => agent.stop());

  agent.send({ jsonrpc: "2.0", id: 2, method: "session/new", params: { cwd: "/", mcpServers: [] } });
  const reply = await agent.next();
  assert.equal(reply.id, 2);
  assert.deepEqual(reply.result, { sessionId: "fake-1" });
});

test("a plain prompt is echoed then ends the turn", async (t) => {
  const agent = startAgent();
  t.after(() => agent.stop());

  agent.send({
    jsonrpc: "2.0",
    id: 3,
    method: "session/prompt",
    params: { sessionId: "fake-1", prompt: [{ type: "text", text: "hello there" }] },
  });
  const first = await agent.next();
  assert.equal(first.method, "session/update");
  assert.equal(first.params.update.sessionUpdate, "agent_message_chunk");
  assert.equal(first.params.update.content.text, "hello there");

  const reply = await agent.next();
  assert.equal(reply.id, 3);
  assert.deepEqual(reply.result, { stopReason: "end_turn" });
});

test("a PLAN prompt sends three updates before the response", async (t) => {
  const agent = startAgent();
  t.after(() => agent.stop());

  agent.send({
    jsonrpc: "2.0",
    id: 4,
    method: "session/prompt",
    params: { sessionId: "fake-1", prompt: [{ type: "text", text: "PLAN this out" }] },
  });

  const plan = await agent.next();
  assert.equal(plan.method, "session/update");
  assert.equal(plan.params.update.sessionUpdate, "plan");
  assert.equal(plan.params.update.entries.length, 2);

  const toolCall = await agent.next();
  assert.equal(toolCall.method, "session/update");
  assert.equal(toolCall.params.update.sessionUpdate, "tool_call");
  assert.equal(toolCall.params.update.title, "Reading the brief");

  const text = await agent.next();
  assert.equal(text.method, "session/update");
  assert.equal(text.params.update.sessionUpdate, "agent_message_chunk");
  assert.equal(text.params.update.content.text, "Done.");

  const reply = await agent.next();
  assert.equal(reply.id, 4);
  assert.deepEqual(reply.result, { stopReason: "end_turn" });
});

test("a CRASH prompt exits with code 3 without responding", async (t) => {
  const agent = startAgent();
  t.after(() => agent.stop());

  agent.send({
    jsonrpc: "2.0",
    id: 5,
    method: "session/prompt",
    params: { sessionId: "fake-1", prompt: [{ type: "text", text: "CRASH now" }] },
  });

  const exit = await agent.exit();
  assert.equal(exit.code, 3);
  assert.equal(agent.received.length, 0);
});
