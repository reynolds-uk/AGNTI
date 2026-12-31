import { test } from "node:test";
import assert from "node:assert/strict";
import { RecordStore } from "../src/record/record.ts";
import { createChatState, handleChat, keptFor } from "../src/chat/route.ts";
import { StandingStore } from "../src/standing/store.ts";
import { WorkLine } from "../src/work/line.ts";
import { StandingRunner } from "../src/standing/runner.ts";
import { standingRoute } from "../src/standing/routes.ts";
import { activitySince } from "../src/attention/activity.ts";
import type { Answerer, Chosen, Paid } from "../src/ais/answerer.ts";
import type { AiStore } from "../src/ais/store.ts";
import type { UseBook } from "../src/ais/use.ts";
import type { ProofBook } from "../src/ais/proof.ts";

function kit({ line = new WorkLine(null), ...more }: { use?: UseBook; proof?: ProofBook; line?: WorkLine } = {}) {
  const box = { now: new Date(2026, 11, 29, 16, 30), say: "It is quiet." as string | Error, plan: "nothing more" as Paid, notes: true, web: true, hold: null as Promise<void> | null };
  const store = new RecordStore({ path: ":memory:", now: () => box.now.toISOString() });
  const src = store.addSource({ kind: "conversation", title: "Said in the app", content: "x" });
  const chat = createChatState({});
  const asked: { system: string; all: string; web: boolean }[] = [];
  const told: string[] = [];
  const opened: string[] = [];
  const named = (id: string): Chosen => id !== "tool:strong" ? { ok: false, id, name: "Gone", reason: "It is not connected any more." } : { ok: true, answerer: {
    id, name: "Strong AI", outside: true, notes: box.notes, web: box.web, model: "big", pictures: false, words: () => "Strong AI says no.",
    async *stream(m, signal, web) {
      asked.push({ system: m[0]!.content, all: JSON.stringify(m), web: web === true });
      yield "It ";
      await (box.hold === null ? null : Promise.race([box.hold, new Promise<void>((ok) => { signal.addEventListener("abort", () => ok()); })]));
      if (box.say instanceof Error) throw box.say;
      yield box.say.slice(3);
    },
  } satisfies Answerer };
  const jobs = new StandingStore(store.db, () => box.now);
  const runner = new StandingRunner({ line, store, chat, jobs, named, ...more, paid: async () => box.plan, tell: (went, job) => { told.push(`${went}: ${job.title}`); opened.push(job.chatId); } });
  const ais = { get: () => ({ chat: "tool:strong", keyed: [], tools: { strong: { model: null, notes: true } } }) } as unknown as AiStore;
  const call = (method: string, path: string, body: Record<string, unknown> = {}) => standingRoute({ store, jobs, runner, ais, named, chat }, method, path, async (keys) => Object.keys(body).find((k) => !keys.includes(k)) ?? body) as Promise<{ status: number; body: any }>;
  const make = (more: Record<string, unknown> = {}) => call("POST", "/api/standing", { ask: "What changed at the three cafes?", every: "week", day: 1, hour: 7, minute: 0, ai: "tool:strong", ...more });
  const note = (text: string, projectId: number | null = null) => store.save({ kind: "note", text, origin: "said", sourceId: src, projectId, confidential: false }).id;
  return { box, store, chat, asked, told, opened, jobs, runner, call, make, note, turns: (id: string) => keptFor(chat, store).turns(id) };
}

test("a job runs once when it is made, and only then takes its place in the week", async () => {
  const k = kit();
  const made = await k.make();
  assert.equal(made.status, 201);
  assert.equal(made.body.started, true);
  assert.deepEqual([made.body.jobs[0].running, made.body.jobs[0].nextRunAt, made.body.jobs[0].when], [true, null, "Every Monday at 07:00"]);
  await k.runner.settled();
  const job = k.jobs.list()[0]!;
  assert.equal(job.nextRunAt, new Date(2027, 0, 4, 7).toISOString());
  assert.equal(k.turns(job.chatId)[0]!.answer, "It is quiet.");
  assert.equal(keptFor(k.chat, k.store).title(job.chatId), "What changed at the three cafes?");
  assert.deepEqual(k.told, ["ready: What changed at the three cafes?"]);
  k.store.close();
});

