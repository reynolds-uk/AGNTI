// Files that come in more than once: for a second client, with a day that has moved, with tasks that are late, and in great numbers.
import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BringInFile } from "../../../packages/shared/src/bring-in.ts";
import { dayKey } from "../../../packages/shared/src/day.ts";
import { RecordStore } from "../src/record/record.ts";
import { bringInNotes, checkNotes } from "../src/packs/bring-in.ts";
import { correctItem } from "../src/record/correct-item.ts";
import { onlyTheDay } from "../src/packs/moved-day.ts";
import { markPromiseDone, movePromiseDue, promiseBriefBody, promiseTodayBody } from "../src/record/promise-actions.ts";

type Body = { files: BringInFile[]; notes: number; projectId: number | null; error?: string };

function start(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "agnti-again-"));
  const store = new RecordStore({ path: join(dir, "record.sqlite") });
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const files = (text: string, name = "notes.md") => [{ name, text }];
  const bring = (projectName: string, text: string, more: Record<string, unknown> = {}, name?: string) =>
    bringInNotes(store, { files: files(text, name), projectName, life: "work", confidential: false, ...more }).body as Body;
  const check = (text: string, more: Record<string, unknown> = {}, name?: string) => checkNotes(store, { files: files(text, name), ...more }).body as Body;
  const today = () => (promiseTodayBody(store.db, new Date()).body as { commitments: { id: number; text: string; due: string | null }[]; more?: number });
  const id = (name: string) => store.listProjects().find((p) => p.name === name)!.id;
  const words = (name: string) => (store.db.prepare("SELECT text FROM records WHERE project_id = ? AND superseded_by IS NULL ORDER BY id").all(id(name)) as { text: string }[]).map((r) => r.text);
  return { store, bring, check, today, id, words };
}

const day = (ahead: number): string => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() + ahead); return dayKey(d); };
const SHARED = `# Decisions\n\n- The price stays at 40\n\n# To do\n\n- [ ] Review the contract by ${day(5)}\n`;

test("two clients can hold the same list, each with its own", (t) => {
  const { store, bring, check, today, id, words } = start(t);
  assert.equal(bring("Client A", SHARED).notes, 2);
  const asked = check(SHARED);
  assert.deepEqual([asked.projectId, asked.notes, asked.files[0]!.why], [id("Client A"), 0, "same"], "with no project named, it says which has it");
  const seen = check(SHARED, { projectId: null });
  assert.deepEqual([seen.projectId, seen.notes, seen.files[0]!.already, seen.files[0]!.elsewhere], [null, 2, 0, 2]);
  assert.equal(bring("Client B", SHARED).notes, 2);
  assert.equal(bring("Client B", SHARED).notes, 0, "a second time adds nothing");
  assert.equal(bring("Client B", `${SHARED}- [ ] Only for B\n`).notes, 1);
  assert.equal(bring("Client B", SHARED, {}, "another name.md").notes, 0, "nor does another name for the same file");
  assert.equal(words("Client A").length, 2);
  assert.equal(words("Client B").length, 3);
  const [one, other] = today().commitments;
  assert.equal(markPromiseDone(store, other!.id, 10).status, 201);
  assert.deepEqual(today().commitments.map((c) => c.id), [one!.id], "what is done for one stays open for the other");
  // What is confidential for one is not made so for the other, nor the other way round.
  assert.equal(bring("Client C", SHARED, { confidential: true }).notes, 2);
  assert.equal(today().commitments.length, 1);
});

