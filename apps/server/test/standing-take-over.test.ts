// When the AI of a standing job is at its limit, another one does it only if the owner allowed that, and only one that may.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/record/record.ts";
import { createChatState, keptFor } from "../src/chat/route.ts";
import { StandingStore } from "../src/standing/store.ts";
import { WorkLine } from "../src/work/line.ts";
import { StandingRunner } from "../src/standing/runner.ts";
import { UseBook } from "../src/ais/use.ts";
import { DoorError } from "../src/ais/door-client.ts";
import type { Answerer, Paid } from "../src/ais/answerer.ts";
import type { ProofBook } from "../src/ais/proof.ts";

type One = { notes: boolean; web: boolean; paid: Paid; proven: boolean; out: boolean };
function kit(over: Partial<Record<"first" | "second" | "third", Partial<One>>> = {}, takeOver = true, order: string | null = null) {
  const box = { now: new Date(2026, 11, 31, 10), fresh: async (): Promise<void> => {}, paying: async (_id: string): Promise<void> => {} };
  const fine: One = { notes: true, web: true, paid: "nothing more", proven: true, out: false };
  const all = { first: { ...fine, out: true, ...over.first }, second: { ...fine, ...over.second }, third: { ...fine, ...over.third } };
  const store = new RecordStore({ path: ":memory:", now: () => box.now.toISOString() });
  const chat = createChatState({});
  const asked: string[] = [], told: string[] = [];
  const ai = (id: keyof typeof all): Answerer => ({
    id, name: id.toUpperCase(), outside: true, notes: all[id].notes, web: all[id].web, model: "m", pictures: false, words: () => `${id.toUpperCase()} says a limit has been reached.`,
    async *stream() { asked.push(id); if (all[id].out) throw new DoorError("limit", "Usage limit reached"); yield `Done by ${id}.`; },
  });
  const use = new UseBook(mkdtempSync(join(tmpdir(), "agnti-over-")), () => box.now);
  const proof = { of: (a: Answerer) => ({ proof: all[a.id as "first"].proven ? { passed: true, allowed: false } : null }), may: (a: Answerer) => (all[a.id as "first"].proven ? { ok: true } : { ok: false, waitMs: 1, words: "not proven" }) } as unknown as ProofBook;
  const jobs = new StandingStore(store.db, () => box.now);
  const line = new WorkLine(null);
  const runner = new StandingRunner({
    line, store, chat, jobs, use, proof, plans: { fresh: () => box.fresh(), takeOver, first: () => order }, others: () => (["first", "second", "third"] as const).map(ai),
    named: (id) => ({ ok: true, answerer: ai(id as "first") }), paid: async (id) => { await box.paying(id); return all[id as "first"].paid; }, tell: (went) => { told.push(went); },
  });
  const job = jobs.add({ title: "The cafes", ask: "What changed at the cafes?", projectId: null, web: false, rule: { every: "day", day: null, hour: 9, minute: 0, once: null }, ai: "first", aiName: "FIRST" } as Parameters<StandingStore["add"]>[0]);
  const run = async (byItself = false): Promise<void> => { runner.start(job.id, byItself); await runner.settled(); };
  const turns = () => keptFor(chat, store).turns(jobs.get(job.id)!.chatId);
  return { box, all, asked, told, use, jobs, job, run, runner, line, turns, store };
}

test("one that meets its limit is followed by another, and the answer says who wrote it", async () => {
  const k = kit();
  await k.run();
  assert.deepEqual(k.asked, ["first", "second"]);
  assert.equal(k.jobs.get(k.job.id)!.problem, null);
  assert.deepEqual(k.told, ["ready"]);
  assert.equal(k.turns().at(-1)!.answer, "Done by second.");
  assert.equal(k.turns().at(-1)!.by.name, "SECOND");
  k.store.close();
});

test("one that is known to be at its limit is not asked at all", async () => {
  const k = kit();
  k.use.limit("first", "used up");
  await k.run(true);
  assert.deepEqual(k.asked, ["second"]);
  k.store.close();
});

test("without the owner's word the job waits, as before", async () => {
  const k = kit({}, false);
  k.use.limit("first", "used up");
  await k.run(true);
  assert.deepEqual(k.asked, []);
  assert.match(k.jobs.get(k.job.id)!.problem!, /its limit was reached/);
  await k.run();
  assert.deepEqual(k.asked, ["first"]);
  k.store.close();
});

test("never one that may not read the notes, is not proven, costs more, or is at its own limit", async () => {
  for (const [why, over] of [["notes", { notes: false }], ["proof", { proven: false }], ["key", { paid: "limited" }], ["use", { paid: "by use" }], ["told", { paid: "cannot tell" }]] as const) {
    const k = kit({ second: over, third: over });
    await k.run();
    assert.deepEqual(k.asked, ["first"], why);
    assert.deepEqual(k.told, ["failed"], why);
    k.store.close();
  }
  const k = kit({ second: { out: true } });
  k.use.limit("second", "used up");
  await k.run();
  assert.deepEqual(k.asked, ["first", "third"]);
  k.store.close();
});

test("the owner's own order in Routes goes first", async () => {
  const k = kit({}, true, "third");
  await k.run();
  assert.deepEqual(k.asked, ["first", "third"]);
  k.store.close();
});

test("only one more is asked: a job never goes round all the plans", async () => {
  const k = kit({ second: { out: true } });
  await k.run();
  assert.deepEqual(k.asked, ["first", "second"]);
  assert.deepEqual(k.told, ["failed"]);
  k.store.close();
});

test("what the owner takes back while Routes is asked holds for that very run", async () => {
  const k = kit({ first: { out: false } });
  k.box.fresh = async () => { k.all.first.notes = false; };
  await k.run();
  assert.deepEqual(k.asked, []);
  assert.match(k.jobs.get(k.job.id)!.problem!, /may not read your notes/);
  const c = kit({ first: { out: false } });
  c.box.fresh = async () => { c.jobs.change(c.job.id, { ...c.jobs.get(c.job.id)!, ai: "third", aiName: "THIRD" }); };
  await c.run();
  assert.deepEqual(c.asked, ["third"], "the AI that the owner chose meanwhile");
  k.store.close(); c.store.close();
});

test("when AGNTI is stopped or everything is paused while another one is looked for, nobody more is asked", async () => {
  const k = kit();
  k.use.limit("first", "used up");
  k.box.paying = async (id) => { if (id === "second") k.runner.stop(); };
  await k.run(true);
  assert.deepEqual(k.asked, []);
  const h = kit();
  h.box.paying = async (id) => { if (id === "second") { h.line.hold(h.box.now.toISOString()); h.runner.hold(); } };
  await h.run();
  assert.deepEqual(h.asked, ["first"]);
  assert.deepEqual(h.told, [], "a pause is no failure");
  assert.equal(h.jobs.get(h.job.id)!.problem, "It was paused with everything else.");
  assert.equal(h.runner.waits(h.job.id), true, "it goes on when everything does");
  k.store.close(); h.store.close();
});