test("one whose first run did not work never starts by itself, until a run has worked", async () => {
  const k = kit();
  k.box.say = new Error("no");
  await k.make();
  await k.runner.settled();
  let job = k.jobs.list()[0]!;
  assert.deepEqual([job.nextRunAt, job.problem], [null, "Strong AI says no."]);
  k.box.now = new Date(2027, 5, 1);
  k.runner.tick();
  assert.equal(k.runner.running, null);
  k.box.say = "It is quiet.";
  assert.equal((await k.call("POST", `/api/standing/${job.id}/run`)).status, 202);
  await k.runner.settled();
  job = k.jobs.list()[0]!;
  assert.deepEqual([job.problem, job.nextRunAt !== null], [null, true]);
  k.store.close();
});

test("it runs when its time comes, knows what it said before, and makes up a missed time once", async () => {
  const k = kit();
  await k.make();
  await k.runner.settled();
  k.runner.tick();
  assert.equal(k.runner.running, null);
  k.box.now = new Date(2027, 0, 20, 9);
  k.box.say = "It opened a shop.";
  k.runner.tick();
  assert.notEqual(k.runner.running, null);
  await k.runner.settled();
  k.runner.tick();
  assert.equal(k.runner.running, null, "three Mondays were missed, and it runs once");
  assert.equal(k.asked.length, 2);
  assert.match(k.asked[1]!.all, /It is quiet\./);
  assert.match(k.asked[1]!.all, /Write only what is new since then/);
  assert.equal(k.jobs.list()[0]!.nextRunAt, new Date(2027, 0, 25, 7).toISOString());
  k.store.close();
});

test("a job that looks on the web is given none of the owner's notes", async () => {
  const k = kit();
  const id = k.store.addProject("Cafe", "work");
  k.note("The cafes pay SECRET rent.", id);
  await k.make({ projectId: id });
  await k.runner.settled();
  assert.match(k.asked[0]!.all, /SECRET/);
  assert.equal(k.asked[0]!.web, false);
  await k.make({ web: true, projectId: id });
  await k.runner.settled();
  assert.doesNotMatch(k.asked[1]!.all, /SECRET/);
  assert.equal(k.asked[1]!.web, true);
  assert.equal(k.turns(k.jobs.list().find((j) => j.web)!.chatId)[0]!.by.notes, false);
  k.store.close();
});

test("only an AI that costs nothing more, and that can do the job, is taken, when it is made and each time it runs", async () => {
  const k = kit();
  k.box.plan = "by use";
  assert.match((await k.make()).body.error, /cannot see or stop what it costs/);
  k.box.plan = "nothing more"; k.box.web = false;
  assert.match((await k.make({ web: true })).body.error, /cannot look at the web/);
  k.box.web = true; k.box.notes = false;
  assert.match((await k.make()).body.error, /may not read your notes/);
  assert.equal((await k.make({ ai: "key-aaaa" })).status, 400);
  assert.equal(k.jobs.list().length, 0);
  k.box.notes = true;
  await k.make();
  await k.runner.settled();
  k.box.plan = "by use";
  k.box.now = new Date(2027, 0, 4, 7, 1);
  k.runner.tick();
  await k.runner.settled();
  assert.equal(k.asked.length, 1, "it was not asked");
  assert.match(k.jobs.list()[0]!.problem!, /cannot see or stop what it costs/);
  assert.equal(k.jobs.list()[0]!.nextRunAt, new Date(2027, 0, 11, 7).toISOString(), "it is tried again at its next time");
  k.store.close();
});

test("what it wrote waits to be read until its conversation is opened", async () => {
  const k = kit();
  await k.make();
  await k.runner.settled();
  const job = k.jobs.list()[0]!;
  const later = new Date(2027, 0, 2).toISOString();
  const news = () => activitySince(k.store.db, new Date(2027, 0, 1).toISOString(), later).map((e) => [e.kind, e.title, e.opens]);
  assert.deepEqual(news(), [["job-finished", job.title, `/chat/${job.chatId}`]]);
  k.jobs.seen(job.chatId);
  assert.deepEqual(news(), []);
  k.store.close();
});

