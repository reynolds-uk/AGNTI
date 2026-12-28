// Making a job that is given items from the record: what the request must say, and what the record
// itself refuses before the job exists. Every refusal is in plain words and names an item by number only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecordStore } from "../src/index.ts";
import { ApprovalStore } from "../src/jobs/approvals.ts";
import { JobStore } from "../src/jobs/jobs.ts";
import { StepStore } from "../src/jobs/steps.ts";
import { givenFiles } from "../src/jobs/job-files.ts";
import {
  ITEMS_COUNT, ITEMS_NO_SPEND, ITEMS_PUBLIC, ITEMS_PUBLIC_ALONE, ITEMS_QUESTION, ITEMS_RESEARCH_ONLY, ITEMS_TWICE,
  checkStart, startJob,
} from "../src/jobs/start.ts";
import { jobDetail, startRoute } from "../src/http/job-routes.ts";

const NOW = new Date("2026-12-28T15:00:00.000Z");
const SECRET_WORDS = "The alarm code is in the blue tin.";

function open() {
  const dir = mkdtempSync(join(tmpdir(), "agnti-job-items-start-"));
  let at = NOW.getTime();
  const now = () => new Date((at += 1000)).toISOString();
  const record = new RecordStore({ path: join(dir, "record.sqlite"), now });
  const jobs = new JobStore(record.db, now);
  const approvals = new ApprovalStore(record.db, now);
  const steps = new StepStore(record.db, now);
  const source = record.addSource({ kind: "conversation", title: "Said in AGNTI" });
  const note = (text: string, confidential = false) =>
    record.save({ kind: "note", text, origin: "said", sourceId: source, confidential }).id;
  return {
    record, jobs, approvals, steps, source, note,
    d: { jobs, approvals, steps, record },
    jobCount: () => Number((record.db.prepare("SELECT COUNT(*) AS n FROM jobs").get() as { n: number }).n),
    done: () => { record.close(); rmSync(dir, { recursive: true, force: true }); },
  };
}

const request = (over: Record<string, unknown> = {}) => ({
  title: "What is left on the house",
  lane: "research",
  ask: "What is left to do on the house?",
  budgetPence: 0,
  itemsPublic: true,
  ...over,
});

test("a job given two open items is made, queued with no approval, and keeps what it was given", () => {
  const t = open();
  try {
    const a = t.note("The roof was repaired in May.");
    const b = t.note("The boiler has about five years left.");
    const r = startRoute(t.d, request({ items: [b, a] }), NOW);
    assert.equal(r.status, 201);
    const body = r.body as { job: { id: string; status: string; budgetPence: number }; approvalId: string | null };
    assert.equal(body.approvalId, null);
    assert.equal(r.approvalId, null);
    assert.equal(body.job.status, "queued");
    assert.equal(body.job.budgetPence, 0);
    assert.deepEqual(t.jobs.givenItems(body.job.id), [b, a], "in the order chosen");
    assert.deepEqual(t.steps.forJob(body.job.id).map((s) => s.line), [`Given 2 items you said are public: ${b}, ${a}`]);
    assert.equal(t.approvals.forJob(body.job.id).length, 0);

    // What the job was given is written once. The database refuses a change.
    assert.throws(
      () => t.record.db.prepare("UPDATE jobs SET given_items = ? WHERE id = ?").run(`[${a}]`, body.job.id),
      /what a job was given does not change/,
    );
    assert.throws(
      () => t.record.db.prepare("UPDATE jobs SET given_items = NULL WHERE id = ?").run(body.job.id),
      /what a job was given does not change/,
    );
    assert.deepEqual(t.jobs.givenItems(body.job.id), [b, a]);
  } finally {
    t.done();
  }
});

test("a confidential item is refused before the job exists, by number and never by its words", () => {
  const t = open();
  try {
    const open1 = t.note("The roof was repaired in May.");
    const secret = t.note(SECRET_WORDS, true);
    const r = startRoute(t.d, request({ items: [open1, secret] }), NOW);
    assert.equal(r.status, 400);
    assert.deepEqual(r.body, { error: `item ${secret} is confidential: a confidential item never leaves this machine` });
    assert.equal(JSON.stringify(r).includes("blue tin"), false);
    assert.equal(t.jobCount(), 0, "no job was made");
    assert.deepEqual(givenFiles(t.record, [secret]), { ok: false, error: `item ${secret} is confidential: a confidential item never leaves this machine` });
  } finally {
    t.done();
  }
});

