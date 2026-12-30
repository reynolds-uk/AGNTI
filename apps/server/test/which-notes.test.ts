// Which notes go with a question: what somebody with nine ventures asks, and what has to arrive for an answer to be right.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RecordStore } from "../src/record/record.ts";
import { bringInNotes } from "../src/packs/bring-in.ts";
import { Conversations } from "../src/chat/conversations.ts";
import { material, saveBrief } from "../src/brief/project-brief.ts";
import type { BriefLine } from "../src/brief/project-brief.ts";
import { wholePicture } from "../src/chat/whole-picture.ts";
import { markPromiseDone } from "../src/record/promise-actions.ts";

const NOW = new Date("2026-12-29T09:00:00");
const LOCAL = { id: "local", name: "", model: null, notes: true };
type Kind = "note" | "decision" | "commitment" | "fact";
interface Venture { name: string; life?: "personal"; ago: number; file?: string; said?: [Kind, string][]; brief?: [BriefLine["part"], string][] }

const log = (title: string, lines: number): string => {
  const who = ["Priya", "Tomos", "Agnes", "the warehouse", "Dilip"], what = ["asked about the spring box", "sent new photos of the tins", "found crushed boxes again", "thinks the ribbon looks cheap", "was off that day", "counted the shelf", "changed the tape"];
  return `# ${title}\n\n${Array.from({ length: lines }, (_, i) => `- ${who[i % 5]} ${what[(i * 3 + Math.floor(i / 7)) % 7]}, entry ${i + 1}`).join("\n")}\n`;
};
/** The one kept last stands last, and its log alone is longer than all that may be sent. */
const VENTURES: Venture[] = [
  { name: "Wharf Lettings", ago: 40, file: "# Lettings\n\n- Flat 2 pays 875 pounds a month\n- Insurance for both flats is 610 pounds a year\n- The boiler man has not rung back about Flat 1\n\n## To do\n- [ ] Renew the gas certificate by the 11th of January\n", said: [["commitment", "Give the tenant in Flat 2 an answer about the dog by the 20th of December."]] },
  { name: "Loft conversion", life: "personal", ago: 30, file: "Went with Brannock, 48,500 pounds, nine weeks.\n\nThe party wall letter has not been sent yet.\n\nThe budget is 50,000 pounds and that is the limit.\n", said: [["note", "Brannock can start on the 16th of February, someone cancelled."]] },
  { name: "Tidewatch app", ago: 20, file: "# Tidewatch\n\n| Piece | State | Owner |\n|---|---|---|\n| Water quality feed | Broken since the 11th of December, waiting for the agency | Kofi |\n| Payments | Done, not switched on | me |\n\n- Kofi is paid until the end of January, 2 days a week\n- 212 people are on the waiting list\n", said: [["commitment", "Send the swimming clubs an answer about free places by the 20th of January."], ["decision", "The app is free for three spots and 2.50 pounds a month for more."], ["fact", "Hosting costs 38 pounds a month."]], brief: [["now", "The app is ready apart from the water quality feed."], ["stuck", "The feed waits for the agency's new format."]] },
  { name: "Allotment", life: "personal", ago: 15, said: [["note", "Plot 14b, the key is under the water butt."], ["commitment", "Pay the rent of the plot by the 22nd of December."]] },
  { name: "Saltmarsh Bakery", ago: 10, file: "# Bakery\n\n- Turnover in November was 31,200 pounds\n- The rent on Quay Street goes to 1,600 pounds a month from March\n- The insurance is 95 pounds a month\n\n## From the meeting with Ines, 19 December\n\nInes is keen on the Mill Lane unit and looks round it on the 6th of January. I said ok to look, no more than that.\n\n## To do\n- [ ] Ring the credit union\n", said: [["decision", "We will not open a second shop in 2027. The van comes first."], ["commitment", "Tell Mr Oduya whether we renew the lease by the 10th of January."], ["note", "The van is off the road with its gearbox, the garage says three weeks."]], brief: [["now", "The shop earns well and the van comes next."], ["stuck", "The van is at the garage until its gearbox comes."], ["next", "Answer Mr Oduya about the lease."]] },
  { name: "Charity auction", life: "personal", ago: 6, file: "# Auction\n\n- Saturday the 20th of March 2027 in the village hall\n- 23 lots so far, we want 40\n- The caterer, Olu, has not answered two messages\n- The raffle licence is still with the council\n", said: [["commitment", "Send the printer the list of lots by the 26th of February."]] },
  { name: "Consulting for Northgate", ago: 3, file: "# Northgate\n\n- The day rate is 700 pounds\n- Invoice 14 for 4,200 pounds is not paid yet\n- Maud signs off the budget\n", said: [["commitment", "Promised Maud a one-page summary of the audit."], ["note", "Northgate asked for four days in January."]] },
  { name: "Book club site", ago: 2, said: [["note", "The domain runs out on the 3rd of February."], ["decision", "No forum on the site, a mailing list does."]] },
  { name: "Leaf & Tin", ago: 0, file: `${log("Tea box log", 900)}\n## Subscribers\n- 397 subscribers on the 20th of December\n- The insurance for the stock is 48 pounds a month\n\n## Decisions\n- The price stays at 18 pounds a box until April\n\n## To do\n- [ ] Tell Hartwell Print we are leaving by the 12th of January\n` },
];