test("one that did not work says so with the rest of the news", async () => {
  const k = kit();
  k.box.say = new Error("no");
  await k.make();
  await k.runner.settled();
  assert.deepEqual(activitySince(k.store.db, null, k.box.now.toISOString()).map((e) => [e.kind, e.opens]), [["job-stopped", "/work"]]);
  k.store.close();
});

test("the owner can go on asking in Chat while a job is written, but not in the job's own conversation", async () => {
  const k = kit();
  let go = (): void => {};
  k.box.hold = new Promise((ok) => { go = ok; });
  await k.make();
  while (k.chat.standing === undefined || k.chat.standing.text === "") await new Promise((ok) => setImmediate(ok));
  assert.equal(k.chat.busy.size, 0);
  const job = k.jobs.list()[0]!;
  k.chat.pick = () => ({ ok: true, id: "tool:strong", name: "Strong AI", answerer: { id: "tool:strong", name: "Strong AI", outside: true, notes: true, model: null, pictures: false, words: () => "no", async *stream() { yield "Yes."; } } }) as unknown as Chosen;
  const ask = async (conversationId: string): Promise<{ status: number; text: string }> => {
    const out = { status: 0, text: "" };
    const res = { headersSent: false, writableEnded: false, on() {}, writeHead(s: number) { out.status = s; this.headersSent = true; return this; }, write(t: string) { out.text += t; return true; }, end(t?: string) { out.text += t ?? ""; this.writableEnded = true; } };
    await handleChat({ req: {} as never, store: k.store, chat: k.chat }, { question: "And now?", conversationId }, res as never);
    return out;
  };
  assert.match((await ask("another-one")).text, /Yes\./);
  assert.match((await ask(job.chatId)).text, /busy/);
  assert.equal((await k.call("POST", `/api/standing/${job.id}/run`)).status, 202, "it is running already");
  go();
  await k.runner.settled();
  assert.equal(k.turns(job.chatId).length, 1);
  k.store.close();
});

test("pausing, going on and ending", async () => {
  const k = kit();
  await k.make();
  await k.runner.settled();
  const id = k.jobs.list()[0]!.id;
  await k.call("POST", `/api/standing/${id}/pause`);
  k.box.now = new Date(2027, 0, 4, 8);
  k.runner.tick();
  assert.equal(k.runner.running, null);
  await k.call("POST", `/api/standing/${id}/resume`);
  k.runner.tick();
  assert.equal(k.runner.running, null, "a time that passed while it was paused is not made up");
  const chat = k.jobs.list()[0]!.chatId;
  await k.call("POST", `/api/standing/${id}/end`);
  assert.equal(k.jobs.list().length, 0);
  assert.equal(k.turns(chat).length, 1, "its answers stay");
  assert.equal((await k.call("POST", `/api/standing/${id}/run`)).status, 404);
  k.store.close();
});

test("ending one that is running stops it, and closing AGNTI puts it off by an hour", async () => {
  const k = kit();
  k.box.hold = new Promise(() => {});
  await k.make();
  while (k.chat.standing === undefined || k.chat.standing.text === "") await new Promise((ok) => setImmediate(ok));
  await k.call("POST", `/api/standing/${k.jobs.list()[0]!.id}/end`);
  await k.runner.settled();
  assert.equal(k.jobs.list().length, 0);
  k.box.hold = null;
  await k.make();
  await k.runner.settled();
  k.box.hold = new Promise(() => {});
  k.box.now = new Date(2027, 0, 4, 7);
  k.runner.tick();
  while (k.chat.standing === undefined || k.chat.standing.text === "") await new Promise((ok) => setImmediate(ok));
  assert.equal(k.jobs.due(), null, "its next time is written down before the answer is there");
  k.runner.stop();
  k.chat.standing!.cut();
  await k.runner.settled();
  assert.equal(k.jobs.due(), null, "it does not start again at once, however often AGNTI does");
  k.jobs.cut();
  k.box.now = new Date(2027, 0, 4, 8);
  assert.match(k.jobs.due()!.problem!, /restarted/, "it is tried once more, an hour later");
  k.store.close();
});

