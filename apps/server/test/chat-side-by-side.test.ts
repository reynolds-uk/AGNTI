// Several answers at once: each in a conversation of its own, stopped by itself, and never one AI on this computer twice.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { IncomingMessage, ServerResponse } from "node:http";
import { RecordStore } from "../src/record/record.ts";
import { createChatState, handleChat, keptFor } from "../src/chat/route.ts";
import { chatRoute } from "../src/chat/routes.ts";
import type { Answerer, Chosen } from "../src/ais/answerer.ts";

function kit() {
  const store = new RecordStore({ path: ":memory:" }), chat = createChatState({}), go = new Map<string, () => void>(), stopped: string[] = [];
  const box = { ai: "tool:strong", outside: true };
  const ai = (id: string): Answerer => ({
    id, name: "Strong", outside: box.outside, notes: false, model: null, pictures: false, words: () => "It broke.",
    async *stream(messages, signal) {
      const asked = messages.at(-1)!.content;
      yield `About ${asked}: `;
      await new Promise<void>((ok) => { go.set(asked, ok); signal.addEventListener("abort", () => { stopped.push(asked); ok(); }, { once: true }); });
      if (signal.aborted) throw new Error("stopped");
      yield "done.";
    },
  });
  chat.pick = (): Chosen => ({ ok: true, answerer: ai(box.ai) });
  const ask = (question: string, conversationId: string) => {
    let text = "", status = 0;
    const res = { headersSent: false, destroyed: false, writableEnded: false, on() {}, writeHead(s: number) { status = s; this.headersSent = true; }, write(t: string) { text += t; }, end(t = "") { text += t; this.writableEnded = true; } };
    const over = handleChat({ req: {} as IncomingMessage, store, chat }, { question, conversationId }, res as unknown as ServerResponse).then(() => ({ status, lines: text.trim().split("\n").map((l) => JSON.parse(l) as Record<string, any>) }));
    return { res, over };
  };
  const begun = async (...asked: string[]): Promise<void> => { while (!asked.every((a) => go.has(a))) await new Promise((ok) => setImmediate(ok)); };
  const call = (method: string, path: string, body: Record<string, unknown> = {}) => chatRoute({ store, chat }, method, path, new URLSearchParams(), async () => body);
  return { store, chat, box, go, stopped, ask, begun, call, turn: (id: string) => keptFor(chat, store).turns(id).at(-1)! };
}

test("three conversations are answered at once, each gets its own words, and a stop ends that one alone", async () => {
  const k = kit();
  const a = k.ask("A", "one"), b = k.ask("B", "two"), c = k.ask("C", "three");
  await k.begun("A", "B", "C");
  const listed = (await k.call("GET", "/api/chats"))!.body as { chats: { id: string; writing?: true }[] };
  assert.deepEqual(listed.chats.map((x) => [x.id, x.writing]).sort(), [["one", true], ["three", true], ["two", true]]);
  const again = await k.ask("A2", "one").over;
  assert.deepEqual([again.lines[0]!.kind, again.lines[0]!.other], ["busy", "one"], "one at a time in a conversation");
  const fourth = await k.ask("D", "four").over;
  assert.deepEqual([fourth.lines[0]!.kind, fourth.lines[0]!.other], ["busy", undefined], "none of the three is offered to be stopped for it");
  assert.equal(((await k.call("POST", "/api/chat/stop", { conversationId: "two" }))!.body as { stopped: boolean }).stopped, true);
  await b.over;
  assert.deepEqual([k.stopped, k.turn("two").state, k.turn("one").state, k.turn("three").state], [["B"], "stopped", "writing", "writing"]);
  k.go.get("C")!();
  await c.over;
  assert.deepEqual([k.turn("three").answer, k.turn("one").state], ["About C: done.", "writing"]);
  k.go.get("A")!();
  assert.equal((await a.over).lines.at(-1)!.type, "done");
  assert.deepEqual([k.turn("one").answer, k.chat.running.size, k.chat.busy.size], ["About A: done.", 0, 0]);
  k.store.close();
});

test("an AI on this computer writes one answer at a time, beside those of a company's", async () => {
  const k = kit();
  const far = k.ask("far", "one");
  await k.begun("far");
  k.box.outside = false;
  const near = k.ask("near", "two");
  await k.begun("near");
  const second = await k.ask("nearer", "three").over;
  assert.deepEqual([second.lines[0]!.kind, second.lines[0]!.other], ["busy", "two"]);
  k.go.get("far")!(); k.go.get("near")!();
  await Promise.all([far.over, near.over]);
  k.store.close();
});

test("what a stop of AGNTI cuts short is kept, in each of them; and a long answer that nobody waited for is told of", async (t) => {
  const k = kit(), told: string[] = [];
  k.chat.ready = (id) => told.push(id);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const a = k.ask("A", "one"), b = k.ask("B", "two"), c = k.ask("C", "three");
  await k.begun("A", "B", "C");
  t.mock.timers.setTime(Date.now() + 60_000);
  a.res.destroyed = true;
  k.go.get("A")!(); k.go.get("B")!();
  await Promise.all([a.over, b.over]);
  assert.deepEqual(told, ["one"], "not the one that was watched");
  for (const r of k.chat.running.values()) r.cut();
  await c.over;
  assert.deepEqual([k.turn("three").state, k.turn("three").answer], ["failed", "About C: "]);
  k.store.close();
});
