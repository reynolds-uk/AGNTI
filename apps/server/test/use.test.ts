// What the AIs were used for: AGNTI never wears a plan out by itself, and never asks again and again at a limit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UNREAD_MOST, UseBook, waitIn } from "../src/ais/use.ts";
import { opensAt } from "../src/ais/opens.ts";
import { DoorError } from "../src/ais/door-client.ts";
import { ModelError } from "../src/model/client.ts";
import { useRoute, useView } from "../src/ais/use-routes.ts";
import { failureWords, usedUp } from "../src/ais/words.ts";
import type { Answerer } from "../src/ais/answerer.ts";
import { QUESTION, worth } from "../../../packages/shared/src/ai-use.ts";

const HOUR = 3_600_000;
function kit() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-use-"));
  const box = { now: new Date(2026, 11, 30, 10), say: "Fine." as string | Error, took: { in: QUESTION, cached: 0, out: 0 }, asked: 0 };
  const book = new UseBook(dir, () => box.now);
  const ai: Answerer = { id: "tool:one", name: "One", outside: true, notes: true, model: "m", pictures: false, words: null, async *stream(_m, _s, _w, took) { box.asked++; if (box.say instanceof Error) throw box.say; took?.(box.took); yield box.say; } };
  const ask = async (by: Answerer): Promise<string> => { let s = ""; for await (const p of by.stream([{ role: "user", content: "x" }], new AbortController().signal)) s += p; return s; };
  return { dir, box, book, ai, ask };
}

