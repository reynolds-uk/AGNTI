// One task to several AIs: chosen without knowing whose is whose, and then put together by another.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CompareBook, compareRoute } from "../src/ais/compare.ts";
import { ProofBook } from "../src/ais/proof.ts";
import { DoorError } from "../src/ais/door-client.ts";
import type { Answerer } from "../src/ais/answerer.ts";

function kit() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-compare-"));
  const now = (): Date => new Date(2026, 11, 30, 10);
  const box = { broken: new Set<string>(), busy: 0, at: 0, most: 0, seen: [] as { id: string; all: string }[], hold: null as Promise<void> | null };
  const named = (id: string, model: string | null) => (id === "gone" ? { ok: false as const, id, name: "Gone", reason: "It is not here any more." } : { ok: true as const, answerer: {
    id, name: `Maker ${id}`, outside: true, notes: true, model: model ?? "m", pictures: false, words: () => `Maker ${id} says no.`,
    async *stream(m) {
      box.seen.push({ id, all: JSON.stringify(m) });
      if (box.busy > 0) { box.busy--; throw new DoorError("busy"); }
      const tool = id.startsWith("tool:");
      if (tool) { box.at++; box.most = Math.max(box.most, box.at); }
      try { await box.hold; await new Promise((r) => setImmediate(r)); if (box.broken.has(id)) throw new Error("no"); yield m[0]!.content.startsWith("Several assistants") ? "The best of both.\n\n---\n\nFrom A the plan." : `Answer of ${id}/${model}`; } finally { if (tool) box.at--; }
    },
  } satisfies Answerer });
  const proof = new ProofBook(dir, now);
  const make = (): CompareBook => new CompareBook(dir, { named, proof, now, busyMs: 1 });
  const book = make();
  const call = async (method: string, path: string, body: Record<string, unknown> = {}) => (await compareRoute(book, method, path, async (keys) => Object.keys(body).find((k) => !keys.includes(k)) ?? body))! as { status: number; body: any };
  return { dir, box, proof, book, make, call };
}
const TWO = [{ ai: "tool:a", model: "x" }, { ai: "k1", model: null }];

test("names are kept back until the owner has chosen, and the choice counts for the one that won", async () => {
  const k = kit();
  const made = await k.call("POST", "/api/compare", { task: "Write a plan.", ais: [...TWO, { ai: "tool:a", model: "y" }, { ai: "tool:b", model: null }] });
  assert.equal(made.status, 201);
  const id = made.body.compared.id;
  await k.book.settled();
  const seen = (await k.call("GET", `/api/compare/${id}`)).body.compared;
  assert.deepEqual([seen.state, seen.named, seen.answers.length, seen.took], ["ready", false, 4, ["k1", "tool:a", "tool:b"]]);
  assert.ok(seen.answers.every((a: any) => a.state === "done" && a.name === null && a.model === null && a.ms === null));
  assert.doesNotMatch(JSON.stringify(seen), /Maker/);
  assert.equal(k.box.most, 1, "the programs on this computer go one after another");
  assert.ok(k.box.seen.every((s) => s.all.includes("Write a plan.") && !s.all.includes("Answer of")), "none sees another's answer");
  const letter = seen.answers.find((a: any) => a.text === "Answer of tool:a/y").letter;
  const done = (await k.call("POST", `/api/compare/${id}/pick`, { letter })).body.compared;
  assert.deepEqual([done.named, done.pick, done.answers.find((a: any) => a.letter === letter).name], [true, letter, "Maker tool:a"]);
  assert.deepEqual([k.proof.of({ id: "tool:a", model: "y" }).picks, k.proof.of({ id: "tool:a", model: "x" }).picks], [{ won: 1, of: 1 }, { won: 0, of: 1 }]);
  // Knowing the names, another choice is the owner's to make, and proves nothing more.
  await k.call("POST", `/api/compare/${id}/pick`, { letter: "none" });
  assert.deepEqual(k.proof.of({ id: "tool:a", model: "y" }).picks, { won: 1, of: 1 });
  assert.equal(statSync(join(k.dir, "ais", "compared.json")).mode & 0o077, 0);
  assert.equal(k.make().list()[0]!.task, "Write a plan.");
  // Fault: with none of them chosen, Work went on saying that there were answers to choose from.
  assert.deepEqual([k.make().list()[0]!.settled, k.make().list()[0]!.pick], [true, null]);
});

