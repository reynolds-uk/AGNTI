import { test } from "node:test";
import assert from "node:assert/strict";
import { RecordStore } from "../src/record/record.ts";
import { bringInNotes } from "../src/packs/bring-in.ts";
import { dayOf, projectsNamed, wholePicture } from "../src/chat/whole-picture.ts";
import type { PictureOptions } from "../src/chat/whole-picture.ts";
import { buildMessages } from "../src/chat/prompt.ts";
import { Conversations } from "../src/chat/conversations.ts";

const PLAN = `# The harbour cafe

## Summary

The kitchen is finished and the front is not.

## Where it stands

| Job | State today | What is left |
|---|---|---|
| Kitchen | Finished | |
| Front window | Glass ordered | Fit it when the glass comes |
| Licence | Waiting on the council | A visit on the 9th of January |

## The plan to opening day

1. **Fit the window.** Two people, half a day.
2. **Pass the visit.** The council sends one inspector.
3. **Train the staff.** Three evenings.
4. **Open.** Friends first, then everybody.

## Risks

- The glass comes late.
- Somebody opens first across the road.

- [x] Buy the coffee machine
- [ ] Choose the cups
`;

const NOW = new Date("2026-12-29T14:00:00");
const LOCAL = { id: "local", name: "", model: null, notes: true };
function cafe(at = "2026-12-28T10:00:00"): { store: RecordStore; id: number } {
  const store = new RecordStore({ path: ":memory:", now: () => new Date(at).toISOString() });
  const { body } = bringInNotes(store, { projectName: "Harbour Cafe", life: "work", confidential: false, files: [{ name: "plan.md", text: PLAN }] });
  return { store, id: (body as { projectId: number }).projectId };
}
const ask = (store: RecordStore, question: string, more: Partial<PictureOptions> = {}) => wholePicture(store, { question, projectId: null, who: LOCAL, words: 6_000, now: NOW, ...more });

test("questions that share no word with a note are answered from where things stand", () => {
  const { store } = cafe();
  const wanted: [string, string[]][] = [
    ["Where did we get to?", ["The kitchen is finished", "Waiting on the council"]],
    ["What did we get done yesterday?", ["Yesterday: kept", "from plan.md"]],
    ["What is the plan to opening day?", ["Fit the window", "Pass the visit", "Train the staff", "Friends first"]],
    ["Is the licence through?", ["Waiting on the council"]],
    ["What could go wrong?", ["The glass comes late", "across the road"]],
    ["What is left to buy?", ["To do: Choose the cups", "Done: Buy the coffee machine"]],
  ];
  for (const words of [600, 6_000]) for (const [q, want] of wanted) {
    const { text } = ask(store, q, { words });
    for (const w of want) assert.ok(text.includes(w), `${q} (${words}): ${w}\n${text}`);
  }
  store.close();
});

test("each source has one number, and each number in it is a source", () => {
  const { store } = cafe();
  const p = ask(store, "What is the plan?");
  assert.deepEqual(p.sources.map((s) => s.n), p.sources.map((_, i) => i + 1));
  assert.equal(new Set(p.sources.map((s) => s.id)).size, p.sources.length);
  for (const m of p.text.matchAll(/^\[(\d+)\]/gm)) assert.ok(p.sources[Number(m[1]) - 1]);
  assert.match(p.text, /ABOUT Harbour Cafe\n[\s\S]*From plan\.md, under "Where it stands", yesterday:/);
  assert.match(ask(store, "Is the licence through?").text, /From plan\.md, under "Where it stands", in Harbour Cafe, yesterday:/);
  store.close();
});

test("the words allowed are kept to, however much there is", () => {
  const { store, id } = cafe();
  const src = store.addSource({ kind: "conversation", title: "Said in the app", content: "x" });
  for (let i = 0; i < 400; i++) store.save({ kind: "note", text: `Order number ${i} is for the window table and has ten plates in it.`, origin: "said", sourceId: src, projectId: id });
  for (const words of [50, 300, 600, 2_000, 6_000]) for (const q of ["Where are we?", "Which order has plates?", "What about the glass?"]) {
    const p = ask(store, q, { words });
    assert.ok(p.words <= words, `${p.words} of ${words}`);
    assert.equal(p.text.split(/\s+/).filter(Boolean).length, p.words);
  }
  // What was asked about comes in, though four hundred newer notes stand before it.
  assert.match(ask(store, "When does the glass come?", { words: 600 }).text, /Glass ordered/);
  store.close();
});