test("an item that is missing, taken back or replaced is refused; nothing is returned for sending", () => {
  const t = open();
  try {
    const good = t.note("The roof was repaired in May.");
    const takenBack = t.note("A slip of the thumb.");
    assert.equal(t.record.retract(takenBack, 300), true);
    const old = t.note("The boiler has two years left.");
    const newer = t.record.supersede(old, { kind: "note", text: "The boiler has five years left.", origin: "said", sourceId: t.source }).id;

    const cases: [number[], string][] = [
      [[good, 9999], "item 9999 is not in the record"],
      [[takenBack], `item ${takenBack} was taken back: it cannot be sent`],
      [[good, old], `item ${old} has been replaced by a newer version: choose the current one`],
    ];
    for (const [items, error] of cases) {
      const picked = givenFiles(t.record, items);
      assert.deepEqual(picked, { ok: false, error });
      assert.equal("files" in picked, false);
      const r = startRoute(t.d, request({ items }), NOW);
      assert.deepEqual([r.status, r.body], [400, { error }]);
    }
    assert.equal(t.jobCount(), 0);
    assert.equal(givenFiles(t.record, [good, newer]).ok, true, "the current version may go");
  } finally {
    t.done();
  }
});

test("a confidential item is refused as confidential whatever else is true of it", () => {
  const t = open();
  try {
    const secret = t.note(SECRET_WORDS, true);
    assert.equal(t.record.retract(secret, 300), true);
    assert.deepEqual(givenFiles(t.record, [secret]), { ok: false, error: `item ${secret} is confidential: a confidential item never leaves this machine` });
  } finally {
    t.done();
  }
});

test("the workshop's own limits are applied here first: size, and characters it would refuse", () => {
  const t = open();
  try {
    const big = [t.note("a".repeat(20_000)), t.note("b".repeat(20_000)), t.note("c")];
    assert.deepEqual(givenFiles(t.record, big), { ok: false, error: "these items are 40,001 characters together: the most that can be sent is 40,000" });
    assert.equal(givenFiles(t.record, big.slice(0, 2)).ok, true);
    const bell = t.note("Ring\u0007 the bell.");
    assert.deepEqual(givenFiles(t.record, [bell]), { ok: false, error: `item ${bell} holds characters that cannot be sent` });
    // Twenty thousand characters as the record counts them can be more as the workshop counts them.
    const wide = t.note("😀".repeat(10_001));
    assert.deepEqual(givenFiles(t.record, [wide]), { ok: false, error: `item ${wide} is too long to send: the most is 20,000 characters` });
  } finally {
    t.done();
  }
});

test("the files are the items' own words under names that lead back to them, and nothing else", () => {
  const t = open();
  try {
    const a = t.note("The roof was repaired in May.\nBy Hale and Sons.");
    const secret = t.note(SECRET_WORDS, true);
    const b = t.note("The boiler has about five years left.");
    const picked = givenFiles(t.record, [a, b]);
    assert.equal(picked.ok, true);
    if (!picked.ok) return;
    assert.deepEqual(picked.files, [
      { name: `item-${a}.md`, text: "The roof was repaired in May.\nBy Hale and Sons." },
      { name: `item-${b}.md`, text: "The boiler has about five years left." },
    ]);
    assert.equal(JSON.stringify(picked.files).includes("blue tin"), false);
    assert.ok(secret > 0);
  } finally {
    t.done();
  }
});

test("the request's own rules: research only, no budget, a one-line question, 1 to 10 different items, and the owner's word", () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ items: [1], lane: "build" }, ITEMS_RESEARCH_ONLY],
    [{ items: [1], budgetPence: 1 }, ITEMS_NO_SPEND],
    [{ items: [1], budgetPence: 5000 }, ITEMS_NO_SPEND],
    [{ items: [1], itemsPublic: false }, ITEMS_PUBLIC],
    [{ items: [1], itemsPublic: undefined }, ITEMS_PUBLIC],
    [{ items: [1], itemsPublic: "yes" }, ITEMS_PUBLIC],
    [{ items: [1], itemsPublic: 1 }, ITEMS_PUBLIC],
    [{ items: [] }, ITEMS_COUNT],
    [{ items: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }, ITEMS_COUNT],
    [{ items: "1,2" }, ITEMS_COUNT],
    [{ items: [1.5] }, ITEMS_COUNT],
    [{ items: [0] }, ITEMS_COUNT],
    [{ items: [-1] }, ITEMS_COUNT],
    [{ items: ["1"] }, ITEMS_COUNT],
    [{ items: [null] }, ITEMS_COUNT],
    [{ items: [1, 2, 1] }, ITEMS_TWICE],
    [{ items: [1], ask: "What is left?\nAnd what is done?" }, ITEMS_QUESTION],
    [{ items: [1], ask: "   " }, ITEMS_QUESTION],
    [{ items: [1], ask: "q".repeat(501) }, ITEMS_QUESTION],
  ];
  for (const [over, error] of cases) {
    const body: Record<string, unknown> = request(over);
    if (over.itemsPublic === undefined && "itemsPublic" in over) delete body.itemsPublic;
    assert.deepEqual(checkStart(body), { ok: false, error }, JSON.stringify(over));
  }
  // The owner's word without items is a slip, not a silent pass.
  const { itemsPublic: _word, ...plain } = request();
  assert.deepEqual(checkStart({ ...plain, itemsPublic: true }), { ok: false, error: ITEMS_PUBLIC_ALONE });
  assert.equal(checkStart({ ...plain, files: [1] }).ok, false, "any other field is still refused");

  const good = checkStart(request({ items: [3, 1, 2], ask: "  What is left to do?  " }));
  assert.deepEqual(good, {
    ok: true,
    input: { title: "What is left on the house", lane: "research", ask: "What is left to do?", budgetPence: 0, items: [3, 1, 2] },
  });
});