test("a note that was moved to another project does not come back, and its file can still go there whole", (t) => {
  const { store, bring, check, id } = start(t);
  const text = "- One\n- Two\n- Three\n";
  bring("Client A", text);
  store.addProject("Client B", "work");
  const two = store.db.prepare("SELECT id, text FROM records WHERE text = 'Two'").get() as { id: number; text: string };
  assert.equal(correctItem(store, two.id, two.text, undefined, id("Client B")).status, 201);
  assert.equal(bring("Client A", text).notes, 0);
  assert.deepEqual([check(text, { projectId: id("Client B") }).notes, bring("Client B", text).notes], [3, 3]);
  // The same for a task that was put in other words here.
  const task = "- [ ] Ring the landlord\n";
  bring("Client C", task);
  const kept = store.db.prepare("SELECT id FROM records WHERE text = 'To do: Ring the landlord'").get() as { id: number };
  assert.equal(correctItem(store, kept.id, "To do: Ring Mr Oduya", undefined).status, 201);
  assert.equal(bring("Client C", task).notes, 0);
});

test("a day that moved in the file moves the promise, and the old one stays in its history", (t) => {
  const { store, bring, check, today, id } = start(t);
  bring("A", `- [ ] Review pricing by ${day(5)}\n- [ ] Ring the landlord by ${day(9)}\n`);
  const next = `- [ ] Review pricing by ${day(7)}\n- [ ] Ring the landlord by ${day(9)}\n`;
  const seen = check(next, { projectId: id("A") });
  assert.deepEqual(seen.files[0]!.moved, { count: 1, first: [{ text: `Review pricing by ${day(7)}`, from: day(5), to: day(7) }] });
  assert.equal(today().commitments.length, 2, "a look changes nothing");
  bring("A", next);
  assert.deepEqual(today().commitments.map((c) => c.due), [day(7), day(9)]);
  const old = store.db.prepare("SELECT superseded_by FROM records WHERE text = ?").get(`Review pricing by ${day(5)}`) as { superseded_by: number };
  assert.equal(store.get(old.superseded_by)?.text, `Review pricing by ${day(7)}`);
  assert.equal(bring("A", next).notes, 0);
  // And back again.
  bring("A", `- [ ] Review pricing by ${day(5)}\n- [ ] Ring the landlord by ${day(9)}\n`);
  assert.deepEqual(today().commitments.map((c) => c.due), [day(5), day(9)]);
});

test("a file that changed is still known as the project's, and one that only shares a line is not", (t) => {
  const { bring, check, id } = start(t);
  bring("A", `- [ ] Review pricing by ${day(5)}\n- [ ] Ring the landlord by ${day(9)}\n`);
  assert.equal(check(`- [ ] Review pricing by ${day(7)}\n- [ ] Ring the landlord by ${day(9)}\n- Something new\n`).projectId, id("A"));
  assert.equal(check(`- [ ] Ring the landlord by ${day(9)}\n- One\n- Two\n- Three\n`).projectId, null);
});

test("both days stand when the owner says so, when the file holds both, and when it is not plain which moved", (t) => {
  const { bring, check, today, id } = start(t);
  const line = (n: number) => `- [ ] Review pricing by ${day(n)}\n`;
  const dues = () => today().commitments.map((c) => c.due);
  bring("Said", line(5));
  bring("Said", line(7), { keepBoth: true });
  assert.deepEqual(dues(), [day(5), day(7)]);
  bring("Both in it", line(11));
  assert.equal(check(line(11) + line(13), { projectId: id("Both in it") }).files[0]!.moved, undefined);
  bring("Both in it", line(11) + line(13));
  assert.deepEqual(dues(), [5, 7, 11, 13].map(day));
  bring("Which", line(15));
  bring("Which", line(17) + line(19));
  assert.deepEqual(dues(), [5, 7, 11, 13, 15, 17, 19].map(day));
  bring("Other project", line(21));
  assert.equal(dues().length, 8, "another project's promise is never moved");
});

test("what the owner did here is kept: a promise that is done is not moved, and one already moved to that day is not asked about", (t) => {
  const { store, bring, check, today, id } = start(t);
  bring("A", `- [ ] Review pricing by ${day(5)}\n`);
  assert.equal(movePromiseDue(store, today().commitments[0]!.id, { due: day(7) }, new Date().toISOString(), 10).status, 201);
  const next = `- [ ] Review pricing by ${day(7)}\n`;
  assert.equal(check(next, { projectId: id("A") }).files[0]!.moved, undefined);
  bring("A", next, { keepBoth: true });
  assert.deepEqual(today().commitments.map((c) => c.due), [day(7)]);
  markPromiseDone(store, today().commitments[0]!.id, 10);
  bring("A", `- [ ] Review pricing by ${day(9)}\n`);
  assert.deepEqual(today().commitments.map((c) => c.due), [day(9)], "done once, and to do again on another day");
});

