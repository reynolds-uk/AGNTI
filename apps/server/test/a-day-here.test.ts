// A day is a day on the computer that AGNTI runs on. Every place that decides what is due agrees, wherever that is.
import assert from "node:assert/strict";
import { test } from "node:test";
import { across } from "../src/brief/across.ts";
import { chatSuggestions } from "../src/chat/suggestions.ts";
import { plainDate } from "../src/record/export-all.ts";
import { projectPage } from "../src/record/project-page.ts";
import { markPromiseDone, movePromiseDue, promiseBriefBody, promiseTodayBody } from "../src/record/promise-actions.ts";
import { RecordStore } from "../src/record/record.ts";

type Shown = { zone: string; commitments: { id: number; due: string | null }[] };
type Brief = { sections: { title: string; lines: string[] }[] };

/** Half past eleven at night on the 14th, and half past midnight on the 15th, in places all round the world. */
const PLACES: [zone: string, at: string, today: string, tomorrow: string][] = [
  ["America/New_York", "2027-01-15T04:30:00Z", "2027-01-14", "2027-01-15"],
  ["America/New_York", "2027-01-15T05:30:00Z", "2027-01-15", "2027-01-16"],
  ["Pacific/Auckland", "2027-01-14T10:30:00Z", "2027-01-14", "2027-01-15"],
  ["Pacific/Auckland", "2027-01-14T11:30:00Z", "2027-01-15", "2027-01-16"],
  ["Asia/Tokyo", "2027-02-28T15:30:00Z", "2027-03-01", "2027-03-02"],
  ["America/New_York", "2028-02-29T04:30:00Z", "2028-02-28", "2028-02-29"],
  // The nights the clocks change there.
  ["America/New_York", "2027-03-14T04:30:00Z", "2027-03-13", "2027-03-14"],
  ["America/New_York", "2027-11-07T03:30:00Z", "2027-11-06", "2027-11-07"],
  ["Europe/London", "2027-03-27T23:30:00Z", "2027-03-27", "2027-03-28"],
  ["Europe/London", "2027-06-30T23:30:00Z", "2027-07-01", "2027-07-02"],
];

test("Today, the brief, the projects and a promise that is moved agree on which day it is", (t) => {
  const zone = process.env.TZ;
  t.after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
  for (const [place, at, today, tomorrow] of PLACES) {
    process.env.TZ = place;
    const where = `${place}, ${at}`;
    const now = new Date(at);
    const store = new RecordStore({ path: ":memory:", now: () => at });
    const project = store.addProject("Garden", "personal");
    const sourceId = store.addSource({ kind: "conversation", title: "Said in the app", content: "x" });
    const promise = (text: string): number => store.save({ kind: "commitment", text, origin: "said", sourceId, projectId: project, confidential: false }).id;
    const first = promise("Send the quote today"), second = promise("Ring the joiner tomorrow");
    const shown = promiseTodayBody(store.db, now).body as Shown;
    const due = (id: number): string | null | undefined => (promiseTodayBody(store.db, now).body as Shown).commitments.find((c) => c.id === id)?.due;
    const lines = (title: string): string[] => (promiseBriefBody(store.db, now).body as Brief).sections.find((s) => s.title === title)?.lines ?? [];

    assert.equal(shown.zone, place, where);
    assert.deepEqual([due(first), due(second)], [today, tomorrow], where);
    assert.deepEqual([lines("Due today"), lines("Overdue")], [["Send the quote today"], []], where);
    assert.equal(across(store, now)[0]!.due, 1, where);
    assert.deepEqual(projectPage(store, project, now)!.due.map((d) => d.due), [today, tomorrow], where);

    assert.equal(movePromiseDue(store, first, { when: "tomorrow" }, at, 10).status, 201, where);
    assert.equal(due(first), tomorrow, where);
    assert.deepEqual([lines("Due today"), across(store, now)[0]!.due], [[], 0], where);
    assert.equal(movePromiseDue(store, first, { due: today }, at, 10).status, 201, `today itself can be chosen: ${where}`);
    assert.equal(due(first), today, where);
    const before = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    assert.equal(movePromiseDue(store, first, { due: before }, at, 10).status, 400, where);
    store.close();
  }
});

test("a promise that was moved is asked about by the day it was moved to", () => {
  const at = "2027-01-14T12:00:00Z";
  const store = new RecordStore({ path: ":memory:", now: () => at });
  const sourceId = store.addSource({ kind: "conversation", title: "Said in the app", content: "x" });
  const [moved] = ["Send the quote today", "Ring the joiner tomorrow"].map((text) => store.save({ kind: "commitment", text, origin: "said", sourceId, confidential: false }).id);
  assert.match(chatSuggestions(store, new Date(at))[0]!.text, /quote/);
  movePromiseDue(store, moved!, { when: "next-week" }, at, 10);
  assert.match(chatSuggestions(store, new Date(at))[0]!.text, /joiner/);
  markPromiseDone(store, moved!, 10);
  store.close();
});

test("a kept day is written as the day it was here, and a day without a time is that day everywhere", (t) => {
  const zone = process.env.TZ;
  t.after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
  for (const [place, day] of [["America/New_York", "14th"], ["Europe/London", "15th"], ["Pacific/Auckland", "15th"]] as const) {
    process.env.TZ = place;
    assert.equal(plainDate("2027-01-15T04:30:00.000Z"), `the ${day} of January 2027`);
    assert.equal(plainDate("2027-01-15"), "the 15th of January 2027");
  }
});