test("a request that makes no sense is refused in plain words", async () => {
  const k = kit();
  for (const bad of [{ ask: " " }, { every: "hour" }, { hour: 25 }, { every: "week", day: null }, { projectId: 99 }, { title: "x".repeat(81) }, { web: "yes" }, { more: 1 }]) {
    const answer = await k.make(bad);
    assert.ok(answer.status === 400 || answer.status === 404, JSON.stringify(bad));
  }
  assert.equal((await k.call("POST", "/api/standing/9/run")).status, 404);
  assert.equal(k.jobs.list().length, 0);
  k.store.close();
});

test("a job is called by its first sentence, or by the name it is given", async () => {
  const k = kit();
  for (const [ask, title, name] of [["What changed at these companies? Look at prices: One, Two and Three", undefined, "What changed at these companies?"], ["Tell me what is new.\nIn full.", undefined, "Tell me what is new"], ["No. Look again at everything", undefined, "No. Look again at everything"], ["What changed?", " Rivals ", "Rivals"]] as const) {
    await k.make({ ask, ...(title === undefined ? {} : { title }) });
    await k.runner.settled();
    assert.equal(k.jobs.list().find((j) => j.ask === ask)!.title, name);
  }
  k.store.close();
});

test("when the program that runs the AI is away, it is tried again soon and said once; a run that failed is tried once more in an hour", async () => {
  const k = kit();
  await k.make();
  await k.runner.settled();
  const at = (h: number, m: number): Date => new Date(2027, 0, 4, h, m);
  const run = async (): Promise<string | null> => { k.runner.tick(); await k.runner.settled(); return k.jobs.list()[0]!.nextRunAt; };
  k.box.now = at(7, 0); k.box.plan = "away";
  assert.equal(await run(), at(7, 10).toISOString());
  k.box.now = at(7, 10);
  assert.equal(await run(), at(7, 20).toISOString());
  assert.equal(k.told.filter((t) => t.startsWith("failed")).length, 1);
  k.box.now = at(7, 20); k.box.plan = "nothing more";
  assert.equal(await run(), new Date(2027, 0, 11, 7).toISOString());
  assert.equal(k.jobs.list()[0]!.problem, null);
  k.box.now = new Date(2027, 0, 11, 7); k.box.say = new Error("limit");
  assert.equal(await run(), new Date(2027, 0, 11, 8).toISOString());
  k.box.now = new Date(2027, 0, 11, 8);
  assert.equal(await run(), new Date(2027, 0, 18, 7).toISOString());
  k.box.now = new Date(2027, 0, 11, 9);
  assert.equal(await run(), new Date(2027, 0, 18, 7).toISOString());
  k.box.plan = "signed out";
  assert.match((await k.make()).body.error, /signed out/);
  k.box.plan = "away";
  assert.match((await k.make()).body.error, /could not be reached\. Try again in a moment\.$/, "it was not made, so nothing tries by itself");
  k.store.close();
});

test("a job that never worked does not say that it tries again, and the notice opens the conversation that was written in", async () => {
  const k = kit();
  k.box.say = new Error("no");
  await k.make();
  await k.runner.settled();
  k.box.plan = "away";
  await k.call("POST", `/api/standing/${k.jobs.list()[0]!.id}/run`);
  await k.runner.settled();
  let job = k.jobs.list()[0]!;
  assert.deepEqual([job.nextRunAt, job.problem], [null, "The program that runs Strong AI could not be reached."]);
  k.box.plan = "nothing more"; k.box.say = "It is quiet.";
  const { chatId } = job;
  const { id } = k.store.db.prepare("SELECT id FROM chat_turns WHERE chat_id = ? LIMIT 1").get(chatId) as { id: number };
  const columns = (k.store.db.prepare("PRAGMA table_info(chat_turns)").all() as { name: string }[]).map((c) => c.name).filter((c) => c !== "id").join(", ");
  for (let i = 0; i < 199; i++) k.store.db.exec(`INSERT INTO chat_turns (${columns}) SELECT ${columns} FROM chat_turns WHERE id = ${id}`);
  await k.call("POST", `/api/standing/${job.id}/run`);
  await k.runner.settled();
  job = k.jobs.list()[0]!;
  assert.notEqual(job.chatId, chatId, "the old one was full");
  assert.equal(k.opened.at(-1), job.chatId);
  k.store.close();
});

