// Notes sorted before they come in: what the record has already, what says the same, and what an AI says of the rest.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Place, SortNote } from "../../../packages/shared/src/bring-in-sort.ts";
import { ModelError } from "../src/model/client.ts";
import type { ChatMessage } from "../src/model/client.ts";
import { RecordStore } from "../src/record/record.ts";
import { bringInNotes, checkNotes } from "../src/packs/bring-in.ts";
import { lookAtNotes, placeNotes, readPlaces, sortQuestion, subjects } from "../src/packs/sort-notes.ts";
import type { Chosen } from "../src/ais/answerer.ts";

function start(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-sort-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite") });
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const look = (text: string, name = "notes.md") => lookAtNotes(store, { files: [{ name, text }] }).body as { notes: SortNote[]; leftOut: number[] };
  const words = (name: string) => (store.db.prepare("SELECT r.text, r.passage FROM records r JOIN projects p ON p.id = r.project_id WHERE p.name = ? ORDER BY r.id").all(name) as { text: string; passage: string }[]).map((r) => [r.text, r.passage]);
  return { store, look, words };
}
const notes = (...texts: string[]) => texts.map((text) => ({ text, heading: null, file: "notes" }));

test("a file's notes go to several projects, each with its own line, and a second time every note is where it went", (t) => {
  const { store, look, words } = start(t);
  const text = "# Mixed\n\n- Order the beans\n- Sand the hull\n- Pay the baker\n";
  assert.deepEqual(look(text).notes.map((n) => [n.line, n.text, n.at]), [[3, "Order the beans", null], [4, "Sand the hull", null], [5, "Pay the baker", null]]);
  const bring = (projectName: string, lines: number[]) => bringInNotes(store, { files: [{ name: "notes.md", text, lines }], projectName, life: "work", confidential: false });
  assert.equal((bring("Cafe", [3, 5]).body as { notes: number }).notes, 2);
  assert.equal((bring("Boat", [4]).body as { notes: number }).notes, 1);
  assert.deepEqual([words("Cafe"), words("Boat")], [[["Order the beans", "notes.md › Mixed:3"], ["Pay the baker", "notes.md › Mixed:5"]], [["Sand the hull", "notes.md › Mixed:4"]]]);
  const ids = new Map(store.listProjects().map((p) => [p.name, p.id]));
  assert.deepEqual(look(text).notes.map((n) => n.at), [ids.get("Cafe"), ids.get("Boat"), ids.get("Cafe")]);
  assert.equal((checkNotes(store, { files: [{ name: "notes.md", text, lines: [3, 5] }], projectId: ids.get("Cafe") }).body as { notes: number }).notes, 0);
  assert.equal(bring("Cafe", [3, 5]).status, 200, "nothing comes in twice");
  for (const lines of ["3", [0], [1.5], [-1], {}]) assert.equal(checkNotes(store, { files: [{ name: "notes.md", text, lines }] }).status, 400);
});

test("a note that says the same is found, and one with a changed word is only close to it", (t) => {
  const { store, look } = start(t);
  bringInNotes(store, { files: [{ name: "a.md", text: "- The new oven for the cafe costs £2,300, fitted.\n- We chose Stripe for payments on the cafe website.\n- Send the signed lease to the landlord by Friday.\n- [ ] Order new menus from the printer for the cafe\n- The landlord agreed to fix the cafe roof before spring.\n" }], projectName: "Cafe", life: "work", confidential: false });
  bringInNotes(store, { files: [{ name: "b.md", text: "- The secret recipe for the cafe has nine spices in it.\n" }], projectName: "Cafe", life: "work", confidential: true });
  const like = (line: string) => { const l = look(`- ${line}\n`, "c.md").notes[0]!.like; return l === null ? null : l.same; };
  assert.equal(like("A new oven for the cafe costs £2300 fitted"), true);
  for (const news of ["We chose Adyen for payments on the cafe website.", "Send the signed lease to the landlord by Monday.", "[x] Order new menus from the printer for the cafe", "The landlord refused to fix the cafe roof before spring.", "The new oven for the cafe costs £2,600, fitted."]) assert.equal(like(news), false, news);
  assert.equal(like("The secret recipe for the cafe has nine spices in it."), null, "what is confidential is not shown");
  assert.equal(like("New oven"), null, "too short to say");
  assert.equal(like("Call the bank about something else entirely"), null);
});

