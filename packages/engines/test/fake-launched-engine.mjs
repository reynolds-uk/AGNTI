// A stand-in for an engine started by launch.ts (goose-launch.ts) over ACP, for the helper's engine runner tests. Plain Node, no dependencies.
// It reads the same settings the real launch gives Goose (GOOSE_MODEL, OPENAI_HOST, OPENAI_BASE_PATH,
// OPENAI_API_KEY, GOOSE_MAX_TOKENS) and makes one real call through the gateway per prompt.
// What the question says decides how it behaves: SLOW waits to be cancelled, CRASH exits, HANG never answers,
// ASK asks to read a file first, FLOOD sends too many messages, LONGLINE sends one message that is too long.
import { createInterface } from "node:readline";

const send = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
const update = (sessionId, body) => send({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update: body } });
let cancel = () => {};
const waiting = new Map();
let asked = 0;
let lastQuestion = "";
const ask = (params) => new Promise((resolve) => {
  const id = `ask-${++asked}`;
  waiting.set(id, resolve);
  send({ jsonrpc: "2.0", id, method: "session/request_permission", params });
});

async function prompt(id, params) {
  const sessionId = params?.sessionId ?? "s1";
  const text = (params?.prompt ?? []).map((b) => b?.text ?? "").join("");
  // Asked to put its answer right, it is still on the same question.
  const question = /Question: (.*)/.exec(text)?.[1] ?? lastQuestion;
  lastQuestion = question;
  if (question.includes("CRASH")) process.exit(3);
  if (question.includes("HANG")) return;
  if (question.includes("FLOOD")) {
    for (let i = 0; i < 300; i++) update(sessionId, { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "." } });
    return;
  }
  if (question.includes("LONGLINE")) {
    update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "x".repeat(300_000) } });
    return;
  }
  if (question.includes("ASK")) {
    const reply = await ask({
      sessionId,
      toolCall: { toolCallId: "c0", title: "Read /etc/hosts", kind: "read", status: "pending" },
      options: [{ optionId: "a1", name: "Allow once", kind: "allow_once" }, { optionId: "r1", name: "Reject once", kind: "reject_once" }],
    });
    const chosen = reply?.result?.outcome?.optionId ?? "cancelled";
    update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `chose ${chosen}` } });
    send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
    return;
  }
  if (question.includes("SLOW")) {
    await new Promise((r) => { cancel = r; });
    send({ jsonrpc: "2.0", id, result: { stopReason: "cancelled" } });
    return;
  }
  update(sessionId, { sessionUpdate: "tool_call", toolCallId: "c1", title: "Reading the files", kind: "read", status: "in_progress" });
  const url = `${process.env.OPENAI_HOST}/${process.env.OPENAI_BASE_PATH}`;
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: process.env.GOOSE_MODEL,
        max_tokens: Number(process.env.GOOSE_MAX_TOKENS),
        messages: [{ role: "user", content: text }],
      }),
    });
  } catch (e) {
    send({ jsonrpc: "2.0", id, error: { code: -32000, message: `model unreachable: ${e.message}` } });
    return;
  }
  const body = await res.json().catch(() => null);
  if (res.status !== 200) {
    send({ jsonrpc: "2.0", id, error: { code: -32000, message: `model refused: ${res.status} ${body?.error?.message ?? ""}` } });
    return;
  }
  const answer = body?.choices?.[0]?.message?.content ?? "";
  for (let i = 0; i < answer.length; i += 40) update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: answer.slice(i, i + 40) } });
  send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
}

const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.method === undefined && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); return; }
  if (m.method === "initialize") send({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: 1, agentCapabilities: {} } });
  else if (m.method === "session/new") send({ jsonrpc: "2.0", id: m.id, result: { sessionId: "s1" } });
  else if (m.method === "session/prompt") void prompt(m.id, m.params);
  else if (m.method === "session/cancel") cancel();
});
// Its input closed: the helper has finished with it.
lines.on("close", () => process.exit(0));
