import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { AcpSession } from "../src/acp/client.ts";
import type { Authority } from "../src/acp/permissions.ts";

const agentPath = fileURLToPath(new URL("./fake-agent.mjs", import.meta.url));

function startSession(t: { after: (fn: () => void) => void }, authority: Authority): AcpSession {
  const child = spawn("node", [agentPath], { stdio: ["pipe", "pipe", "inherit"] });
  const session = new AcpSession(child, authority);
  t.after(() => {
    session.close();
    child.kill();
  });
  return session;
}

const readOnly: Authority = { read: ["brief"], write: [], tools: [] };
const canWrite: Authority = { read: ["brief"], write: ["brief"], tools: [] };

test("a plain prompt returns the echoed text and end_turn", async (t) => {
  const session = startSession(t, readOnly);
  await session.start("/");

  const pieces: string[] = [];
  const outcome = await session.prompt("hello there", { onText: (piece) => pieces.push(piece) });
  assert.equal(outcome.stopReason, "end_turn");
  assert.equal(outcome.text, "hello there");
  assert.deepEqual(outcome.steps, []);
  assert.deepEqual(pieces, ["hello there"]);
});

test("PLAN gives steps and text", async (t) => {
  const session = startSession(t, readOnly);
  await session.start("/");

  const steps: string[] = [];
  const outcome = await session.prompt("PLAN this out", { onStep: (line) => steps.push(line) });
  assert.equal(outcome.stopReason, "end_turn");
  assert.deepEqual(outcome.steps, ["Step 1 of 2", "Reading the brief"]);
  assert.deepEqual(steps, ["Step 1 of 2", "Reading the brief"]);
  assert.equal(outcome.text, "Done.");
});

test("ASK with write authority chooses allow_once a1, never a2", async (t) => {
  const session = startSession(t, canWrite);
  await session.start("/");

  const outcome = await session.prompt("ASK to edit");
  assert.equal(outcome.stopReason, "end_turn");
  assert.equal(outcome.text, "chose a1");
});

test("ASK without write authority chooses reject_once r1", async (t) => {
  const session = startSession(t, readOnly);
  await session.start("/");

  const outcome = await session.prompt("ASK to edit");
  assert.equal(outcome.stopReason, "end_turn");
  assert.equal(outcome.text, "chose r1");
});

test("SLOW then cancel resolves with cancelled", async (t) => {
  const session = startSession(t, readOnly);
  await session.start("/");

  const pending = session.prompt("SLOW down");
  session.cancel();
  const outcome = await pending;
  assert.equal(outcome.stopReason, "cancelled");
});

test("CRASH rejects with engine exited", async (t) => {
  const session = startSession(t, readOnly);
  await session.start("/");

  await assert.rejects(() => session.prompt("CRASH now"), /engine exited/);
});