function ventures(): RecordStore {
  let at = 0;
  const store = new RecordStore({ path: ":memory:", now: () => new Date(NOW.getTime() - 3_600_000 - at * 86_400_000).toISOString() });
  for (const v of VENTURES) {
    at = v.ago;
    if (v.file !== undefined) bringInNotes(store, { projectName: v.name, life: v.life ?? "work", confidential: false, files: [{ name: `${v.name.toLowerCase().replace(/\W+/g, "-")}.md`, text: v.file }] });
    const projectId = store.listProjects().find((p) => p.name === v.name)?.id ?? store.addProject(v.name, v.life ?? "work");
    const src = store.addSource({ kind: "conversation", title: "Said in AGNTI" });
    for (const [kind, text] of v.said ?? []) store.save({ kind, text, origin: "said", sourceId: src, projectId });
    if (v.brief !== undefined) {
      const items = store.listProjectItems(projectId).map((i) => i.id);
      saveBrief(store, projectId, { id: "local", name: "", model: null }, v.brief.map(([part, text]) => ({ part, text, items: [items[0]!], turns: [] })), material(v.name, "today", [], [], [], 1_000, { item: items[0]!, turn: 0 }), NOW.toISOString());
    }
  }
  return store;
}

const LATE = ["- Was due the 20th of December, Wharf Lettings: Give the tenant in Flat 2 an answer about the dog", "- Was due the 22nd of December, Allotment: Pay the rent of the plot"], SOON = ["- Due the 10th of January 2027, Saltmarsh Bakery: Tell Mr Oduya", "- Due the 11th of January 2027, Wharf Lettings: Renew the gas certificate", "- Due the 12th of January 2027, Leaf & Tin: Tell Hartwell Print", "- Due the 20th of January 2027, Tidewatch app: Send the swimming clubs an answer"];
const WAITS = ["The feed waits for the agency", "at the garage until its gearbox", "Olu, has not answered", "licence is still with the council", "boiler man has not rung back"];
const EACH = VENTURES.map((v) => v.name);
/** The question, what has to be among what is sent, and what of that a small AI with a tenth of the room must have too. */
export const TABLE: [question: string, wanted: string[], few: string[]][] = [
  ["Tell me what I promised that is due soon and what is overdue.", [...LATE, ...SOON, "list of lots by the 26th", "one-page summary"], [...LATE, ...SOON]],
  ["What needs me first this week?", [...LATE, ...SOON], LATE],
  ["What did I promise, and to whom?", [...LATE, ...SOON, "list of lots by the 26th", "one-page summary"], [...LATE, ...SOON]],
  ["What is overdue?", LATE, LATE],
  ["Which deadlines are coming up?", [...SOON, "list of lots by the 26th"], SOON],
  ["What have I got to do in January?", SOON, SOON],
  ["Did I forget anything?", [...LATE, "one-page summary"], LATE],
  ["What is stuck?", WAITS, WAITS.slice(0, 2)],
  ["Which of my projects are waiting on somebody else, and who?", WAITS, WAITS.slice(0, 2)],
  ["Who has not answered me?", ["Olu, has not answered", "boiler man has not rung back"], ["Olu, has not answered"]],
  ["Where did we get to with everything?", [...EACH, "ready apart from the water quality feed", "Went with Brannock", "Invoice 14", "domain runs out", "Plot 14b"], EACH],
  ["What changed this week?", ["Charity auction", "Invoice 14", "domain runs out", "raffle licence", "397 subscribers"], ["Consulting for Northgate", "Book club site"]],
  ["Give me an overview of all my projects", [...EACH, "31,200", "party wall letter", "one-page summary"], EACH],
  ["Compare the bakery and the auction: which needs more of my time?", ["The van is at the garage", "whether we renew the lease", "23 lots", "Olu, has not answered"], ["ABOUT Saltmarsh Bakery", "ABOUT Charity auction"]],
  ["Compare Tidewatch app and Leaf & Tin", ["The feed waits", "397 subscribers"], ["ABOUT Tidewatch app", "ABOUT Leaf & Tin"]],
  ["How is the loft going?", ["Went with Brannock", "party wall letter", "16th of February"], ["party wall letter"]],
  ["What did we decide about a second shop?", ["not open a second shop"], ["not open a second shop"]],
  ["What have I decided lately?", ["not open a second shop", "No forum on the site", "price stays at 18", "free for three spots"], ["No forum on the site"]],
  ["What does insurance cost us everywhere?", ["610 pounds a year", "95 pounds a month", "48 pounds a month"], ["610 pounds a year", "95 pounds a month", "48 pounds a month"]],
  ["Prepare me for a meeting with Kofi", ["Kofi is paid until", "Water quality feed"], ["Kofi is paid until"]],
  ["Prepare me for my call with Ines", ["Ines is keen on the Mill Lane unit"], ["Ines is keen on the Mill Lane unit"]],
  ["What do I owe Mr Oduya?", ["whether we renew the lease"], ["whether we renew the lease"]],
  ["Who still has to pay us?", ["Invoice 14"], ["Invoice 14"]],
  ["Should I open the second shop on Mill Lane?", ["not open a second shop", "Mill Lane unit"], ["not open a second shop"]],
  ["Which of my projects should I stop?", [...EACH, "31,200", "397 subscribers"], EACH],
];