test("a confidential, replaced or taken-back item is never in it", () => {
  const { store, id } = cafe();
  const src = store.addSource({ kind: "conversation", title: "Said in the app", content: "x" });
  const add = (text: string, confidential = false) => store.save({ kind: "decision", text, origin: "said", sourceId: src, projectId: id, confidential });
  add("The rent is SECRET-ONE.", true);
  const old = add("We open on a SECRET-TWO.");
  store.supersede(old.id, { kind: "decision", text: "We open on a Friday.", origin: "said", sourceId: src, projectId: id });
  const back = add("The cups are SECRET-THREE.");
  store.retract(back.id, 60 * 60 * 24 * 365);
  for (const q of ["Where are we?", "What is the rent?", "When do we open?", "secret one two three"]) assert.doesNotMatch(ask(store, q).text, /SECRET/);
  assert.match(ask(store, "When do we open?").text, /We open on a Friday/);
  store.close();
});

test("a question that names a project is answered from it alone, and the one talked about before is kept in mind", () => {
  const { store } = cafe();
  const bikes = store.addProject("Bike Hire", "work");
  const src = store.addSource({ kind: "conversation", title: "Said in the app", content: "x" });
  store.save({ kind: "note", text: "Ten bikes are in the shed.", origin: "said", sourceId: src, projectId: bikes });
  assert.doesNotMatch(ask(store, "How is bikehire going?").text, /council/);
  assert.match(ask(store, "How is bikehire going?").text, /ABOUT Bike Hire[\s\S]*Ten bikes/);
  assert.doesNotMatch(ask(store, "And what is next?", { before: ["Tell me about Bike Hire", "Is that all?"] }).text, /council/);
  assert.match(ask(store, "How are things?").text, /THE OWNER'S PROJECTS\n(?:- .*\n)*- Bike Hire, last changed/);
  assert.doesNotMatch(ask(store, "How are things?", { projectId: bikes }).text, /council/);
  store.close();
});

test("a project's name is known however it is written, and not inside another word", () => {
  const list = [{ id: 1, name: "Neat Side" }, { id: 2, name: "seed.vc" }, { id: 3, name: "Art" }, { id: 4, name: "AB" }];
  assert.deepEqual(projectsNamed(list, "what about neatside?"), [1]);
  assert.deepEqual(projectsNamed(list, "What about Neat-Side pricing"), [1]);
  assert.deepEqual(projectsNamed(list, "the seedvc paper"), [2]);
  assert.deepEqual(projectsNamed(list, "seed.vc and neat side"), [1, 2]);
  assert.deepEqual(projectsNamed(list, "a smart start, party ab"), []);
});

test("what was talked about with another AI is not told to this one", () => {
  const { store, id } = cafe();
  const kept = new Conversations(store, () => new Date("2026-12-29T09:00:00").toISOString());
  const other = { id: "tool:other", name: "Other AI", model: "m1", notes: true };
  const turn = kept.ask("a", "Should I sell my car?", other, id, [], null)!;
  kept.end(turn, "done", "Yes.");
  assert.doesNotMatch(ask(store, "What did we do today?", { projectId: id, who: { id: "key-aaaaaaaaaa", name: "New AI", model: "m1", notes: true } }).text, /sell my car/);
  assert.match(ask(store, "What did we do today?", { projectId: id, who: other }).text, /Today: talked about "Should I sell my car\?"/);
  assert.match(ask(store, "What did we do today?", { projectId: id }).text, /talked about "Should I sell my car\?"/);
  // The conversation that is being had is no news to anybody.
  assert.doesNotMatch(ask(store, "What did we do today?", { projectId: id, chatId: "a" }).text, /sell my car/);
  store.close();
});

test("a conversation begun with one AI is not told to the next by its name", () => {
  const { store, id } = cafe();
  const kept = new Conversations(store, () => new Date("2026-12-29T09:00:00").toISOString());
  const strong = { id: "tool:strong", name: "Strong AI", model: "m1", notes: true };
  kept.end(kept.ask("a", "Should I sell my car?", { ...strong, id: "tool:other" }, id, [], null)!, "done", "Yes.");
  kept.end(kept.ask("a", "And when?", strong, id, [], null)!, "done", "Soon.");
  assert.doesNotMatch(ask(store, "What did we do today?", { projectId: id, who: strong }).text, /sell my car/);
  assert.match(ask(store, "What did we do today?", { projectId: id }).text, /sell my car/);
  store.close();
});

test("an old note is found however many are newer, and a project that holds one is not called empty", () => {
  const { store } = cafe("2026-06-01T10:00:00");
  const other = store.addProject("Bike Hire", "work");
  const src = store.addSource({ kind: "conversation", title: "Said in the app", content: "x" });
  store.db.exec("BEGIN");
  const put = store.db.prepare("INSERT INTO records (project_id, kind, text, origin, source_id, valid_from, imported_at) VALUES (?, 'note', ?, 'said', ?, '2026-12-01', '2026-12-01T10:00:00.000Z')");
  for (let i = 0; i < 6_000; i++) put.run(other, `Bike number ${i} is oiled.`, src);
  store.db.exec("COMMIT");
  assert.match(ask(store, "When does the glass come?").text, /Glass ordered/);
  assert.match(ask(store, "How are things?").text, /Harbour Cafe, last changed the 1st of June/);
  store.close();
});

test("a full week says something of today, the newest first, with no heading over nothing", () => {
  const { store, id } = cafe("2026-06-01T10:00:00");
  let at = 0;
  const kept = new Conversations(store, () => new Date(Date.parse("2026-12-29T08:00:00") - (at++) * 3_600_000).toISOString());
  for (let i = 0; i < 30; i++) { const c = `talk-${i}`; kept.end(kept.ask(c, `A question about the front of the shop and what it should look like, number ${i}`, LOCAL, id, [], null)!, "done", "So."); }
  const { text } = ask(store, "What did we do today?", { projectId: id, words: 300 });
  const lines = text.split("\n");
  assert.match(lines[lines.indexOf("LATELY") + 1]!, /^- Today: talked about "A question about the front/);
  store.close();
});

test("writing without spaces keeps to the room as well", () => {
  const { store, id } = cafe();
  const src = store.addSource({ kind: "conversation", title: "Said in the app", content: "x" });
  for (let i = 0; i < 60; i++) store.save({ kind: "note", text: "字".repeat(9_000), origin: "said", sourceId: src, projectId: id });
  assert.ok(ask(store, "Where are we?", { words: 600 }).text.length <= 6_700);
  store.close();
});

test("with nothing kept there is nothing to say, and days are said as people say them", () => {
  const store = new RecordStore({ path: ":memory:" });
  assert.deepEqual(ask(store, "Where are we?"), { text: "", sources: [], words: 0, budget: 6_000, rests: [], calendars: [] });
  store.close();
  assert.deepEqual(["2026-12-29T01:00:00", "2026-12-28T23:59:00", "2026-12-22T10:00:00", "2025-03-01T10:00:00", "nonsense"].map((d) => dayOf(d, NOW)),
    ["today", "yesterday", "the 22nd of December", "the 1st of March 2025", "a day not known"]);
});

test("somebody who has just begun is known by the names of the projects, though nothing is kept in them", () => {
  const store = new RecordStore({ path: ":memory:" });
  const id = store.addProject("Harbour Cafe", "work"); store.addProject("Field guide", "work");
  const pack = ask(store, "What should I look at first?");
  assert.match(pack.text, /THE OWNER'S PROJECTS\n- (?:Field guide|Harbour Cafe), nothing kept yet\.\n- /);
  assert.doesNotMatch(pack.text, /^ABOUT/m, "no heading over nothing");
  assert.match(buildMessages("What should I look at first?", pack, []).at(-1)!.content, /Harbour Cafe, nothing kept yet[\s\S]*Question: What should I look at first\?$/, "it is told, though no note goes with it");
  assert.equal(ask(store, "What is the capital of France?").text, "", "a question about something else names nobody's projects");
  for (const o of [{ projectId: id }, {}]) assert.match(ask(store, "Where did we get to on Harbour Cafe?", o).text, /ABOUT Harbour Cafe: one of the owner's projects\. Nothing is kept about it yet\./);
  store.close();
});