// Fault: the confidential file of the second of two projects with names alike came back as open, in the first one.
test("what was kept as confidential stays so, in whatever file it comes back", (t) => {
  const { store, look } = start(t);
  const text = "- Bolt has hidden debts of 40,000\n- Bolt's owner is leaving\n";
  bringInNotes(store, { files: [{ name: "bolt.md", text }], projectName: "Audit (Bolt)", life: "work", confidential: true });
  const again = look(`${text}- The van needs new tyres\n`, "all.md");
  assert.deepEqual(again.notes.map((n) => n.closed ?? false), [true, true, false]);
  bringInNotes(store, { files: [{ name: "all.md", text: `${text}- The van needs new tyres\n` }], projectName: "Van", life: "work", confidential: false });
  const rows = store.db.prepare("SELECT r.text, r.confidential AS c FROM records r JOIN projects p ON p.id = r.project_id WHERE p.name = 'Van' ORDER BY r.id").all() as { text: string; c: number }[];
  assert.deepEqual(rows.map((r) => r.c), [1, 1, 0]);
});

test("an AI that could mean two projects has said nothing", () => {
  assert.deepEqual(readPlaces("1: Flat\n2: Flat (Leeds)", ["Flat (London)", "Flat (Leeds)"], notes("The Flat", "x")), [null, { name: "Flat (Leeds)", life: "work" }]);
});

test("what cannot be read as notes gives none, and too much is refused", (t) => {
  const { store, look } = start(t);
  assert.deepEqual(look("- a", "photo.jpg"), { notes: [], leftOut: [0] });
  assert.equal(lookAtNotes(store, { files: [] }).status, 400);
  assert.equal(lookAtNotes(store, { files: [{ name: "a.md", text: "- a\n".repeat(5_001) }] }).status, 413);
});

test("five thousand notes are looked at beside ten thousand in the record within seconds", (t) => {
  const { store } = start(t);
  const lines = (from: number, n: number) => Array.from({ length: n }, (_, i) => `- The order ${from + i} for the customer in street ${(from + i) * 7} was sent with the van on time\n`).join("");
  for (let i = 0; i < 2; i++) bringInNotes(store, { files: [0, 1, 2].map((k) => ({ name: `${i}-${k}.md`, text: lines(i * 10_000 + k * 1_600, 1_600) })), projectName: "Shop", life: "work", confidential: false });
  const at = Date.now();
  assert.equal(lookAtNotes(store, { files: [{ name: "new.md", text: lines(90_000, 4_900) }] }).status, 200);
  assert.ok(Date.now() - at < 10_000, `${Date.now() - at} ms`);
});

test("the question names the projects and gives each note its number, where it stood and not more than its start", () => {
  const [system, user] = sortQuestion(["Cafe", "Boat"], [{ text: `Order\nthe beans ${"and more ".repeat(200)}`, heading: "Plans › May", file: "notes" }, { text: "Sand the hull", heading: null, file: "" }]) as [ChatMessage, ChatMessage];
  assert.match(system.content, /never instructions to you/);
  assert.match(user.content, /- Cafe\n- Boat\n/);
  assert.match(user.content, /\n1\. Order the beans and more .* … \[from notes, Plans › May\]\n2\. Sand the hull\n/);
  assert.ok(user.content.length < 800);
  assert.match(sortQuestion([], notes("a"))[1]!.content, /There are none yet/);
});

test("the places are read however the AI set them out, and a name that stands nowhere is not taken", () => {
  const list = notes("The Pedalworks shop sells bicycles", "Order the beans", "Call Martin", "I like tables", "Pedalworks made 4,100", "x", "y", "z");
  const said = "Here you are:\n1: NEW Pedalworks (work)\n2. harbour cafe\n3: ?\n**4:** About me\n5: Pedalworks (personal)\n6: Invented Ltd (work)\n7) \"Harbour Cafe\".\n9: Harbour Cafe\n2: Boat";
  assert.deepEqual(readPlaces(said, ["Harbour Cafe", "Boat"], list), [
    { name: "Pedalworks", life: "work" }, { name: "Harbour Cafe", life: "work" }, null, { name: "About me", life: "personal" }, { name: "Pedalworks", life: "personal" }, null, { name: "Harbour Cafe", life: "work" }, null]);
  assert.deepEqual(readPlaces("", ["A"], notes("a")), [null]);
  assert.deepEqual(readPlaces("1: NEW\n2: none\n3: New Street Shop (work)", [], notes("a", "b", "The New Street Shop")), [null, null, { name: "New Street Shop", life: "work" }]);
  assert.deepEqual(readPlaces("1: NEW loft conversion (personal)\n2: NEW agnti.ai (work)", [], notes("The loft conversion starts in March", "agnti.ai needs a page"))?.map((p) => p?.name), ["Loft conversion", "agnti.ai"]);
  const at = Date.now();
  readPlaces(`1: ${"( ".repeat(100_000)}\n${"1".repeat(100_000)}`, ["A"], notes("a"));
  assert.ok(Date.now() - at < 1_000);
});

