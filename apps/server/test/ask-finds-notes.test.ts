import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { buildContext } from "../src/record/context.ts";
import type { ContextPack } from "../src/record/context.ts";

function tempRecord(): { dir: string; rec: RecordStore } {
  const dir = mkdtempSync(join(tmpdir(), "agnti-ask-"));
  const rec = new RecordStore({ path: join(dir, "record.sqlite") });
  return { dir, rec };
}

function seed(rec: RecordStore) {
  const src = rec.addSource({ kind: "conversation", title: "Chat with Sam", content: "Notes from the week." });
  const save = (kind: "note" | "decision" | "fact" | "commitment", text: string) =>
    rec.save({ kind, text, origin: "said", sourceId: src });

  const roofDecision = save("decision", "The roof decision: replace the slate tiles in May.");
  const roofBudget = save("fact", "The roof budget is four thousand pounds for the tiles.");
  const roofQuote = save("commitment", "Get a second quote for the roof before work starts.");
  const garden = save("note", "Plant tomatoes in the greenhouse in April.");
  const cedar = save("decision", "Use cedar cladding on the garden room, not larch.");
  const invoice = save("fact", "The invoice from the plumber was paid on Tuesday.");
  const greenhouseBuilt = save("note", "The greenhouse was built in two thousand and twenty one.");
  const boiler = save("commitment", "Service the boiler every autumn.");
  const roofExtra = save("note", "The roof gutters are cleaned each autumn.");
  const retracted = save("note", "The roof should be painted blue.");
  assert.equal(rec.retract(retracted.id, 300), true);
  const oldQuote = save("commitment", "Send the roof quote by Friday.");
  const newQuote = rec.supersede(oldQuote.id, {
    kind: "commitment",
    text: "Send the roof quote by Monday.",
    origin: "said",
    sourceId: src,
  });

  return {
    roofDecision, roofBudget, roofQuote, garden, cedar, invoice, greenhouseBuilt,
    boiler, roofExtra, retracted, oldQuote, newQuote,
  };
}

function expectInTop(pack: ContextPack, id: number, question: string) {
  const top = pack.sources.slice(0, 3).map((s) => s.id);
  assert.ok(top.includes(id), `"${question}" should put note ${id} in the first 3, got ${JSON.stringify(top)}`);
}

test("natural questions bring the right notes into the first 3 sources", () => {
  const { dir, rec } = tempRecord();
  try {
    const n = seed(rec);

    const cases: { question: string; expected: number }[] = [
      { question: "What did we decide about the roof?", expected: n.roofDecision.id },
      { question: "What is the roof budget?", expected: n.roofBudget.id },
      { question: "When should we get the second roof quote?", expected: n.roofQuote.id },
      { question: "Where did we plant the tomatoes?", expected: n.garden.id },
      { question: "What did we choose for the cladding?", expected: n.cedar.id },
      { question: "When was the invoice paid?", expected: n.invoice.id },
      { question: "When was the greenhouse built?", expected: n.greenhouseBuilt.id },
      { question: "How often should we service the boiler?", expected: n.boiler.id },
      { question: "WHAT DID WE DECIDE?", expected: n.roofDecision.id },
      { question: "What's the roof budget, please?", expected: n.roofBudget.id },
      { question: "What did we decide about the roof gutters?", expected: n.roofExtra.id },
      { question: "When should we send the roof quote by Monday?", expected: n.newQuote.id },
    ];

    for (const { question, expected } of cases) {
      const pack = buildContext(rec, question);
      expectInTop(pack, expected, question);
    }
  } finally {
    rec.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a note with more of the question's words comes before notes sharing one word", () => {
  const { dir, rec } = tempRecord();
  try {
    const n = seed(rec);
    const pack = buildContext(rec, "What is the roof budget?");
    assert.ok(pack.sources.length > 1);
    assert.equal(pack.sources[0].id, n.roofBudget.id);
    expectInTop(pack, n.roofBudget.id, "What is the roof budget?");
  } finally {
    rec.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a question with no matching note gives no sources", () => {
  const { dir, rec } = tempRecord();
  try {
    seed(rec);
    for (const question of [
      "What is the capital of France?",
      "Where do the penguins live?",
      "What did we decide about the submarine?",
    ]) {
      const pack = buildContext(rec, question);
      assert.deepEqual(pack.sources, []);
      assert.equal(pack.text, "");
    }
  } finally {
    rec.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("retracted and superseded notes are never used", () => {
  const { dir, rec } = tempRecord();
  try {
    const n = seed(rec);
    const painted = buildContext(rec, "What colour should the roof be painted?");
    assert.ok(!painted.sources.some((s) => s.id === n.retracted.id));

    const friday = buildContext(rec, "When should we send the roof quote by Friday?");
    assert.ok(!friday.sources.some((s) => s.id === n.oldQuote.id));

    const monday = buildContext(rec, "When should we send the roof quote by Monday?");
    assert.ok(!monday.sources.some((s) => s.id === n.oldQuote.id));
    assert.ok(monday.sources.some((s) => s.id === n.newQuote.id));
  } finally {
    rec.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("building context for a record of 2,000 notes takes under 200 ms", () => {
  const { dir, rec } = tempRecord();
  try {
    const src = rec.addSource({ kind: "conversation", title: "Large record" });
    let tick = Date.parse("2026-01-01T00:00:00Z");
    rec.db.exec("BEGIN");
    for (let i = 0; i < 2000; i++) {
      tick += 1000;
      rec.db.prepare(
        `INSERT INTO records (kind, text, origin, source_id, valid_from, imported_at)
         VALUES ('note', ?, 'said', ?, ?, ?)`,
      ).run(
        `Note ${i} about the roof and the garden.`,
        src,
        new Date(tick).toISOString(),
        new Date(tick).toISOString(),
      );
    }
    rec.db.exec("COMMIT");

    const started = performance.now();
    const pack = buildContext(rec, "What did we decide about the roof?");
    const elapsed = performance.now() - started;
    assert.ok(pack.sources.length > 0);
    assert.ok(elapsed < 200, `building context took ${elapsed.toFixed(1)} ms`);
  } finally {
    rec.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("of two notes that fit about as well, the one said last comes first, though it is the longer", () => {
  const { dir, rec } = tempRecord();
  try {
    const src = rec.addSource({ kind: "conversation", title: "Said" });
    const save = (text: string) => rec.save({ kind: "note", text, origin: "said", sourceId: src }).id;
    const before = save("The office rent is 900 pounds a month.");
    for (let i = 0; i < 5; i++) save(`The garden needs work, part ${i}.`);
    const now = save("The office rent goes up to 950 pounds a month, the landlord wrote today after we had asked him twice about it.");
    assert.deepEqual(buildContext(rec, "What is the office rent?").sources.map((s) => s.id), [now, before]);
  } finally { rec.close(); rmSync(dir, { recursive: true, force: true }); }
});
