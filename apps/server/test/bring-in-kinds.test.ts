// What a line that is brought in becomes: a promise with a day comes back on Today, and a decision stands as one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bareAnswer, partsOf, promisesWords } from "../../web/src/bring-in-model.ts";
import { kindOf } from "../../../packages/shared/src/bring-in.ts";
import type { BringInFile } from "../../../packages/shared/src/bring-in.ts";
import { RecordStore } from "../src/record/record.ts";
import { bringInNotes } from "../src/packs/bring-in.ts";

const NOW = new Date(2026, 11, 29, 12);
const ahead = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);

test("a line is a promise, a decision or a note by what it says and what stands over it", () => {
  const kinds = ([
    ["To do: Answer the landlord by the 5th of January", "To do", "commitment"],
    ["To do: Answer the landlord", "To do", "note"],
    ["To do: Pay the deposit by 5 December 2026", "To do", "note"],
    ["Done: Answer the landlord by the 5th of January", "To do", "note"],
    ["Ring the credit union by the 16th of January", "Bakery › To do and promised (with the day it is due)", "commitment"],
    ["The council visits on the 9th of January", "Where it stands", "note"],
    ["No second shop in 2027", "Decisions (with the reason and the date, where you know them)", "decision"],
    ["Which van?", "Decisions to make", "note"],
    ["We chose Brannock", "Decided", "decision"],
    ["Decided: no delivery before April", null, "decision"],
    ["Decision: the smaller van", "Notes", "decision"],
    ["Undecided: which van", null, "note"],
    ["Decision: not made yet", null, "note"],
    ["Sell the shop", "Decisions not taken", "note"],
    ["Sell the shop", "Decided against", "note"],
    ["Sell the shop", "Decisions: open", "note"],
    ["Sell the shop", "Decision log (proposed, not agreed)", "note"],
    ["Paint it green", "Key decisions:", "decision"],
    ["The kitchen is finished", null, "note"],
  ] as const).map(([text, heading, kind]) => [text, kindOf({ text, heading }, NOW) === kind]);
  assert.deepEqual(kinds.filter(([, right]) => right !== true), []);
});

test("what another AI knows comes in with its promises and decisions, once, and a promise that is ticked is over", () => {
  const dir = mkdtempSync(join(tmpdir(), "agnti-kinds-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite") });
  const bring = (text: string) => bringInNotes(store, { files: [{ name: "Bakery, from another AI.md", text }], projectName: "Bakery", life: "work", confidential: false }) as { status: number; body: { files: BringInFile[]; notes: number } };
  const now = () => (store.db.prepare("SELECT kind, text FROM records WHERE superseded_by IS NULL ORDER BY id").all() as { kind: string; text: string }[]).map((r) => `${r.kind}: ${r.text}`);
  try {
    // Written by a real AI from a made-up memory, with the day moved so that it stays ahead.
    const answer = readFileSync(new URL("./fixtures/another-ai-real.md", import.meta.url), "utf8").replace("10 January 2027", ahead);
    const part = partsOf(answer)[0]!;
    assert.deepEqual(partsOf(answer).map((p) => p.title), ["Saltmarsh Bakery", "Tidewatch", "Harbour Hospice"]);
    assert.equal(bareAnswer(answer).includes("```"), false);
    const first = bring(part.text);
    assert.equal(first.body.files[0]!.promises, 1);
    assert.equal(promisesWords(first.body.files), "One is a promise with a day, and comes back on Today.");
    assert.deepEqual(now().filter((r) => !r.startsWith("note")), [
      "decision: On 21 November 2026 we compared vans, and you chose to repair the old van rather than lease one, because leasing is £410 a month for 4 years.",
      `commitment: You promised to answer Mr Oduya, the landlord, about the rent rise by ${ahead}.`,
    ]);
    assert.equal(bring(part.text).body.notes, 0, "the same answer again adds nothing");

    bring(`## To do\n\n- [ ] Order boxes by ${ahead}`);
    assert.equal(now().at(-1), `commitment: Order boxes by ${ahead}`);
    assert.equal(bring(`## To do\n\n- [ ] Order boxes by ${ahead}\n`).body.notes, 0);
    bring(`## To do\n\n- [x] Order boxes by ${ahead}`);
    assert.deepEqual(now().filter((r) => r.includes("Order boxes")), [`note: Done: Order boxes by ${ahead}`]);
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }); }
});
