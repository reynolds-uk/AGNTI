// A question that was asked in Chat, made a standing job: what the job takes from it, and when the answer is its first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RecordStore } from "../src/record/record.ts";
import { answerTurn, createChatState, keptFor } from "../src/chat/route.ts";
import { answerSource } from "../src/chat/keep.ts";
import { material, saveBrief } from "../src/brief/project-brief.ts";
import type { TurnBy } from "../src/chat/conversations.ts";
import type { TurnFile } from "../src/chat/files.ts";
import { StandingStore } from "../src/standing/store.ts";
import { SavedOnce } from "../src/record/saved-once.ts";
import { WorkLine } from "../src/work/line.ts";
import { StandingRunner } from "../src/standing/runner.ts";
import { standingRoute } from "../src/standing/routes.ts";
import { activitySince } from "../src/attention/activity.ts";
import type { Answerer, Chosen } from "../src/ais/answerer.ts";
import type { AiStore } from "../src/ais/store.ts";

const ASK = "What changed at the three cafes?";
function kit() {
  const box = { now: new Date(2026, 11, 29, 8, 10), model: "big", calendars: [] as string[] };
  const store = new RecordStore({ path: ":memory:", now: () => box.now.toISOString() });
  const chat = createChatState({});
  chat.calendar = () => ({ ids: box.calendars, events: [], partial: false, old: null });
  const asked: string[] = [];
  const named = (id: string): Chosen => !id.startsWith("tool:") ? { ok: false, id, name: "Gone", reason: "Gone." } : { ok: true, answerer: {
    id, name: "Strong AI", outside: true, notes: true, web: true, model: box.model, pictures: false, words: () => "no",
    async *stream(m) { asked.push(JSON.stringify(m)); yield "The grill has closed."; },
  } satisfies Answerer };
  const jobs = new StandingStore(store.db, () => box.now);
  const runner = new StandingRunner({ line: new WorkLine(null), store, chat, jobs, named, paid: async () => "nothing more", tell: () => {} });
  const ais = { get: () => ({ chat: "tool:strong", keyed: [], tools: { strong: { model: null, notes: true }, other: { model: null, notes: true } } }) } as unknown as AiStore;
  const call = (method: string, path: string, body: Record<string, unknown> = {}) => standingRoute({ store, chat, jobs, runner, ais, named }, method, path, async (keys) => Object.keys(body).find((k) => !keys.includes(k)) ?? body) as Promise<{ status: number; body: any }>;
  const kept = keptFor(chat, store);
  const by = (web: boolean, more: Partial<TurnBy> = {}): TurnBy => ({ id: "tool:strong", name: "Strong AI", model: "big", notes: !web, ...(web ? { web: true as const } : {}), ...more });
  const say = (o: { ask?: string; by?: TurnBy; project?: number | null; sources?: number[]; earlier?: number[]; files?: TurnFile[]; calendars?: string[]; also?: number; chatId?: string; state?: "done" | "stopped" } = {}): number => {
    const id = kept.ask(o.chatId ?? "talk", o.ask ?? ASK, o.by ?? by(true), o.project ?? null, (o.sources ?? []).map((s, i) => ({ n: i + 1, id: s })), null, o.earlier, o.files, [], o.calendars, o.also ?? null)!;
    kept.end(id, o.state ?? "done", "Quayside has cut its prices.");
    return id;
  };
  const make = (turnId: number, more: Record<string, unknown> = {}) => call("POST", "/api/standing", { ask: ASK, web: true, every: "week", day: 1, hour: 7, minute: 0, ai: "tool:strong", from: { chatId: "talk", turnId }, ...more });
  const from = async (turnId: number) => (await call("GET", `/api/standing/from/talk/${turnId}`)).body.from;
  return { box, store, chat, asked, jobs, runner, call, named, kept, by, say, make, from };
}

test("an answer from the web is the first of its job: nothing is asked now, and the next run is told of it", async () => {
  const k = kit();
  const turn = k.say();
  assert.deepEqual(await k.from(turn), { chatId: "talk", turnId: turn, ask: ASK, project: null, ai: "tool:strong", aiName: "Strong AI", web: true, follows: false, first: null, files: [], told: [], earlier: false, counts: true });
  const made = await k.make(turn);
  assert.equal(made.status, 201);
  assert.deepEqual([k.runner.running, k.asked.length], [null, 0]);
  const job = k.jobs.list()[0]!;
  assert.deepEqual([made.body.made, job.nextRunAt, job.problem], [job.id, new Date(2027, 0, 4, 7).toISOString(), null]);
  assert.deepEqual(activitySince(k.store.db, null, new Date(2027, 0, 1).toISOString()), [], "it was read already, so it is no news");
  assert.equal(k.kept.title(job.chatId), ASK);
  k.box.now = new Date(2027, 0, 4, 7);
  k.runner.tick();
  await k.runner.settled();
  assert.match(k.asked[0]!, /Quayside has cut its prices/);
  assert.match(k.asked[0]!, /Write only what is new since then/);
  assert.deepEqual(k.kept.turns(job.chatId).map((t) => t.answer), ["Quayside has cut its prices.", "The grill has closed."]);
  assert.equal(k.kept.turns("talk").length, 1, "the conversation it came from is as it was");
  k.store.close();
});

