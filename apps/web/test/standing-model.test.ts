import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_FORM, STARTERS, able, aiFor, bodyOf, howWords, noneWords, onceAt, onceWords, parseStanding, readsWords, rowWords, stateWords } from "../src/standing-model.ts";
import type { StandingAi, StandingJob } from "../src/standing-model.ts";
import { readChatLink, routeFromAddress } from "../src/route-model.ts";

const NOW = new Date(2026, 11, 29, 16, 30);
const iso = (d: number, h: number, m = 0, month = 11): string => new Date(2026, month, d, h, m).toISOString();
const job = (more: Partial<StandingJob> = {}): StandingJob => ({ id: 1, title: "Rivals", ask: "What changed?", project: null, web: true, when: "Every Monday at 07:00", ai: "tool:strong", aiName: "Strong AI", chatId: "standing-1", nextRunAt: iso(35, 7), paused: false, lastAt: iso(29, 16), problem: null, running: false, ...more });
const ais: StandingAi[] = [{ id: "local", name: "Local AI", web: false, notes: true, outside: false }, { id: "a", name: "Strong AI", web: true, notes: false, outside: true }];

test("how a job stands is said in one line", () => {
  assert.deepEqual(stateWords(job(), NOW), { words: "Last ran today at 16:00. Next on Monday the 4th at 07:00.", bad: false });
  assert.equal(stateWords(job({ nextRunAt: iso(30, 7), lastAt: iso(28, 7) }), NOW).words, "Last ran yesterday at 07:00. Next tomorrow at 07:00.");
  assert.deepEqual(stateWords(job({ problem: "Its limit is reached.", nextRunAt: null }), NOW), { words: "It did not work today at 16:00. Its limit is reached. It does not run by itself until it has worked once. Press Run now to try again.", bad: true });
  assert.match(stateWords(job({ problem: "No." }), NOW).words, /No\. AGNTI tries again on Monday the 4th at 07:00\.$/);
  assert.match(stateWords(job({ problem: "No.", nextRunAt: iso(29, 16, 20) }), NOW).words, /No\. AGNTI tries again as soon as it can\.$/);
  assert.match(stateWords(job({ problem: "No.", paused: true }), NOW).words, /No\. It is paused, and does not run until you let it\.$/);
  assert.equal(stateWords(job({ nextRunAt: iso(28, 7) }), NOW).words, "Last ran today at 16:00. It was due yesterday at 07:00, and runs as soon as it can.");
  assert.equal(onceWords([job()]), "It runs once now, so you can see what it gives. When it has worked once, it runs by itself.");
  assert.match(onceWords([job({ running: true })]), /^Another one is running, so it runs once when that is done/);
  assert.match(stateWords(job({ running: true, problem: "x" }), NOW).words, /working on it now/);
  assert.match(stateWords(job({ paused: true }), NOW).words, /^Paused/);
  assert.match(stateWords(job({ nextRunAt: null, lastAt: null }), NOW).words, /has not run yet/);
  assert.equal(howWords(job()), "Every Monday at 07:00, from the web");
  assert.deepEqual([rowWords(job(), NOW).words, rowWords(job({ paused: true }), NOW).words], [stateWords(job(), NOW).words.replace(/\. Next .*$/, ""), stateWords(job({ paused: true }), NOW).words]);
});

test("only an AI that can do the job is offered, Chat's first", () => {
  assert.deepEqual(able(ais, true).map((a) => a.id), ["a"]);
  assert.equal(aiFor({ ais, chat: "a" }, { web: false, ai: "" }), "local");
  assert.equal(aiFor({ ais, chat: "a" }, { web: true, ai: "local" }), "a");
  assert.equal(aiFor({ ais: [], chat: "a" }, { web: true, ai: "" }), "");
  assert.equal(noneWords({ ais, canWeb: [] }, true), null);
  assert.match(noneWords({ ais: [ais[0]!], canWeb: ["Strong AI"] }, true)!, /Strong AI can: connect it/);
  assert.match(noneWords({ ais: [ais[1]!], canWeb: [] }, false)!, /may read your notes/);
  assert.match(readsWords(ais, "a", true), /none of your notes/);
  assert.match(readsWords(ais, "local", false), /nothing leaves it/);
});

test("the form becomes a request, or says what is missing", () => {
  const form = { ...EMPTY_FORM, ask: " What changed? " };
  assert.deepEqual(bodyOf(form, "a"), { ok: true, body: { ask: "What changed?", web: false, every: "week", day: 1, hour: 7, minute: 0, projectId: null, ai: "a" } });
  assert.equal((bodyOf({ ...form, every: "month", date: "28" }, "a") as { body: { day: number } }).body.day, 28);
  for (const [more, ai, field] of [[{ ask: "" }, "a", "ask"], [{ time: "" }, "a", "time"], [{}, "", "ai"]] as const) {
    const r = bodyOf({ ...form, ...more }, ai);
    assert.equal(!r.ok && r.field, field);
  }
  const unfinished = STARTERS.find((s) => s.form.web)!;
  assert.equal(bodyOf({ ...form, ask: unfinished.ask }, "a").ok, false, "the names are still to be filled in");
});

test("what the server says is read with care, and a conversation has an address", () => {
  assert.equal(parseStanding({ jobs: 1 }), null);
  const read = parseStanding({ jobs: [{ id: 1, title: "Rivals" }, { id: "x" }], ais: [{ id: "a", name: "A" }, {}], chat: "a", made: 1, started: true })!;
  assert.deepEqual([read.jobs.length, read.jobs[0]!.chatId, read.ais.length, read.made], [1, null, 1, 1]);
  assert.equal(readChatLink("/chat/standing-1a"), "standing-1a");
  assert.equal(readChatLink("/chat/../x"), null);
  assert.deepEqual(routeFromAddress("/chat/standing-1a"), { kind: "tab", tab: "chat", path: "/chat/standing-1a" });
  assert.equal(routeFromAddress("/chat/").kind, "not-found");
});

test("something that is done once says which day that is, and afterwards that it is done", () => {
  const now = new Date(2026, 11, 30, 21, 0), form = { ...EMPTY_FORM, ask: "Read it all.", every: "once" as const };
  assert.match(onceAt({ ...form, time: "22:00" }, now)!, /^It is done today at 22:00,/);
  assert.match(onceAt({ ...form, time: "05:00" }, now)!, /^It is done tomorrow at 05:00,/);
  assert.equal(onceAt({ ...form, every: "day" }, now), null);
  const job = parseStanding({ jobs: [{ id: 1, title: "Night", rule: { every: "once", day: null, hour: 22, minute: 0 }, nextRunAt: new Date(2026, 11, 30, 22).toISOString() }], ais: [] })!.jobs[0]!;
  assert.equal(stateWords(job, now).words, "It is done today at 22:00.");
  assert.match(stateWords({ ...job, nextRunAt: null, lastAt: now.toISOString() }, now).words, /^Done\./);
});
