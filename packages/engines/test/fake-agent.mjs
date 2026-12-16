// A stand-in ACP engine for tests. Reads JSON-RPC 2.0 lines on stdin and
// writes JSON-RPC 2.0 lines on stdout. Plain Node, no dependencies.
import { createInterface } from "node:readline";

const SESSION_ID = "fake-1";

const send = (message) => {
  process.stdout.write(JSON.stringify(message) + "\n");
};

const update = (sessionId, body) => {
  send({
    jsonrpc: "2.0",
    method: "session/update",
    params: { sessionId, update: body },
  });
};

const chunk = (sessionId, text) => {
  update(sessionId, {
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text },
  });
};

const promptText = (params) => {
  const prompt = params?.prompt;
  if (typeof prompt === "string") return prompt;
  if (!Array.isArray(prompt)) return "";
  return prompt
    .map((block) => {
      if (typeof block === "string") return block;
      return typeof block?.text === "string" ? block.text : "";
    })
    .join("");
};

// Responses to requests we sent to the client (currently only permission).
const pendingResponses = new Map();
let responseSeq = 0;

const waitForResponse = (id) =>
  new Promise((resolve) => {
    pendingResponses.set(id, resolve);
  });

// Prompts waiting for a session/cancel notification, keyed by session id.
const cancelWaiters = new Map();

const waitForCancel = (sessionId) =>
  new Promise((resolve) => {
    let set = cancelWaiters.get(sessionId);
    if (!set) {
      set = new Set();
      cancelWaiters.set(sessionId, set);
    }
    set.add(resolve);
  });

const settleCancel = (sessionId) => {
  const set = cancelWaiters.get(sessionId);
  if (!set) return;
  cancelWaiters.delete(sessionId);
  for (const resolve of set) resolve();
};

const handlePrompt = async (id, params) => {
  const sessionId = params?.sessionId ?? SESSION_ID;
  const text = promptText(params);

  if (text.includes("PLAN")) {
    update(sessionId, {
      sessionUpdate: "plan",
      entries: [
        { content: "Read the brief", priority: "high", status: "pending" },
        { content: "Report back", priority: "medium", status: "pending" },
      ],
    });
    update(sessionId, {
      sessionUpdate: "tool_call",
      toolCallId: "call-1",
      title: "Reading the brief",
      kind: "read",
      status: "in_progress",
    });
    chunk(sessionId, "Done.");
    send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
    return;
  }

  if (text.includes("ASK")) {
    const requestId = `permission-${++responseSeq}`;
    const answer = waitForResponse(requestId);
    send({
      jsonrpc: "2.0",
      id: requestId,
      method: "session/request_permission",
      params: {
        sessionId,
        toolCall: {
          toolCallId: "call-ask",
          title: "Edit the brief",
          kind: "edit",
          status: "pending",
        },
        options: [
          { optionId: "a1", name: "Allow once", kind: "allow_once" },
          { optionId: "a2", name: "Allow always", kind: "allow_always" },
          { optionId: "r1", name: "Reject once", kind: "reject_once" },
        ],
      },
    });
    const reply = await answer;
    const outcome = reply?.result?.outcome;
    let said = "cancelled";
    if (outcome?.outcome === "selected" && typeof outcome.optionId === "string") {
      said = `chose ${outcome.optionId}`;
    } else if (typeof reply?.result?.optionId === "string") {
      said = `chose ${reply.result.optionId}`;
    }
    chunk(sessionId, said);
    send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
    return;
  }

  if (text.includes("SLOW")) {
    await waitForCancel(sessionId);
    send({ jsonrpc: "2.0", id, result: { stopReason: "cancelled" } });
    return;
  }

  if (text.includes("CRASH")) {
    process.exit(3);
  }

  chunk(sessionId, text);
  send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
};

const handleMessage = (message) => {
  if (!message || typeof message !== "object") return;

  const hasId = Object.prototype.hasOwnProperty.call(message, "id");

  // A response to a request we sent.
  if (typeof message.method !== "string") {
    if (hasId && pendingResponses.has(message.id)) {
      const resolve = pendingResponses.get(message.id);
      pendingResponses.delete(message.id);
      resolve(message);
    }
    return;
  }

  const { id, method, params } = message;

  // Notifications (no id).
  if (method === "session/cancel") {
    const sessionId = params?.sessionId ?? SESSION_ID;
    settleCancel(sessionId);
    return;
  }
  if (!hasId || id === null) return;

  switch (method) {
    case "initialize":
      send({
        jsonrpc: "2.0",
        id,
        result: { protocolVersion: 1, agentCapabilities: {} },
      });
      return;
    case "session/new":
      send({ jsonrpc: "2.0", id, result: { sessionId: SESSION_ID } });
      return;
    case "session/prompt":
      void handlePrompt(id, params);
      return;
    default:
      send({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: "Method not found" },
      });
  }
};

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let message;
  try {
    message = JSON.parse(trimmed);
  } catch {
    return;
  }
  handleMessage(message);
});