test("an answer from notes takes what it rests on along, so it closes when a note is taken back", async () => {
  const k = kit();
  const project = k.store.addProject("Cafe", "work");
  const note = k.store.save({ kind: "note", text: "The rent is SECRET.", origin: "said", sourceId: k.store.addSource({ kind: "conversation", title: "x" }), projectId: project, confidential: false }).id;
  const turn = k.say({ by: k.by(false), project, sources: [note] });
  assert.equal((await k.from(turn)).counts, true);
  await k.make(turn, { web: false, projectId: project });
  const copy = k.kept.turns(k.jobs.list()[0]!.chatId)[0]!;
  assert.deepEqual([copy.sources, copy.projectId, copy.by.notes], [[{ n: 1, id: note }], project, true]);
  k.store.retract(note, 600);
  assert.equal((await k.from(turn)).counts, false);
  k.box.now = new Date(2027, 0, 4, 7);
  k.runner.tick();
  await k.runner.settled();
  assert.doesNotMatch(k.asked[0]!, /Quayside has cut its prices/);
  k.store.close();
});

test("anything the job would not have, or would have done otherwise, and it writes its own first answer", async () => {
  const file: TurnFile = { name: "menu.txt", type: "text", words: "x" };
  const cases: [string, (k: ReturnType<typeof kit>) => number, Record<string, unknown>?][] = [
    ["a file", (k) => k.say({ files: [file] })], ["earlier turns", (k) => k.say({ earlier: [k.say({ ask: "Which cafes are there?" })] })], ["stopped halfway", (k) => k.say({ state: "stopped" })],
    ["another model", (k) => { const t = k.say(); k.box.model = "bigger"; return t; }], ["another AI", (k) => k.say(), { ai: "tool:other" }], ["other words", (k) => k.say(), { ask: `${ASK} In one line.` }],
    ["notes in place of the web", (k) => k.say(), { web: false }], ["another place", (k) => k.say({ project: k.store.addProject("Cafe", "work") })],
    ["a calendar that was switched off", (k) => k.say({ by: k.by(false), calendars: ["cal-a"] }), { web: false }], ["an AI that saw no notes", (k) => k.say({ by: k.by(false, { notes: false }) }), { web: false }],
  ];
  for (const [what, turn, more] of cases) {
    const k = kit();
    const made = await k.make(turn(k), more);
    assert.deepEqual([made.status, made.body.started], [201, true], what);
    await k.runner.settled();
    assert.equal(k.asked.length, 1, what);
    assert.doesNotMatch(k.asked[0]!, /Quayside has cut/, what);
    k.store.close();
  }
});

test("a calendar the job is told of too does not stand in the way", async () => {
  const k = kit();
  k.box.calendars = ["cal-a"];
  const turn = k.say({ by: k.by(false), calendars: ["cal-a"] });
  assert.deepEqual([(await k.from(turn)).told, (await k.from(turn)).counts], [[], true]);
  k.box.calendars = [];
  assert.deepEqual([(await k.from(turn)).told, (await k.from(turn)).counts], [["calendar"], false]);
  k.store.close();
});

test("the first question goes with it only when this AI was asked it in the same way", async () => {
  const then = (k: ReturnType<typeof kit>) => k.say({ ask: "And the price of a flat white?" });
  for (const [what, first, want] of [
    ["the same", {}, ASK], ["notes before the web", { notes: true }, null], ["another AI", { ai: true }, null], ["with a file", { file: true }, null],
  ] as const) {
    const k = kit();
    const o = first as { notes?: true; ai?: true; file?: true };
    k.say({ by: k.by(o.notes !== true, o.ai ? { id: "tool:other" } : {}), ...(o.file ? { files: [{ name: "a", type: "text" as const, words: "b" }] } : {}) });
    const from = await k.from(then(k));
    assert.deepEqual([from.follows, from.first], [true, want], what);
    assert.equal((await k.from(then(k))).first, null, "the question right before it is another one");
    k.store.close();
  }
});

test("no second job is made of the same words, but the same words from Work or in another place are another job", async () => {
  const k = kit();
  const turn = k.say();
  const one = (await k.make(turn)).body.made;
  const again = await k.make(turn, { ask: `  ${ASK.toUpperCase().replace("?", "")} ` });
  assert.deepEqual([again.status, again.body.made, again.body.had, k.jobs.list().length], [200, one, true, 1]);
  await k.make(turn, { projectId: k.store.addProject("Cafe", "work") });
  await k.runner.settled();
  assert.equal(k.jobs.list().length, 2);
  await k.make(turn, { from: undefined });
  await k.runner.settled();
  assert.equal(k.jobs.list().length, 3);
  k.store.close();
});