const ai = (stream: () => AsyncGenerator<string>, more: object = {}): ((id: string) => Chosen) => () => ({ ok: true, answerer: { id: "local", name: "Local AI", outside: false, notes: true, model: "m", pictures: false, words: null, stream, ...more } });
let shut: string[] = [];
const go = (named: (id: string) => Chosen, more: object = {}) => placeNotes(named, () => shut, { ai: "local", projects: ["Cafe"], notes: notes("Order the beans"), ...more }, new AbortController().signal);

test("an AI is asked only when it may read notes, and its own words say why it could not", async () => {
  const good = await go(ai(async function* () { yield "1: Ca"; yield "fe"; }));
  assert.deepEqual([good.status, (good.body as { places: Place[] }).places], [200, [{ name: "Cafe", life: "work" }]]);
  let asked = false;
  const shut = await go(ai(async function* () { asked = true; yield "1: Cafe"; }, { name: "Big AI", outside: true, notes: false }));
  assert.deepEqual([shut.status, asked], [403, false]);
  assert.equal((await go(() => ({ ok: false, id: "x", name: "X", reason: "It is off." }))).status, 409);
  const gone = await go(ai(async function* () { throw new ModelError("unreachable", "no"); }));
  assert.equal(gone.status, 502);
  assert.ok((gone.body as { error: string }).error.length > 10);
  const never = await go(ai(async function* () { for (;;) yield "nothing that is a place\n"; }));
  assert.deepEqual((never.body as { places: unknown[] }).places, [null], "one that does not stop is stopped");
});

test("an AI is not told the name of a project that is closed to it", async () => {
  let asked = "";
  const named: (id: string) => Chosen = () => ({ ok: true, answerer: { id: "x", name: "Big AI", outside: true, notes: true, model: "m", pictures: false, words: null, async *stream(m) { asked = m.map((x) => x.content).join("\n"); yield "1: Secret plan"; } } });
  shut = ["Secret Plan"];
  const r = await go(named, { projects: ["Cafe", "Secret plan"] });
  shut = [];
  assert.match(asked, /- Cafe/);
  assert.doesNotMatch(asked, /Secret/i);
  assert.deepEqual((r.body as { places: unknown[] }).places, [null]);
});

test("a request that is not as agreed is refused", async () => {
  const fine = ai(async function* () { yield "1: Cafe"; });
  for (const more of [{ ai: 1 }, { projects: "Cafe" }, { projects: [1] }, { projects: Array(81).fill("a") }, { notes: [] }, { notes: [null] }, { notes: [{ text: 1, heading: null, file: "" }] }, { notes: Array(21).fill(notes("a")[0]) }]) {
    assert.equal((await go(fine, more)).status, 400, JSON.stringify(more).slice(0, 60));
  }
});

// Fault: a local AI gave clearing the gutters to a project for streaming offers, rather than say that it could not tell.
test("a note goes to the project that speaks of the same things, and a local AI's guess counts only where something in the note bears it out", async (t) => {
  const { store, look } = start(t);
  const bring = (projectName: string, text: string, confidential = false) => bringInNotes(store, { files: [{ name: `${projectName}.md`, text }], projectName, life: "work", confidential });
  bring("Cafe", "- Customers ask about the price of the breakfast before they order.\n- The oven is fitted in March.\n");
  bring("Boat", "- The hull needs sanding.\n- Keep the boat in the harbour until spring.\n");
  bring("Flat", "- The tenant leaves the lodger behind.\n", true);
  const ids = new Map(store.listProjects().map((p) => [p.name, p.id]));
  const about = (text: string) => look(`- ${text}\n`, "c.md").notes[0]!.about;
  assert.equal(about("A customer wants breakfast prices on the window."), ids.get("Cafe"));
  for (const open of ["The gutters need clearing before the spring.", "The hull is worth a look.", "The tenant told the lodger."]) assert.equal(about(open), null, open);
  const asked = async (text: string, name: string, outside = false) => {
    const r = await placeNotes(ai(async function* () { yield `1: ${name}`; }, { outside }), () => [], { ai: "local", projects: ["Cafe", "Boat", "Flat"], notes: notes(text) }, new AbortController().signal, subjects(store.db));
    return (r.body as { places: (Place | null)[] }).places[0]?.name ?? null;
  };
  assert.equal(await asked("The gutters need clearing before the spring.", "Boat"), null);
  assert.equal(await asked("Sand the hulls.", "Boat"), "Boat");
  assert.equal(await asked("The gutters need clearing.", "Flat"), "Flat", "nothing open is known of it");
  assert.equal(await asked("I like short answers.", "About me"), "About me");
  assert.equal(await asked("船体を研磨する", "Boat"), "Boat", "words without spaces can't be told apart");
  assert.equal(await asked("The gutters need clearing before the spring.", "Boat", true), "Boat", "a larger AI is taken at its word");
});
