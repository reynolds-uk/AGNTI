import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FIRST_LIMIT_PENCE, Meter } from "../src/ais/meter.ts";
import { failureWords } from "../src/ais/words.ts";
import { ModelError } from "../src/model/client.ts";
import type { Used } from "../src/model/client.ts";

function kit() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-meter-"));
  const box = { now: new Date("2026-12-29T10:00:00Z"), jobs: 0 };
  const open = (): Meter => new Meter(dir, () => box.now, () => box.jobs);
  const ai = { id: "key-aaaaaaaaaa", name: "Paid AI", price: { in: 10, out: 50 } };
  /** 3,000 letters is at most 1,510 tokens sent; 1,000 written at most: 1.5p + 5p, so 7p at worst. */
  const words = [{ role: "user" as const, content: "x".repeat(2_980) }];
  const ask = async (m: Meter, used: Used | null, fail: Error | null = null, who = ai, more: typeof words | null = null): Promise<string> => {
    let out = "";
    for await (const p of m.through(who, more ?? words, 1_000, async function* (say) { asked.n++; yield "a"; if (used) say(used); if (fail) throw fail; })) out += p;
    return out;
  };
  const asked = { n: 0 };
  return { dir, box, open, ai, ask, asked, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test("what was used is counted, and kept in a file only its owner can read", async () => {
  const k = kit();
  const m = k.open();
  assert.equal(m.limitPence, FIRST_LIMIT_PENCE);
  await k.ask(m, { in: 1_000, out: 200 });
  assert.equal(m.spentPence(), 2, "a cent for what was sent and one for what was written");
  assert.equal(statSync(join(k.dir, "ais", "spent.json")).mode & 0o777, 0o600);
  assert.equal(k.open().spentPence(), 2, "it is there after a restart");
  k.done();
});

test("a question that could pass the limit is not sent, and the owner is told why", async () => {
  const k = kit();
  const m = k.open();
  m.setLimit(8);
  await k.ask(m, { in: 1_000, out: 200 });
  assert.equal(k.asked.n, 1);
  await assert.rejects(k.ask(m, { in: 1, out: 1 }), (e) => /could pass your monthly limit of £0\.08: £0\.02 is spent/.test(failureWords(e, "Paid AI")));
  assert.equal(k.asked.n, 1, "nothing was asked");
  m.setLimit(0);
  await assert.rejects(k.ask(m, null), (e) => /your monthly limit is £0/.test(failureWords(e, "Paid AI")));
  m.setLimit(9);
  await k.ask(m, { in: 1_000, out: 200 });
  k.done();
});

test("what the jobs spent counts too", async () => {
  const k = kit();
  const m = k.open();
  k.box.jobs = FIRST_LIMIT_PENCE - 5;
  await assert.rejects(k.ask(m, null));
  k.box.jobs = 0;
  await k.ask(m, { in: 1, out: 1 });
  k.done();
});

test("an AI that does not say what it used is counted at its dearest, and one that refused at nothing", async () => {
  const k = kit();
  const m = k.open();
  await k.ask(m, null);
  assert.equal(m.spentPence(), 7);
  const none = async function* (e: Error): AsyncGenerator<string> { throw e; };
  const fail = async (e: ModelError): Promise<void> => { await assert.rejects(async () => { for await (const _ of m.through(k.ai, [{ role: "user", content: "x".repeat(2_980) }], 1_000, () => none(e))) { /* nothing comes */ } }); };
  await fail(new ModelError("refused", "no", 429));
  await fail(Object.assign(new ModelError("unreachable", "model is unreachable"), { notSent: true }));
  assert.equal(m.spentPence(), 7);
  await fail(new ModelError("unreachable", "model is unreachable"));
  await fail(new ModelError("refused", "no", 504));
  assert.equal(m.spentPence(), 20, "it may have read the question before the line broke, and worked on it before it gave up");
  await assert.rejects(k.ask(m, null, new ModelError("unreachable", "model connection was lost")));
  assert.equal(m.spentPence(), 26, "an answer that broke off may be charged for");
  k.done();
});

test("a stop halfway leaves what was set aside counted", async () => {
  const k = kit();
  const m = k.open();
  const gen = m.through(k.ai, [{ role: "user", content: "x".repeat(2_980) }], 1_000, async function* () { yield "a"; yield "b"; });
  await gen.next();
  assert.equal(k.open().spentPence(), 7, "as another start of AGNTI would find it");
  await gen.return(undefined);
  assert.equal(m.spentPence(), 7);
  k.done();
});

test("a new month starts at nothing and keeps the limit", async () => {
  const k = kit();
  const m = k.open();
  m.setLimit(2_000);
  await k.ask(m, null);
  k.box.now = new Date("2027-01-01T00:00:01Z");
  assert.deepEqual([m.spentPence(), m.byAi(), m.limitPence], [0, [], 2_000]);
  await k.ask(m, { in: 1_000, out: 200 });
  assert.deepEqual(m.byAi(), [{ id: k.ai.id, pence: 2 }]);
  k.done();
});

test("a count that cannot be right is not believed", async () => {
  const k = kit();
  const m = k.open();
  await k.ask(m, { in: 0, out: 0 });
  assert.equal(m.spentPence(), 7, "something was sent and something came back");
  await k.ask(m, { in: 1e300, out: 1 });
  assert.equal(m.spentPence(), 13, "an absurd one counts as the dearest");
  await assert.rejects(k.ask(m, { in: 1, out: 1 }, new ModelError("unreachable", "model connection was lost")));
  assert.equal(m.spentPence(), 20, "and so does one that came before the line broke");
  assert.equal(k.open().damaged, false);
  const chinese = [{ role: "user" as const, content: "\u8336".repeat(3_000) }];
  await k.ask(m, null, null, k.ai, chinese);
  assert.ok(m.spentPence() >= 20 + 8, "a letter that is a token of its own is counted as one");
  k.done();
});

test("a clock that was wrong for a while loses nothing that was spent", async () => {
  const k = kit();
  const m = k.open();
  await k.ask(m, null);
  k.box.now = new Date("2031-01-10T10:00:00Z");
  await k.ask(m, { in: 1_000, out: 200 });
  k.box.now = new Date("2026-12-30T10:00:00Z");
  assert.equal(m.spentPence(), 7);
  const gen = m.through(k.ai, [{ role: "user", content: "x".repeat(2_980) }], 1_000, async function* (say) { yield "a"; say({ in: 1_000, out: 200 }); });
  await gen.next();
  k.box.now = new Date("2027-01-01T00:00:01Z");
  await gen.next();
  assert.equal(m.spentPence(), 0, "an answer that ends in the next month belongs to the month it was asked in");
  k.box.now = new Date("2026-12-31T10:00:00Z");
  assert.equal(k.open().spentPence(), 9);
  k.done();
});

test("when the file is gone the limit is nothing until the owner sets one", async () => {
  const k = kit();
  const m = new Meter(k.dir, () => k.box.now, () => 0, () => true);
  assert.equal(m.limitPence, 0);
  await assert.rejects(k.ask(m, null));
  m.setLimit(500);
  await k.ask(m, null);
  assert.equal(new Meter(k.dir, () => k.box.now, () => 0, () => true).limitPence, 500);
  k.done();
});

test("with a file that cannot be read nothing that costs money is asked, and the file is left alone", async () => {
  const k = kit();
  const m = k.open();
  await k.ask(m, null);
  const file = join(k.dir, "ais", "spent.json");
  writeFileSync(file, '{"version":1,"limitPence":-5}');
  const hurt = k.open();
  assert.equal(hurt.damaged, true);
  await assert.rejects(k.ask(hurt, null), (e) => /cannot be read/.test(failureWords(e, "Paid AI")));
  assert.throws(() => hurt.setLimit(5));
  assert.equal(await k.ask(hurt, null, null, { ...k.ai, price: { in: 0, out: 0 } }), "a", "one that costs nothing is asked");
  assert.equal(readFileSync(file, "utf8"), '{"version":1,"limitPence":-5}');
  k.done();
});
