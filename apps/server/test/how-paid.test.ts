// What asking an AI would add to a bill is said as it is, also when its tool does not say.
import { test } from "node:test";
import assert from "node:assert/strict";
import { howPaid } from "../src/ais/answerer.ts";
import type { DoorClient, DoorTool } from "../src/ais/door-client.ts";
import { TOOLS } from "../../../packages/engines/src/ai-door/tools.ts";
import { paidWords, untoldWords } from "../src/standing/runner.ts";

const door = (tools: Partial<DoorTool>[]): DoorClient => ({ look: async () => ({ state: "open", tools: tools as DoorTool[] }) }) as unknown as DoorClient;
const plain = TOOLS.find((t) => t.planOnly === undefined)!.id, plan = TOOLS.find((t) => t.planOnly !== undefined)!.id;

test("a plan, a key, a tool that does not say, one that is signed out and one that is not there", async () => {
  const of = (tool: Partial<DoorTool>, id = plain) => howPaid(door([{ id, signedIn: true, billed: null, ...tool }]), `tool:${id}`);
  assert.equal(await of({ billed: "plan" }), "nothing more");
  assert.equal(await of({ billed: "use" }), "by use");
  assert.equal(await of({ signedIn: null }), "cannot tell");
  assert.equal(await of({}, plan), "nothing more");
  assert.equal(await of({ signedIn: false }), "signed out");
  assert.equal(await howPaid(door([]), `tool:${plain}`), "away");
  assert.deepEqual([await howPaid(door([]), "local"), await howPaid(door([]), "key-aaaa")], ["nothing more", "limited"]);
  assert.match(untoldWords("Strong AI"), /does not say/);
  assert.doesNotMatch(untoldWords("Strong AI"), /is signed in with a key/);
  assert.match(paidWords("Strong AI"), /is signed in with a key/);
});

test("a tool is asked by its name, and not by the list, which may be an hour old", async () => {
  const asked: unknown[] = [];
  const of = { look: async (name: string | null = null) => { asked.push(name); return { state: "open", tools: [{ id: plain, signedIn: true, billed: name === null ? "plan" : "use" }] }; } } as unknown as DoorClient;
  assert.equal(await howPaid(of, `tool:${plain}`), "by use");
  assert.deepEqual(asked, [plain]);
});
