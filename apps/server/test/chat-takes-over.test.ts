// When the AI that answers in Chat is at its limit, another one goes on, where the owner allowed it, and the app is told who.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { IncomingMessage, ServerResponse } from "node:http";
import { RecordStore } from "../src/record/record.ts";
import { createChatState, handleChat, keptFor } from "../src/chat/route.ts";
import { chatRoute } from "../src/chat/routes.ts";
import type { Answerer, Chosen } from "../src/ais/answerer.ts";

type Does = "answers" | "limit" | "limit after words" | "breaks";
function kit(over: Record<string, Does>, o: { allowed?: boolean; wait?: () => Promise<void> } = {}) {
  const store = new RecordStore({ path: ":memory:" }), chat = createChatState({}), limited = new Set<string>(), asked: string[] = [];
  const ai = (id: string): Answerer => ({
    id, name: id.toUpperCase(), outside: true, notes: true, model: null, pictures: true, web: true, words: () => `${id.toUpperCase()} could not.`,
    async *stream() {
      asked.push(id);
      if (over[id] === "limit after words") yield "Half an ans";
      if (over[id] === "limit" || over[id] === "limit after words") { limited.add(id); throw new Error("limit"); }
      if (over[id] === "breaks") throw new Error("broken");
      yield `This is ${id}.`;
    },
  });
  const ids = Object.keys(over);
  chat.pick = (): Chosen => ({ ok: true, answerer: ai(ids[0]!) });
  chat.named = (id): Chosen => ({ ok: true, answerer: ai(id) });
  chat.atLimit = (id) => limited.has(id);
  chat.next = async (_than, tried) => {
    await o.wait?.();
    const id = ids.find((i) => !tried.has(i) && !limited.has(i));
    return id === undefined ? null : o.allowed === false ? { offer: id.toUpperCase() } : { by: ai(id) };
  };
  const ask = async (question: string, more: Record<string, unknown> = {}) => {
    let text = "";
    const res = { headersSent: false, destroyed: false, writableEnded: false, on() {}, writeHead() { this.headersSent = true; }, write(t: string) { text += t; }, end(t = "") { text += t; this.writableEnded = true; } };
    await handleChat({ req: {} as IncomingMessage, store, chat }, { question, conversationId: "one", ...more }, res as unknown as ServerResponse);
    return text.trim().split("\n").map((l) => JSON.parse(l) as Record<string, any>);
  };
  const stop = () => chatRoute({ store, chat }, "POST", "/api/chat/stop", new URLSearchParams(), async () => ({ conversationId: "one" }));
  return { store, chat, limited, asked, ask, stop, turns: () => keptFor(chat, store).turns("one") };
}
const kinds = (lines: Record<string, any>[]): string[] => lines.map((l) => l.type);

test("one that meets its limit is followed by the next one, and only the answer that came is kept", async () => {
  const k = kit({ a: "limit after words", b: "limit", c: "answers" });
  const lines = await k.ask("What is due?");
  assert.deepEqual(lines.filter((l) => l.type === "over"), [{ type: "over", from: "A", to: "B" }, { type: "over", from: "B", to: "C" }]);
  assert.equal(lines.some((l) => l.type === "error"), false, "the limit itself is not shown");
  assert.equal(lines.at(-1)!.type, "done");
  assert.deepEqual(k.turns().map((t) => [t.by.id, t.answer, t.state]), [["c", "This is c.", "done"]]);
  assert.equal(lines.filter((l) => l.type === "turn").at(-1)!.id, k.turns()[0]!.id);
  assert.deepEqual([k.chat.busy.size, k.chat.running.size], [0, 0]);
  // It is known now, so the first two are not asked only to hear it again.
  k.asked.length = 0;
  await k.ask("And after that?");
  assert.deepEqual(k.asked, ["c"]);
  k.store.close();
});

test("without the owner's yes nobody else is asked, and the way on is named", async () => {
  const k = kit({ a: "limit", b: "answers" }, { allowed: false });
  const lines = await k.ask("What is due?");
  assert.deepEqual([k.asked, kinds(lines).includes("over")], [["a"], false]);
  assert.match(lines.at(-1)!.message, /^A could not\. B could answer\. Turn on “Let another AI take over” under Your AIs/);
  k.store.close();
});

test("only a limit does it, and it ends somewhere", async () => {
  const broken = kit({ a: "breaks", b: "answers" });
  assert.equal((await broken.ask("What is due?")).at(-1)!.message, "A could not.");
  assert.deepEqual(broken.asked, ["a"]);
  const all = kit({ a: "limit", b: "limit", c: "limit", d: "answers" });
  assert.equal((await all.ask("What is due?")).at(-1)!.message, "C could not.");
  assert.deepEqual(all.asked, ["a", "b", "c"], "never all of them in turn");
  assert.equal(all.turns().length, 1);
  broken.store.close(); all.store.close();
});

test("files and the web go to nobody but the one they were said to go to", async () => {
  const k = kit({ a: "limit", b: "answers" });
  assert.equal((await k.ask("What does it say?", { files: [{ name: "a.txt", words: "one" }], to: "a" })).at(-1)!.type, "error");
  assert.equal((await k.ask("Which version is current?", { web: true, to: "a" })).at(-1)!.type, "error");
  assert.deepEqual(k.asked, ["a", "a"]);
  k.store.close();
});

test("Stop is heard between two of them", async () => {
  let halt: () => unknown = () => null;
  const k = kit({ a: "limit", b: "answers" }, { wait: async () => { await halt(); } });
  halt = k.stop;
  const lines = await k.ask("What is due?");
  assert.deepEqual([k.asked, lines.at(-1)!.type], [["a"], "error"]);
  assert.deepEqual(kinds(await k.ask("Again")), ["done"], "known to be at its limit, and stopped before anybody was asked");
  assert.deepEqual([k.asked, k.chat.busy.size], [["a"], 0]);
  k.store.close();
});
