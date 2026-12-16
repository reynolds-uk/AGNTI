import { test } from "node:test";
import assert from "node:assert/strict";
import { stepLine, answerText } from "../src/acp/protocol.ts";

test("stepLine: tool_call shows its trimmed title, cut to 80 characters", () => {
  assert.equal(
    stepLine({ sessionUpdate: "tool_call", toolCallId: "t1", title: "  Read the brief  ", kind: "read", status: "pending" }),
    "Read the brief",
  );
  const long = "x".repeat(120);
  assert.equal(
    stepLine({ sessionUpdate: "tool_call", toolCallId: "t1", title: long, kind: "execute", status: "in_progress" }),
    "x".repeat(80),
  );
  assert.equal(
    stepLine({ sessionUpdate: "tool_call", toolCallId: "t2", title: `  ${"y".repeat(100)}  `, kind: "edit", status: "pending" }),
    "y".repeat(80),
  );
});

test("stepLine: tool_call with a missing or wrong title is malformed", () => {
  assert.equal(stepLine({ sessionUpdate: "tool_call", toolCallId: "t1", kind: "read", status: "pending" }), null);
  assert.equal(stepLine({ sessionUpdate: "tool_call", title: 42 }), null);
  assert.equal(stepLine({ sessionUpdate: "tool_call", title: null }), null);
});

test("stepLine: a failed tool_call_update names the step, or says a step when untitled", () => {
  assert.equal(
    stepLine({ sessionUpdate: "tool_call_update", toolCallId: "t1", status: "failed", title: "Run tests" }),
    "Failed: Run tests",
  );
  assert.equal(
    stepLine({ sessionUpdate: "tool_call_update", toolCallId: "t1", status: "failed" }),
    "Failed: a step",
  );
  assert.equal(
    stepLine({ sessionUpdate: "tool_call_update", toolCallId: "t1", status: "failed", title: "  " }),
    "Failed: a step",
  );
  assert.equal(
    stepLine({ sessionUpdate: "tool_call_update", toolCallId: "t1", status: "failed", title: 7 }),
    "Failed: a step",
  );
});

test("stepLine: other tool_call_update statuses do not change the last step", () => {
  for (const status of ["pending", "in_progress", "completed", "something-else"]) {
    assert.equal(
      stepLine({ sessionUpdate: "tool_call_update", toolCallId: "t1", status, title: "Run tests" }),
      null,
      status,
    );
  }
  assert.equal(stepLine({ sessionUpdate: "tool_call_update", toolCallId: "t1" }), null);
});

test("stepLine: plan gives the current step out of the total, capped at the end", () => {
  assert.equal(
    stepLine({
      sessionUpdate: "plan",
      entries: [
        { content: "one", status: "pending" },
        { content: "two", status: "pending" },
        { content: "three", status: "pending" },
      ],
    }),
    "Step 1 of 3",
  );
  assert.equal(
    stepLine({
      sessionUpdate: "plan",
      entries: [
        { content: "one", status: "completed" },
        { content: "two", status: "in_progress" },
        { content: "three", status: "pending" },
      ],
    }),
    "Step 2 of 3",
  );
  assert.equal(
    stepLine({
      sessionUpdate: "plan",
      entries: [
        { content: "one", status: "completed" },
        { content: "two", status: "completed" },
      ],
    }),
    "Step 2 of 2",
  );
  assert.equal(
    stepLine({ sessionUpdate: "plan", entries: [{ content: "one", status: "pending" }] }),
    "Step 1 of 1",
  );
});

test("stepLine: malformed plans are ignored without throwing", () => {
  assert.equal(stepLine({ sessionUpdate: "plan" }), null);
  assert.equal(stepLine({ sessionUpdate: "plan", entries: "not an array" }), null);
  assert.equal(stepLine({ sessionUpdate: "plan", entries: [] }), null);
  assert.equal(stepLine({ sessionUpdate: "plan", entries: [null] }), null);
  assert.equal(stepLine({ sessionUpdate: "plan", entries: ["x"] }), null);
  const badEntry = { content: "one" };
  Object.defineProperty(badEntry, "status", {
    get() {
      throw new Error("boom");
    },
  });
  assert.equal(stepLine({ sessionUpdate: "plan", entries: [badEntry] }), null);
});

test("stepLine: unknown, other and malformed updates give null and never throw", () => {
  const values: unknown[] = [
    null,
    undefined,
    0,
    "tool_call",
    true,
    [],
    {},
    { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "hello" } },
    { sessionUpdate: "something_else" },
    { sessionUpdate: null },
    Object.create(null),
    new Proxy({}, {
      get() {
        throw new Error("boom");
      },
    }),
  ];
  for (const value of values) {
    assert.doesNotThrow(() => stepLine(value));
    assert.equal(stepLine(value), null);
  }
});

test("answerText: text from agent_message_chunk updates", () => {
  assert.equal(
    answerText({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Hello there" } }),
    "Hello there",
  );
  assert.equal(
    answerText({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "" } }),
    "",
  );
  assert.equal(
    answerText({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "line one\nline two" } }),
    "line one\nline two",
  );
});

test("answerText: only agent_message_chunk text counts, everything else is null", () => {
  const values: unknown[] = [
    null,
    undefined,
    42,
    "text",
    [],
    {},
    { sessionUpdate: "tool_call", content: { type: "text", text: "not the answer" } },
    { sessionUpdate: "tool_call_update", content: { type: "text", text: "not the answer" } },
    { sessionUpdate: "plan", content: { type: "text", text: "not the answer" } },
    { sessionUpdate: "agent_message_chunk" },
    { sessionUpdate: "agent_message_chunk", content: null },
    { sessionUpdate: "agent_message_chunk", content: "plain" },
    { sessionUpdate: "agent_message_chunk", content: [] },
    { sessionUpdate: "agent_message_chunk", content: { type: "text" } },
    { sessionUpdate: "agent_message_chunk", content: { type: "text", text: 123 } },
    { sessionUpdate: "agent_message_chunk", content: { type: "image", text: "not text" } },
    { sessionUpdate: "agent_message_chunk", content: { text: "no type" } },
  ];
  for (const value of values) {
    assert.doesNotThrow(() => answerText(value));
    assert.equal(answerText(value), null);
  }
});

test("answerText: malformed objects that throw are null, not errors", () => {
  const update = {};
  Object.defineProperty(update, "sessionUpdate", {
    get() {
      throw new Error("boom");
    },
  });
  assert.equal(answerText(update), null);

  const content: Record<string, unknown> = { type: "text" };
  Object.defineProperty(content, "text", {
    get() {
      throw new Error("boom");
    },
  });
  assert.equal(answerText({ sessionUpdate: "agent_message_chunk", content }), null);
});