test("another AI puts the best together, told of letters and not of names", async () => {
  const k = kit();
  const id = (await k.call("POST", "/api/compare", { task: "Write a plan.", ais: TWO })).body.compared.id;
  assert.equal((await k.call("POST", `/api/compare/${id}/best`, { ai: "judge" })).status, 409, "not before they are done");
  await k.book.settled();
  assert.equal((await k.call("POST", `/api/compare/${id}/best`, { ai: "gone" })).body.error, "It is not here any more.");
  await k.call("POST", `/api/compare/${id}/best`, { ai: "judge" });
  await k.book.settled();
  const c = (await k.call("GET", `/api/compare/${id}`)).body.compared;
  assert.deepEqual([c.best.state, c.best.name, c.named], ["done", "Maker judge", false]);
  const told = k.box.seen.at(-1)!;
  assert.equal(told.id, "judge");
  assert.match(told.all, /Answer A:[\s\S]*Answer B:/);
  assert.doesNotMatch(told.all, /Maker/);
});

test("one that fails is said to have failed, with its name only when the names are out", async () => {
  const k = kit();
  k.box.broken.add("k1");
  const three = (await k.call("POST", "/api/compare", { task: "Go", ais: [...TWO, { ai: "k2", model: null }] })).body.compared.id;
  await k.book.settled();
  const c = (await k.call("GET", `/api/compare/${three}`)).body.compared, bad = c.answers.find((a: any) => a.state === "failed");
  assert.doesNotMatch(bad.problem, /Maker/);
  assert.equal((await k.call("POST", `/api/compare/${three}/pick`, { letter: bad.letter })).status, 400);
  const two = (await k.call("POST", "/api/compare", { task: "Go", ais: TWO })).body.compared.id;
  await k.book.settled();
  const d = (await k.call("GET", `/api/compare/${two}`)).body.compared;
  assert.deepEqual([d.named, d.answers.find((a: any) => a.state === "failed").problem], [true, "Maker k1 says no."]);
});

test("a full door is waited for, stopping stops, and a restart leaves nothing hanging", async () => {
  const k = kit();
  k.box.busy = 3;
  await k.call("POST", "/api/compare", { task: "Go", ais: TWO });
  await k.book.settled();
  assert.ok(k.book.list()[0]!.state === "ready" && k.box.seen.length === 5);
  let go = (): void => {};
  k.box.hold = new Promise((r) => { go = r; });
  const id = (await k.call("POST", "/api/compare", { task: "Again", ais: TWO })).body.compared.id;
  assert.equal((await k.call("POST", "/api/compare", { task: "Third", ais: TWO })).status, 409);
  const after = k.make().one(id);
  assert.ok(after.ok && after.one.state === "ready" && after.one.answers.every((a) => /restarted/.test(a.problem ?? "")));
  await k.call("POST", `/api/compare/${id}/stop`);
  go();
  await k.book.settled();
  assert.equal((await k.call("DELETE", `/api/compare/${id}`)).status, 200);
  assert.equal((await k.call("GET", `/api/compare/${id}`)).status, 404);
});

test("what cannot be compared is refused in plain words", async () => {
  const k = kit();
  for (const [task, ais, words] of [["", TWO, /Write what/], ["Go", [TWO[0]], /two to 5/], ["Go", [TWO[0], TWO[0]], /twice/], ["Go", [...TWO, { ai: "gone" }], /not here any more/], ["Go", [1, 2, 3], /two to 5/]] as const) {
    const r = await k.call("POST", "/api/compare", { task, ais } as never);
    assert.match(r.body.error, words);
  }
  assert.equal(k.box.seen.length, 0);
});