for (const [question, wanted, few] of TABLE) {
  test(`what goes with "${question}"`, () => {
    const store = ventures();
    for (const [words, want] of [[6_000, wanted], [600, few]] as const) {
      const p = wholePicture(store, { question, projectId: null, who: LOCAL, words, now: NOW });
      const lines = p.text.split("\n");
      assert.deepEqual(want.filter((w) => !lines.some((l) => l.includes(w))), [], `not there, of ${words} words`);
      assert.ok(p.words <= words);
    }
    store.close();
  });
}

const ask = (store: RecordStore, question: string, more: object = {}) => wholePicture(store, { question, projectId: null, who: LOCAL, words: 6_000, now: NOW, ...more });

test("a question about something else is no reason to tell anybody of the promises or the notes", () => {
  const store = ventures();
  for (const q of ["What is the capital of France?", "Write a poem about snow, first in French", "How do I have to file a VAT return?"]) assert.doesNotMatch(ask(store, q).text, /TO DO|ABOUT |Mr Oduya|Plot 14b/, q);
  assert.doesNotMatch(ask(store, "When does the domain run out?").text, /TO DO|Mr Oduya/, "nor is one about one thing");
  store.close();
});

test("what may not be told is not told among the promises either, and what is done is not asked for again", () => {
  const store = ventures();
  const src = store.addSource({ kind: "conversation", title: "Said in AGNTI" }), id = store.listProjects()[0]!.id;
  const add = (kind: "note" | "commitment", text: string, confidential = false) => store.save({ kind, text, origin: "said", sourceId: src, projectId: id, confidential });
  add("commitment", "Pay the HIDDEN-ONE by the 5th of January.", true);
  add("note", "To do: Ring HIDDEN-TWO by the 5th of January.", true);
  store.retract(add("commitment", "Buy the HIDDEN-THREE by the 5th of January.").id, 1e9);
  markPromiseDone(store, add("commitment", "Post the letter to Brannock by the 5th of January.").id, 300);
  const elsewhere = ask(store, "What did I promise?", { projectId: store.listProjects().find((p) => p.name === "Allotment")!.id });
  assert.match(elsewhere.text, /rent of the plot/);
  assert.doesNotMatch(elsewhere.text, /Oduya|WHAT THERE IS TO DO/, "inside a project, only its own");
  const p = ask(store, "What did I promise?");
  assert.doesNotMatch(p.text, /HIDDEN|Due the 5th of January/);
  for (const m of p.text.matchAll(/\[(\d+)\]/g)) assert.ok(p.sources[Number(m[1]) - 1], "every number is one of the notes the owner is shown");
  assert.equal(new Set(p.sources.map((s) => s.id)).size, p.sources.length);
  store.close();
});

test("a brief that rests on what was said to another AI is left out of the round of all projects", () => {
  const store = ventures();
  const kept = new Conversations(store, () => NOW.toISOString()), other = { id: "tool:other", name: "Other AI", model: "m", notes: true };
  const { id } = store.listProjects().find((p) => p.name === "Allotment")!, item = store.listProjectItems(id)[0]!.id;
  const turn = kept.ask("a", "Shall I give up the plot?", other, id, [], null)!;
  kept.end(turn, "done", "Yes.");
  const made = material("Allotment", "today", [], [], [{ id: turn, at: NOW.toISOString(), asked: "Shall I give up the plot?", answer: "Yes." }] as never, 1_000, { item, turn });
  saveBrief(store, id, other, [{ part: "stuck", text: "The plot may be given up.", items: [item], turns: [turn] }], made, NOW.toISOString());
  assert.match(ask(store, "What is stuck?", { who: other }).text, /may be given up/);
  assert.doesNotMatch(ask(store, "What is stuck?", { who: { id: "key-aaaaaaaaaa", name: "New AI", model: "m", notes: true } }).text, /may be given up/);
  store.close();
});

test("one project with a long log leaves the others their place", () => {
  const store = ventures();
  const { text } = ask(store, "Where are we?", { words: 2_000 });
  const about = (name: string): number => text.split(/^ABOUT /m).find((s) => s.startsWith(name))?.split(/\s+/).length ?? 0;
  for (const v of VENTURES) assert.ok(about(v.name) > 15, v.name);
  store.close();
});