test("however often AGNTI goes down halfway, a job is asked once more and then waits for its next time", async () => {
  const k = kit();
  await k.make();
  await k.runner.settled();
  k.box.now = new Date(2027, 0, 4, 7);
  // It is begun, and nothing more is written: not even the question.
  k.jobs.take(k.jobs.due()!);
  assert.equal(k.jobs.list()[0]!.problem, null, "while it is being done there is nothing to tell");
  assert.deepEqual(activitySince(k.store.db, new Date(2026, 11, 29).toISOString(), k.box.now).filter((e) => e.kind === "job-stopped"), []);
  k.jobs.cut();
  let job = k.jobs.list()[0]!;
  assert.deepEqual([job.nextRunAt, job.problem], [new Date(2027, 0, 4, 8).toISOString(), "AGNTI was restarted while this was being done."]);
  k.box.now = new Date(2027, 0, 4, 8);
  k.jobs.take(k.jobs.due()!);
  k.jobs.cut();
  job = k.jobs.list()[0]!;
  assert.equal(job.nextRunAt, new Date(2027, 0, 11, 7).toISOString());
  // Nothing is ever written down at the end, and AGNTI stays up.
  k.jobs.ran(job.id, null, null);
  const ran = k.jobs.ran.bind(k.jobs);
  k.jobs.ran = () => { throw new Error("the disk is full"); };
  const before = k.asked.length;
  for (let h = 7; h < 20; h++) { k.box.now = new Date(2027, 0, 11, h); k.runner.tick(); await k.runner.settled(); }
  assert.equal(k.asked.length - before, 2);
  k.jobs.ran = ran;
  k.jobs.seen(k.jobs.list()[0]!.chatId);
  k.box.now = new Date(2027, 0, 18, 7);
  k.runner.tick();
  await k.runner.settled();
  assert.deepEqual([k.jobs.list()[0]!.problem, k.jobs.list()[0]!.nextRunAt], [null, new Date(2027, 0, 25, 7).toISOString()]);
  k.store.close();
});

test("two AGNTIs on one record do not both do a job, and a clock that is wrong neither repeats nor loses one", async () => {
  const k = kit();
  await k.make({ every: "day", day: undefined });
  await k.runner.settled();
  k.box.now = new Date(2026, 11, 30, 7);
  const job = k.jobs.due()!;
  assert.deepEqual([k.jobs.take(job).ok, k.jobs.take(job).ok], [true, false]);
  k.store.db.prepare("UPDATE standing_jobs SET next_run_at = ?, problem = NULL").run(job.nextRunAt);
  // Put back by twenty seconds while it is asked.
  k.box.hold = new Promise((ok) => { setImmediate(() => { k.box.now = new Date(2026, 11, 30, 6, 59, 40); ok(); }); });
  k.runner.tick();
  await k.runner.settled();
  assert.equal(k.jobs.list()[0]!.nextRunAt, new Date(2026, 11, 31, 7).toISOString());
  // Years ahead for one run, and then right again.
  k.box.hold = null;
  k.box.now = new Date(2036, 0, 1, 8);
  k.runner.tick();
  await k.runner.settled();
  k.box.now = new Date(2026, 11, 31, 6);
  k.runner.tick();
  assert.equal(k.jobs.list()[0]!.nextRunAt, new Date(2026, 11, 31, 7).toISOString());
  k.store.close();
});

test("what the owner typed or added in the conversation of a web job is not in its next run", async () => {
  const k = kit();
  await k.make({ web: true });
  await k.runner.settled();
  const { chatId } = k.jobs.list()[0]!;
  const kept = keptFor(k.chat, k.store);
  const by = { id: "tool:strong", name: "Strong AI", model: "big", notes: false };
  const typed = kept.ask(chatId, "Our PRIVATE offer is 40,000", by, null, [], null, [], [{ name: "offer.txt", type: "text", words: "HIDDEN words" }])!;
  kept.end(typed, "done", "A PRIVATE offer, noted.");
  // Tried again in Chat, after that: it was shown what was typed.
  const again = kept.ask(chatId, "What changed at the three cafes?", by, null, [], null, [typed])!;
  kept.end(again, "done", "Nothing, and your PRIVATE offer stands.");
  await k.call("POST", `/api/standing/${k.jobs.list()[0]!.id}/run`);
  await k.runner.settled();
  assert.match(k.asked.at(-1)!.all, /It is quiet/, "it knows what it said before");
  assert.doesNotMatch(k.asked.at(-1)!.all, /PRIVATE|HIDDEN/);
  k.store.close();
});