test("a confidential promise that moves stays confidential, and the look does not tell its old day", (t) => {
  const { store, bring, check, today, id } = start(t);
  bring("A", `- [ ] Review pricing by ${day(5)}\n`, { confidential: true });
  const next = `- [ ] Review pricing by ${day(7)}\n`;
  assert.equal(check(next, { projectId: id("A") }).files[0]!.moved!.first[0]!.from, null);
  bring("A", next);
  assert.equal(today().commitments.length, 0);
  assert.equal((store.db.prepare("SELECT confidential FROM records WHERE superseded_by IS NULL").get() as { confidential: number }).confidential, 1);
});

test("only the day may differ, and a number of things is not a day", () => {
  for (const [a, b] of [
    ["Review pricing by 5 January 2027", "Review pricing by 7 January 2027"],
    ["Review pricing by the 5th of January", "Review pricing by the 7th of February"],
    ["Review pricing by Friday, with Sam", "Review pricing by next Tuesday, with Sam"],
    ["Review pricing by 2027-01-05.", "Review pricing by 07/01/2027."],
  ] as const) assert.equal(onlyTheDay(a, b), true, `${a} / ${b}`);
  for (const [a, b] of [
    ["Order 5 boxes by 6 January", "Order 7 boxes by 8 January"],
    ["Pay 5 by 6 January", "Pay 7 by 8 January"],
    ["Review pricing by 5 January", "Review the pricing by 7 January"],
    ["Ring Sam by Friday", "Ring Ann by Monday"],
    ["Review pricing", "Review pricing by 7 January"],
    ["Review pricing by 5 January", "Review pricing by 5 January"],
  ] as const) assert.equal(onlyTheDay(a, b), false, `${a} / ${b}`);
});

test("a late task is counted, and is on Today only when the owner asks for it", (t) => {
  const { bring, check, today, words } = start(t);
  const text = `# To do\n\n- [ ] Renew the licence by ${day(-2)}\n- [x] Pay the rent by ${day(-3)}\n- [ ] Ring Sam\n- The council came on ${day(-4)}\n`;
  assert.equal(check(text).files[0]!.overdue, 2, "a line under To do is a task, ticked or not only when it says so");
  bring("Quiet", text);
  assert.equal(today().commitments.length, 0);
  assert.ok(words("Quiet").includes(`To do: Renew the licence by ${day(-2)}`));
  bring("Asked", text, { overdue: true });
  assert.ok(today().commitments.some((c) => c.due === day(-2) && c.text === `Renew the licence by ${day(-2)}`));
  assert.equal(bring("Asked", text, { overdue: true }).notes, 0);
  assert.match(bring("Asked", text, { overdue: "yes" }).error!, /true or false/);
});

test("what is due today is on Today and in the brief however many came in after it, and the rest are counted", (t) => {
  const { store, bring, today } = start(t);
  const later = Array.from({ length: 2_000 }, (_, i) => `- [ ] Later ${i} by ${day(60)}\n`).join("");
  assert.equal(bring("A", `- [ ] The one for today by ${day(0)}\n${later}`).notes, 2_001);
  const seen = today();
  assert.equal(seen.commitments[0]!.text, `The one for today by ${day(0)}`);
  assert.equal(seen.commitments.length + seen.more!, 2_001);
  assert.match(JSON.stringify(promiseBriefBody(store.db, new Date()).body), /The one for today/);
  // Also once something has been done, which is read another way.
  markPromiseDone(store, seen.commitments[1]!.id, 10);
  assert.equal(today().commitments[0]!.text, `The one for today by ${day(0)}`);
});