test("startJob itself refuses a job that is given items and a budget, whoever calls it", () => {
  const t = open();
  try {
    const a = t.note("The roof was repaired in May.");
    assert.throws(
      () => startJob(t.jobs, t.approvals, { title: "t", lane: "research", ask: "q", budgetPence: 100, items: [a] }, NOW),
      /spends nothing/,
    );
    assert.throws(
      () => startJob(t.jobs, t.approvals, { title: "t", lane: "build", ask: "q", budgetPence: 0, items: [a] }, NOW),
      /research job/,
    );
    assert.equal(t.jobCount(), 0);
    assert.throws(() => t.jobs.create({ id: "job-bad-given", title: "t", lane: "research", budgetPence: 0, givenItems: [] }), /1 to 10 different items/);
    assert.throws(() => t.jobs.create({ id: "job-bad-given", title: "t", lane: "research", budgetPence: 0, givenItems: [a, a] }), /1 to 10 different items/);
  } finally {
    t.done();
  }
});

test("a request with no items is answered exactly as before, and its job was given nothing", () => {
  const t = open();
  try {
    const { itemsPublic: _word, ...plain } = request();
    const free = startRoute(t.d, plain, NOW);
    assert.equal(free.status, 201);
    const freeJob = (free.body as { job: { id: string } }).job;
    assert.deepEqual(Object.keys(free.body).sort(), ["approvalId", "job"]);
    assert.equal(t.jobs.givenItems(freeJob.id), null);
    assert.deepEqual(t.steps.forJob(freeJob.id), []);
    assert.deepEqual(jobDetail(t.d, freeJob.id).body, { job: t.jobs.get(freeJob.id), approvals: [], steps: [] });

    const paid = startRoute(t.d, { ...plain, budgetPence: 120 }, NOW);
    assert.equal(paid.status, 201);
    assert.equal(typeof paid.approvalId, "string", "a spend above 0 still waits for the owner's yes");
    assert.equal((paid.body as { job: { status: string } }).job.status, "needs-you");

    assert.deepEqual(startRoute(t.d, { ...plain, title: "" }, NOW).body, { error: "title must be between 1 and 120 characters" });
  } finally {
    t.done();
  }
});

test("the job's sheet is told what the job was given, and shows no words of an item that may no longer be read", () => {
  const t = open();
  try {
    const a = t.note("The roof was repaired in May.\nBy Hale and Sons.");
    const b = t.note("The boiler has about five years left.");
    const r = startRoute(t.d, request({ items: [a, b] }), NOW);
    const id = (r.body as { job: { id: string } }).job.id;
    const before = jobDetail(t.d, id).body as { given: unknown; answerItemId: unknown; job: Record<string, unknown> };
    assert.deepEqual(before.given, [
      { id: a, name: `item-${a}.md`, kind: "note", title: "The roof was repaired in May.", current: true },
      { id: b, name: `item-${b}.md`, kind: "note", title: "The boiler has about five years left.", current: true },
    ]);
    assert.equal(before.answerItemId, null);
    assert.equal("result" in before.job, false);

    t.record.supersede(b, { kind: "note", text: "The boiler has ten years left.", origin: "said", sourceId: t.source });
    const after = jobDetail(t.d, id).body as { given: { id: number; current: boolean }[] };
    assert.deepEqual(after.given.map((g) => [g.id, g.current]), [[a, true], [b, false]]);
  } finally {
    t.done();
  }
});