test("the next time, a job on the notes is told what was kept since its last answer", async () => {
  const k = kit(), id = k.store.addProject("Harbour Cafe");
  k.note("The kitchen is finished.", id);
  await k.make({ ask: "What needs me this week?" });
  await k.runner.settled();
  assert.doesNotMatch(k.asked[0]!.all, /SINCE your last answer/, "the first time there is no last answer");
  const job = k.jobs.list()[0]!, again = async (): Promise<string> => { await k.call("POST", `/api/standing/${job.id}/run`); await k.runner.settled(); return k.asked.at(-1)!.all; };
  // The clock of the notes is the kit's, and the answer's is the real one.
  k.box.now = new Date(Date.now() - 60_000);
  assert.match(await again(), /NO NOTE THAT BEARS ON THIS WAS KEPT SINCE your last answer, which was given today\./);
  k.box.now = new Date(Date.now() + 60_000);
  k.note("The glass is late.", id);
  assert.match(await again(), /KEPT SINCE your last answer, which was given today\. Start with what matters of it:\\n- Harbour Cafe, note: The glass is late\. \[1\]/);
  k.store.close();
});

test("a job that asks of something else is not told of what was kept", async () => {
  const k = kit();
  await k.make({ ask: "What is the weather in Leeds?" });
  await k.runner.settled();
  k.box.now = new Date(Date.now() + 60_000);
  k.note("My son is ill.", k.store.addProject("Home"));
  const id = k.jobs.list()[0]!.id, again = async (): Promise<string> => { await k.call("POST", `/api/standing/${id}/run`); await k.runner.settled(); return k.asked.at(-1)!.all; };
  assert.doesNotMatch(await again(), /My son/);
  k.note("In Leeds the weather is of no use to the roofers before March.");
  const all = await again();
  assert.match(all, /KEPT SINCE[^"]*Leeds the weather/);
  assert.doesNotMatch(all, /My son/);
  k.store.close();
});

test("a job whose answers nobody reads waits, and goes on when one is read", async () => {
  const k = kit();
  await k.make();
  await k.runner.settled();
  const week = async (n: number): Promise<void> => { k.box.now = new Date(2027, 0, 4 + 7 * n, 7); k.runner.tick(); await k.runner.settled(); };
  await week(0); await week(1);
  assert.equal(k.asked.length, 3);
  await week(2); await week(3);
  assert.equal(k.asked.length, 3);
  const job = k.jobs.list()[0]!;
  assert.match(job.problem!, /have not been read/);
  assert.equal(k.told.filter((t) => t.startsWith("failed")).length, 0);
  // The owner's own press is always done.
  assert.equal((await k.call("POST", `/api/standing/${job.id}/run`)).status, 202);
  await k.runner.settled();
  assert.equal(k.asked.length, 4);
  k.jobs.seen(k.jobs.list()[0]!.chatId);
  await week(4);
  assert.equal(k.asked.length, 5);
  k.store.close();
});

test("what the owner starts is done by an AI that is not proven or is used up, and what starts by itself waits", async () => {
  const say = { use: true, proof: false }, wait = (words: string) => ({ ok: false as const, words, waitMs: 60_000 });
  const k = kit({
    use: { may: () => (say.use ? { ok: true } : wait("Used up.")), counted: (by: Answerer) => by } as unknown as UseBook,
    proof: { may: () => { if (!say.use) throw new Error("not tested when it is used up"); return say.proof ? { ok: true } : wait("Tested first."); } } as unknown as ProofBook,
  });
  await k.make();
  await k.runner.settled();
  assert.equal(k.asked.length, 1);
  k.box.now = new Date(2027, 0, 4, 7);
  k.runner.tick();
  await k.runner.settled();
  assert.deepEqual([k.asked.length, k.jobs.list()[0]!.problem, k.jobs.list()[0]!.nextRunAt], [1, "Tested first.", new Date(2027, 0, 4, 7, 1).toISOString()]);
  say.use = false;
  k.box.now = new Date(2027, 0, 4, 7, 1);
  k.runner.tick();
  await k.runner.settled();
  assert.equal(k.jobs.list()[0]!.problem, "Used up.");
  Object.assign(say, { use: true, proof: true });
  k.box.now = new Date(2027, 0, 4, 7, 2);
  k.runner.tick();
  await k.runner.settled();
  assert.deepEqual([k.asked.length, k.jobs.list()[0]!.problem], [2, null]);
  k.store.close();
});

test("a second one waits its turn, can be stopped in the line, and is run when the first is done", async () => {
  const k = kit();
  let go = (): void => {};
  k.box.hold = new Promise((ok) => { go = ok; });
  await k.make();
  await k.make({ ask: "What did the baker say?" });
  await k.make({ ask: "What did the miller say?" });
  const [cafes, baker, miller] = ["What changed at the three cafes?", "What did the baker say?", "What did the miller say?"].map((ask) => k.jobs.list().find((j) => j.ask === ask)!.id);
  assert.deepEqual([k.runner.running, k.runner.waits(baker!), k.runner.waits(miller!)], [cafes, true, true]);
  assert.equal((await k.call("POST", `/api/standing/${baker}/stop`)).body.jobs.find((j: any) => j.id === baker).waiting, false);
  go();
  await k.runner.settled();
  assert.equal(k.runner.running, miller, "the next in the line begins by itself");
  await k.runner.settled();
  assert.equal(k.jobs.get(baker!)!.lastAt, null);
  assert.notEqual(k.jobs.get(miller!)!.nextRunAt, null);
  k.store.close();
});

test("stopping one before its AI was asked asks nothing", async () => {
  const k = kit();
  await k.make();
  k.runner.halt(k.jobs.list()[0]!.id);
  await k.runner.settled();
  assert.deepEqual([k.asked.length, k.jobs.list()[0]!.problem], [0, "It was stopped before it was done."]);
  k.store.close();
});

test("one that is there can be changed: what it does, when and by whom", async () => {
  const k = kit();
  await k.make();
  await k.runner.settled();
  const id = k.jobs.list()[0]!.id, path = `/api/standing/${id}/change`;
  const body = { ask: "What changed at the two cafes?", every: "day", hour: 6, minute: 30, projectId: null, ai: "tool:strong" };
  const r = await k.call("POST", path, body);
  assert.deepEqual([r.status, r.body.jobs[0].title, r.body.jobs[0].when, r.body.jobs[0].rule], [200, "What changed at the two cafes?", "Every day at 06:30", { every: "day", day: null, hour: 6, minute: 30 }]);
  assert.equal(k.jobs.get(id)!.nextRunAt, new Date(2026, 11, 30, 6, 30).toISOString());
  for (const bad of [{ ...body, ask: " " }, { ...body, hour: 25 }, { ...body, ai: "tool:other" }, { ...body, projectId: "x" }, { ...body, web: true }]) assert.notEqual((await k.call("POST", path, bad)).status, 200, JSON.stringify(bad));
  assert.equal(k.jobs.get(id)!.ask, "What changed at the two cafes?");
  k.store.close();
});

test("one whose time had come and is paused with everything runs by itself again, with all that is looked at first", async () => {
  const line = new WorkLine(null);
  let may = 0;
  const k = kit({ proof: { may: () => { may += 1; return { ok: true }; } } as unknown as ProofBook, line });
  await k.make();
  await k.runner.settled();
  k.box.now = new Date(2027, 0, 4, 7, 1);
  k.runner.tick();
  line.hold("2027-01-04T07:01:00.000Z");
  k.runner.hold();
  await k.runner.settled();
  assert.deepEqual([k.asked.length, may, line.waiting.length], [1, 0, 0]);
  k.runner.tick();
  assert.equal(k.runner.running, null, "nothing starts while everything is paused");
  line.hold(null);
  k.runner.tick();
  await k.runner.settled();
  assert.deepEqual([k.asked.length, may], [2, 1]);
  k.store.close();
});

test("one that is done once waits for its time, is done then and never again, and is gone when it has been read", async () => {
  const k = kit();
  const at = new Date(k.box.now.getTime() + 2 * 3_600_000);
  const made = await k.make({ every: "once", day: undefined, hour: at.getHours(), minute: at.getMinutes() });
  assert.equal(made.status, 201);
  assert.match(made.body.jobs[0].when, /^Once, at \d\d:\d\d$/);
  assert.equal(k.runner.running, null, "nothing is asked before its time");
  k.runner.tick();
  assert.deepEqual([k.runner.running, k.asked.length], [null, 0]);
  k.box.now = new Date(at.getTime() + 60_000);
  k.runner.tick();
  await k.runner.settled();
  let job = k.jobs.list()[0]!;
  assert.deepEqual([k.asked.length, job.nextRunAt, job.problem, k.told.length], [1, null, null, 1]);
  assert.match(k.asked[0]!.system, /done once and read later/);
  k.box.now = new Date(at.getTime() + 25 * 3_600_000);
  k.runner.tick();
  assert.equal(k.runner.running, null);
  assert.equal(k.jobs.unread(job.id), 1);
  // Done again with another time, it waits again.
  assert.equal((await k.call("POST", `/api/standing/${job.id}/change`, { ask: job.ask, title: "", projectId: null, every: "once", hour: 23, minute: 30, ai: "tool:strong" })).status, 200);
  job = k.jobs.list()[0]!;
  assert.ok(job.nextRunAt !== null);
  k.jobs.seen(job.chatId);
  assert.equal(k.jobs.list().length, 1, "one that still waits stays when its conversation is opened");
  k.box.now = new Date(Date.parse(job.nextRunAt!) + 1_000);
  k.runner.tick();
  await k.runner.settled();
  k.jobs.seen(job.chatId);
  assert.deepEqual(k.jobs.list(), []);
  assert.equal(k.turns(job.chatId).length, 2, "what it wrote stays in Chat");
  k.store.close();
});

test("one that is done once and does not work is tried again an hour later, and then says so and stays", async () => {
  const k = kit();
  k.box.say = new Error("no");
  const at = new Date(k.box.now.getTime() + 3_600_000);
  await k.make({ every: "once", day: undefined, hour: at.getHours(), minute: at.getMinutes() });
  for (const later of [0, 61, 122, 24 * 60 + 5]) { k.box.now = new Date(at.getTime() + later * 60_000 + 1_000); k.runner.tick(); await k.runner.settled(); }
  const job = k.jobs.list()[0]!;
  assert.deepEqual([k.asked.length, job.nextRunAt, job.problem], [2, null, "Strong AI says no."]);
  k.jobs.seen(job.chatId);
  assert.equal(k.jobs.list().length, 1);
  k.store.close();
});

test("one that is done once keeps its time when the owner tried it before and it did not work, and is not done again for a new name", async () => {
  const k = kit(), at = new Date(k.box.now.getTime() + 5 * 3_600_000);
  await k.make({ every: "once", day: undefined, hour: at.getHours(), minute: at.getMinutes() });
  const set = k.jobs.list()[0]!;
  k.box.say = new Error("no");
  await k.call("POST", `/api/standing/${set.id}/run`);
  await k.runner.settled();
  assert.equal(k.jobs.list()[0]!.nextRunAt, set.nextRunAt);
  k.box.say = "It is quiet.";
  k.box.now = new Date(at.getTime() + 1_000);
  k.runner.tick();
  await k.runner.settled();
  assert.deepEqual([k.jobs.list()[0]!.nextRunAt, k.jobs.list()[0]!.problem], [null, null]);
  await k.call("POST", `/api/standing/${set.id}/change`, { ask: set.ask, title: "A better name", projectId: null, every: "once", hour: at.getHours(), minute: at.getMinutes(), ai: "tool:strong" });
  assert.deepEqual([k.jobs.list()[0]!.title, k.jobs.list()[0]!.nextRunAt], ["A better name", null]);
  k.store.close();
});