test("a second opinion begins its own job, and stands alone there", async () => {
  const k = kit();
  const first = k.say({ by: k.by(true, { id: "tool:other", name: "Other AI" }) });
  const second = k.say({ also: first });
  assert.equal((await k.from(second)).ai, "tool:strong");
  await k.make(second);
  assert.equal(k.kept.turns(k.jobs.list()[0]!.chatId)[0]!.also, null);
  assert.equal(k.asked.length, 0);
  k.store.close();
});

test("an answer that is gone, or a place that makes no sense, is refused in plain words", async () => {
  const k = kit();
  assert.deepEqual((await k.call("GET", "/api/standing/from/talk/9")).status, 404);
  for (const from of ["talk", { chatId: "talk" }, { chatId: "talk", turnId: "1" }, { chatId: "talk", turnId: 1, more: 1 }, null]) assert.equal((await k.make(1, { from })).status, 400, JSON.stringify(from));
  assert.equal((await k.make(99)).status, 201, "a job can be made of the words when the answer was deleted meanwhile");
  await k.runner.settled();
  assert.equal(k.asked.length, 1);
  k.store.close();
});

test("in the job's own conversation a second AI is not told what repeats the answer it was made from", async () => {
  const k = kit(), src = k.store.addSource({ kind: "conversation", title: "x" }), p = k.store.addProject("Harbour Cafe", "work");
  const note = k.store.save({ kind: "note", text: "The cafes changed in May", origin: "said", sourceId: src, projectId: p }).id;
  const turn = k.say({ by: k.by(false), project: p, sources: [note] });
  const from = answerSource(k.store, k.kept, { conversationId: "talk", turnId: turn }); assert.ok(from.ok);
  k.store.save({ kind: "note", text: "KEPT-FIRST the cafes changed prices", origin: "inferred", sourceId: k.store.addSource(from.source), projectId: p });
  const second = answerSource(k.store, k.kept, { conversationId: "talk", turnId: k.say({ by: k.by(false, { id: "tool:other", name: "Other" }), project: p, sources: [note], also: turn }) }); assert.ok(second.ok);
  k.store.save({ kind: "note", text: "KEPT-SECOND the cafes changed hands", origin: "inferred", sourceId: k.store.addSource(second.source), projectId: p });
  saveBrief(k.store, p, { id: "local", name: "", model: null }, [{ part: "now", text: "BRIEF-OF-FIRST the cafes", items: [note], turns: [turn] }],
    material("Harbour Cafe", "today", [], [], [{ id: turn, at: "today", asked: ASK, answer: "Prices." }], 1_000, { item: note, turn }), k.box.now.toISOString());
  await k.make(turn, { web: false, projectId: p });
  const chatId = k.jobs.list()[0]!.chatId, copy = k.kept.turns(chatId)[0]!, other = k.named("tool:other");
  assert.ok(other.ok);
  await answerTurn(k.chat, k.store, other.answerer, { question: ASK, conversationId: chatId, place: p, instead: null, files: [], lane: "running", also: copy.id }, () => {});
  assert.match(k.asked.at(-1)!, /changed in May/);
  assert.doesNotMatch(k.asked.at(-1)!, /KEPT-FIRST|KEPT-SECOND|BRIEF-OF-FIRST|Quayside/);
});

// Fault: the answer to "Start it" was lost on the way, the owner pressed it again, and the same job then ran twice every week.
test("the same press sent again, after its answer was lost, makes no second job", async () => {
  const k = kit();
  const saved = new SavedOnce();
  const press = (id: string, hour = 7) => standingRoute({ store: k.store, chat: k.chat, jobs: k.jobs, runner: k.runner, ais: { get: () => ({ chat: "tool:strong", keyed: [], tools: { strong: { model: null, notes: true } } }) } as unknown as AiStore, named: k.named,
    once: { find: (b) => saved.find(id, b), keep: (b, job) => saved.keep(id, b, job) } }, "POST", "/api/standing", async () => ({ ask: ASK, web: true, every: "week", day: 1, hour, minute: 0, ai: "tool:strong" }));
  const first = await press("press-number-1");
  await k.runner.settled();
  const again = await press("press-number-1");
  assert.deepEqual([first!.status, again!.status, (again!.body as { made: number }).made, k.jobs.list().length], [201, 200, (first!.body as { made: number }).made, 1]);
  await press("press-number-2");
  await k.runner.settled();
  assert.equal(k.jobs.list().length, 2, "a new press is a new job");
  k.jobs.end((first!.body as { made: number }).made);
  await press("press-number-1");
  await k.runner.settled();
  assert.equal(k.jobs.list().length, 2, "one that was ended since is made anew");
  await Promise.all([press("press-number-3", 9), press("press-number-3", 9)]);
  await k.runner.settled();
  assert.equal(k.jobs.list().length, 3, "both at once are one");
  k.store.close();
});