test("what AGNTI does by itself has a share for each day, and the owner's own questions are not in it", async () => {
  const k = kit();
  k.book.setShare(10);
  for (let i = 0; i < 40; i++) await k.ask(k.book.counted(k.ai, "you"));
  assert.deepEqual(k.book.may(k.ai), { ok: true });
  for (let i = 0; i < 10; i++) { assert.equal(k.book.may(k.ai).ok, true); await k.ask(k.book.counted(k.ai, "jobs", 7)); }
  const no = k.book.may(k.ai);
  assert.ok(!no.ok && /today's share of One/.test(no.words) && no.waitMs === 14 * HOUR + 5 * 60_000, JSON.stringify(no));
  assert.deepEqual(k.book.week("tool:one"), { today: 10, asked: 50, failed: 0, by: { you: 40, jobs: 10, summaries: 0, building: 0 } });
  assert.equal(k.book.ofJob(7), 10);
  k.box.now = new Date(2026, 11, 31, 0, 5);
  assert.deepEqual(k.book.may(k.ai), { ok: true });
  assert.equal(statSync(join(k.dir, "ais", "use.json")).mode & 0o077, 0);
  assert.equal(new UseBook(k.dir, () => k.box.now).share, 10);
});

test("at a limit an AI is left alone, longer each time, and asked again once it has answered", async () => {
  const k = kit();
  k.box.say = new DoorError("limit", "Usage limit reached");
  await assert.rejects(k.ask(k.book.counted(k.ai, "jobs")));
  const first = k.book.may(k.ai);
  assert.ok(!first.ok && first.waitMs === HOUR && first.words === "One said at 10:00 that its limit was reached. AGNTI leaves it alone until 11:00 and then goes on.", JSON.stringify(first));
  // Asked by the owner meanwhile: that is allowed, and does not make the rest longer.
  await assert.rejects(k.ask(k.book.counted(k.ai, "you")));
  assert.equal((k.book.may(k.ai) as { waitMs: number }).waitMs, HOUR);
  for (const hours of [2, 4, 8, 12, 12]) {
    k.box.now = new Date(Date.parse(k.book.rest("tool:one")!.until));
    assert.equal(k.book.may(k.ai).ok, true);
    await assert.rejects(k.ask(k.book.counted(k.ai, "jobs")));
    assert.equal((k.book.may(k.ai) as { waitMs: number }).waitMs, hours * HOUR);
  }
  k.box.say = "Back.";
  await k.ask(k.book.counted(k.ai, "you"));
  assert.equal(k.book.may(k.ai).ok, true);
});

test("a time that a company names is kept to", () => {
  assert.equal(waitIn("Try again in 2 hours 30 minutes."), 2.5 * HOUR);
  assert.equal(waitIn("resets in 45m"), 0.75 * HOUR);
  assert.equal(waitIn("Your weekly limit resets in 3 days"), 72 * HOUR);
  assert.equal(waitIn("Try again in 90 days"), 7 * 24 * HOUR);
  assert.equal(waitIn("Usage limit reached"), null);
});

test("a time of day that a company names is kept to, and said to the owner in place of its offer to buy more", () => {
  const now = new Date(2026, 11, 31, 16, 30), at = (words: string): string | null => { const d = opensAt(words, now); return d === null ? null : `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}`; };
  assert.equal(at("purchase more credits or try again at 7:11 PM."), "2026-12-31 19:11");
  assert.equal(at("try again at 9:05 AM."), "2027-1-1 9:5");
  assert.equal(at("try again at Jan 3rd, 2027 12:00 AM."), "2027-1-3 0:0");
  assert.equal(at("resets Jan 2 at 3pm"), "2027-1-2 15:0");
  assert.equal(at("Your limit resets 3pm"), "2027-1-1 15:0");
  assert.equal(at("resets at 18:00"), "2026-12-31 18:0");
  assert.equal(at("try again at 4:29 PM"), "2026-12-31 16:31", "just gone by, so it opens now");
  for (const none of ["Try again later", "try again in 5 minutes", "try again after 30 minutes", "resets 5", "try again at 25:00", "resets at 13pm", "resets 3pm (Mars/Olympus)", "try again at Feb 31 3pm", "resets Mar 30 at 3pm", "Upgrade 3:15 PM"]) assert.equal(at(none), null, none);
  const e = new DoorError("limit", "You've hit your usage limit. Upgrade to Pro (https://plans.example), visit https://plans.example to purchase more credits or try again at 7:11 PM.");
  assert.equal(failureWords(e, "Strong", now), "Strong's limit is reached. It opens at 19:11.");
  assert.match(failureWords(new DoorError("limit", "Limit reached. Buy more."), "Strong", now), /^Strong says a limit has been reached\. .* It said: "Limit reached\. Buy more\."$/);
});

test("AGNTI leaves it alone until the time that was named, and not an hour", () => {
  const book = new UseBook(mkdtempSync(join(tmpdir(), "agnti-use-")), () => new Date(2026, 11, 31, 16, 30));
  book.limit("tool:one", "try again at 7:11 PM.");
  assert.equal(new Date(book.rest("tool:one")!.until).getTime(), new Date(2026, 11, 31, 19, 11).getTime());
});

test("a plan that is used up is told from a key that is wrong", () => {
  const spent = new ModelError("refused", "x", 403, "no_providers_available: credits are used up until your next billing cycle");
  const wrong = new ModelError("refused", "x", 403, "forbidden");
  assert.deepEqual([spent.status, usedUp(spent), usedUp(wrong)], [403, true, false]);
  assert.match(failureWords(spent, "Pass"), /used up/);
  assert.match(failureWords(wrong, "Pass"), /refused the key/);
});

test("the local AI is not counted, a stopped answer is no fault, and a broken file begins again", async () => {
  const k = kit();
  const local = { ...k.ai, outside: false };
  assert.equal(k.book.counted(local, "jobs"), local);
  k.box.say = new DoorError("busy");
  await assert.rejects(k.ask(k.book.counted(k.ai, "you")));
  assert.equal(k.book.week("tool:one").asked, 0);
  k.box.say = new Error("no");
  await assert.rejects(k.ask(k.book.counted(k.ai, "you")));
  assert.deepEqual([k.book.week("tool:one").asked, k.book.week("tool:one").failed], [1, 1]);
  writeFileSync(join(k.dir, "ais", "use.json"), "{", { mode: 0o600 });
  assert.equal(new UseBook(k.dir, () => k.box.now).share, 50);
  assert.equal(worth({ in: 1000, cached: 5000, out: 100 }), 2400);
});

test("the page says what takes most, and what to do about it", async () => {
  const k = kit();
  const jobs = [{ id: 1, title: "News", chatId: "a", paused: false }, { id: 2, title: "Prices", chatId: "b", paused: false }, { id: 3, title: "Old", chatId: "c", paused: false }];
  const d = { use: k.book, ais: { get: () => ({ tools: { one: { name: "One" } }, keyed: [] }) }, standing: { list: () => jobs, unread: (id: number) => (id === 3 ? UNREAD_MOST : 0) } } as never;
  for (let i = 0; i < 30; i++) await k.ask(k.book.counted(k.ai, "jobs", 1));
  await k.ask(k.book.counted(k.ai, "jobs", 2));
  k.box.say = new Error("no");
  for (let i = 0; i < 20; i++) await assert.rejects(k.ask(k.book.counted(k.ai, "you")));
  const v = useView(d);
  assert.deepEqual(v.jobs.map((j) => [j.title, j.took]), [["News", 30], ["Prices", 1], ["Old", 0]]);
  assert.equal(v.advice.length, 3);
  assert.match(v.advice.join("\n"), /“Old” waits[\s\S]*“News” took 30 of the 31[\s\S]*20 of the 51 times One/);
  assert.equal((await useRoute(d, "PUT", "/api/use", async () => ({ share: 7 })))!.status, 400);
  assert.equal(((await useRoute(d, "PUT", "/api/use", async () => ({ share: 100 })))!.body as { share: number }).share, 100);
});

test("a weekly limit is not asked about again in an hour, and the last word stays known until it answers", async () => {
  const k = kit();
  k.box.say = new DoorError("limit", "Weekly usage limit reached.");
  await assert.rejects(k.ask(k.book.counted(k.ai, "you")));
  assert.equal((k.book.may(k.ai) as { waitMs: number }).waitMs, 12 * HOUR);
  k.box.now = new Date(k.box.now.getTime() + 13 * HOUR);
  assert.equal(k.book.may(k.ai).ok, true);
  assert.equal(k.book.rest("tool:one"), null);
  assert.ok(k.book.limited("tool:one") !== null);
  k.box.say = "Back.";
  await k.ask(k.book.counted(k.ai, "you"));
  assert.equal(k.book.limited("tool:one"), null);
});

test("the moment itself, where a company told it, counts before the words about it, by whatever clock they are", () => {
  const now = new Date("2026-12-31T22:09:50Z");
  assert.equal(opensAt("You've hit your 5-hour limit · resets 7:09pm (America/New_York) (again at 2027-01-01T00:09:50.000Z)", now)?.toISOString(), "2027-01-01T00:09:50.000Z");
  assert.equal(opensAt("limit (again at 2029-01-01T00:09:50.000Z)", now), null, "further off than any plan's window");
  assert.equal(opensAt("limit (again at 2026-12-31T22:09:00.000Z)", now)?.toISOString(), "2026-12-31T22:10:50.000Z", "just gone by: in a minute");
});

test("an AI that rests by a guess is asked again when its company says that it opens, sooner or later", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-use-"));
  try {
    const at = new Date("2026-12-31T22:00:00Z"), book = new UseBook(dir, () => at), until = () => book.limited("tool:x")!.until;
    book.limit("tool:x", "weekly limit reached");
    const guess = until();
    book.limit("tool:x", "weekly limit reached");
    assert.equal(until(), guess, "said twice, it does not rest twice as long");
    book.limit("tool:x", "limit (again at 2026-12-31T23:30:00.000Z)");
    assert.equal(until(), "2026-12-31T23:30:00.000Z");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
